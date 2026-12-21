//! OpenAI TTS 引擎
//!
//! 双模式支持：
//! - **Realtime API (WebSocket)**：针对 `gpt-realtime-*`（如默认 `gpt-realtime-2.1-mini`），
//!   因 OpenAI 已于 2026-10-01 宣布 `tts-1` / `tts-1-hd` / `gpt-4o-mini-tts` 将于 2027-01-06 下线。
//!   通过 `wss://<host>/v1/realtime?model=...` 接收 24kHz PCM16 单声道音频并封装为 WAV。
//! - **兼容 REST API (`/v1/audio/speech`)**：保留用于自定义中转/第三方 OpenAI 兼容语音服务
//!   （如 `moss-tts-v1` 等非 Realtime 模型）。

use crate::{tts_err, write_output, TtsEngine, TtsOutcome, TtsProviderKind, TtsRequest};
use async_trait::async_trait;
use base64::Engine as _;
use futures::{SinkExt, StreamExt};
use sielmi_core::error::SielmiResult;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

pub const DEFAULT_OPENAI_TTS_MODEL: &str = "gpt-realtime-2.1-mini";
const REALTIME_SAMPLE_RATE: u32 = 24_000;
const REALTIME_VOICES: &[&str] = &[
    "alloy", "ash", "ballad", "coral", "cedar", "echo", "marin", "sage", "shimmer", "verse",
];

#[derive(Debug, Clone)]
pub struct OpenAiTtsOptions {
    pub api_key: String,
    pub base_url: String,
    pub model: String,
    pub voice: String,
}

impl Default for OpenAiTtsOptions {
    fn default() -> Self {
        Self {
            api_key: String::new(),
            base_url: "https://api.openai.com/v1".into(),
            model: DEFAULT_OPENAI_TTS_MODEL.into(),
            voice: "alloy".into(),
        }
    }
}

#[derive(Debug)]
pub struct OpenAiTtsEngine {
    opts: OpenAiTtsOptions,
    client: reqwest::Client,
}

impl OpenAiTtsEngine {
    pub fn new(opts: OpenAiTtsOptions) -> Self {
        Self {
            opts,
            client: sielmi_core::http::shared_http_client().clone(),
        }
    }
}

/// 判断是否为 OpenAI Realtime 模型（需走 WebSocket `/v1/realtime`）
pub fn is_realtime_model(model: &str) -> bool {
    model
        .trim()
        .to_ascii_lowercase()
        .starts_with("gpt-realtime")
}

/// 将 HTTP/HTTPS/WS/WSS Base URL 规范化为 Realtime WebSocket URL
pub fn realtime_ws_url(base_url: &str, model: &str) -> String {
    let trimmed = base_url.trim().trim_end_matches('/');
    let ws_base = if let Some(rest) = trimmed.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        trimmed.to_string()
    };

    let endpoint = if ws_base.contains("/realtime") {
        ws_base
    } else if ws_base.ends_with("/audio/speech") {
        format!("{}/realtime", ws_base.trim_end_matches("/audio/speech"))
    } else if ws_base.ends_with("/v1") {
        format!("{ws_base}/realtime")
    } else {
        format!("{ws_base}/v1/realtime")
    };

    if endpoint.contains("model=") {
        endpoint
    } else if endpoint.contains('?') {
        format!("{endpoint}&model={model}")
    } else {
        format!("{endpoint}?model={model}")
    }
}

/// Realtime API 不再支持旧版音色（如 `fable`/`nova`/`onyx`），自动回退至兼容音色 `alloy`
pub fn normalize_realtime_voice(voice: &str) -> &str {
    let candidate = voice.trim();
    if REALTIME_VOICES
        .iter()
        .any(|v| v.eq_ignore_ascii_case(candidate))
    {
        candidate
    } else {
        "alloy"
    }
}

/// 为 24kHz 单声道 PCM16 原始音频加上标准 RIFF/WAVE 文件头
pub fn pcm16_to_wav(pcm: &[u8], sample_rate: u32) -> Vec<u8> {
    let data_len = pcm.len() as u32;
    let byte_rate = sample_rate * 2; // 1 channel * 16 bit / 8
    let block_align: u16 = 2;
    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36u32.saturating_add(data_len)).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    wav.extend_from_slice(&1u16.to_le_bytes()); // audio format = PCM
    wav.extend_from_slice(&1u16.to_le_bytes()); // channels = 1
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&block_align.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    wav.extend_from_slice(pcm);
    wav
}

impl OpenAiTtsEngine {
    async fn synthesize_realtime(&self, req: &TtsRequest) -> SielmiResult<TtsOutcome> {
        let ws_url = realtime_ws_url(&self.opts.base_url, &self.opts.model);
        let mut ws_req = ws_url
            .into_client_request()
            .map_err(|e| tts_err(TtsProviderKind::OpenAi, format!("invalid ws url: {e}")))?;
        let headers = ws_req.headers_mut();
        let bearer = format!("Bearer {}", self.opts.api_key);
        headers.insert(
            "Authorization",
            HeaderValue::from_str(&bearer)
                .map_err(|e| tts_err(TtsProviderKind::OpenAi, format!("invalid api key: {e}")))?,
        );
        headers.insert("OpenAI-Beta", HeaderValue::from_static("realtime=v1"));

        let (ws, _resp) = tokio_tungstenite::connect_async(ws_req)
            .await
            .map_err(|e| tts_err(TtsProviderKind::OpenAi, format!("realtime connect: {e}")))?;
        let (mut tx, mut rx) = ws.split();

        let requested_voice = req.voice.as_deref().unwrap_or(&self.opts.voice);
        let voice = normalize_realtime_voice(requested_voice);

        let session_update = serde_json::json!({
            "type": "session.update",
            "session": {
                "modalities": ["text", "audio"],
                "instructions": "You are a voiceover narrator. Read the user's text verbatim with natural pacing and expression. Do not add extra commentary.",
                "voice": voice,
                "output_audio_format": "pcm16"
            }
        });
        let item_create = serde_json::json!({
            "type": "conversation.item.create",
            "item": {
                "type": "message",
                "role": "user",
                "content": [{
                    "type": "input_text",
                    "text": req.text
                }]
            }
        });
        let response_create = serde_json::json!({
            "type": "response.create"
        });

        for payload in [session_update, item_create, response_create] {
            tx.send(Message::Text(payload.to_string()))
                .await
                .map_err(|e| tts_err(TtsProviderKind::OpenAi, format!("realtime send: {e}")))?;
        }

        let mut pcm_bytes = Vec::new();
        while let Some(msg_res) = rx.next().await {
            let msg = msg_res
                .map_err(|e| tts_err(TtsProviderKind::OpenAi, format!("realtime recv: {e}")))?;
            let Message::Text(text) = msg else {
                if matches!(msg, Message::Close(_)) {
                    break;
                }
                continue;
            };
            let Ok(event) = serde_json::from_str::<serde_json::Value>(&text) else {
                continue;
            };
            match event.get("type").and_then(|v| v.as_str()) {
                Some("response.audio.delta" | "response.output_audio.delta") => {
                    if let Some(delta) = event.get("delta").and_then(|v| v.as_str()) {
                        let decoded = base64::engine::general_purpose::STANDARD
                            .decode(delta)
                            .map_err(|e| {
                                tts_err(
                                    TtsProviderKind::OpenAi,
                                    format!("realtime audio decode: {e}"),
                                )
                            })?;
                        pcm_bytes.extend_from_slice(&decoded);
                    }
                }
                Some("response.done") => break,
                Some("error") => {
                    let msg = event
                        .get("error")
                        .and_then(|e| e.get("message"))
                        .and_then(|m| m.as_str())
                        .unwrap_or("unknown realtime error");
                    return Err(tts_err(
                        TtsProviderKind::OpenAi,
                        format!("realtime error: {}", crate::truncate(msg, 300)),
                    ));
                }
                _ => {}
            }
        }

        if pcm_bytes.is_empty() {
            return Err(tts_err(
                TtsProviderKind::OpenAi,
                "realtime stream ended without audio data",
            ));
        }
        let wav = pcm16_to_wav(&pcm_bytes, REALTIME_SAMPLE_RATE);
        let n = write_output(&req.output_path, &wav).await?;
        Ok(TtsOutcome {
            bytes_written: n,
            format: "wav",
        })
    }

    async fn synthesize_speech_rest(&self, req: &TtsRequest) -> SielmiResult<TtsOutcome> {
        let base = self.opts.base_url.trim().trim_end_matches('/');
        let url = if base.ends_with("/audio/speech") {
            base.to_string()
        } else if base.ends_with("/v1") {
            format!("{base}/audio/speech")
        } else {
            format!("{base}/v1/audio/speech")
        };
        let speed = (100 + req.rate_percent).clamp(50, 150) as f64 / 100.0;
        let body = serde_json::json!({
            "model": self.opts.model,
            "input": req.text,
            "voice": req.voice.clone().unwrap_or_else(|| self.opts.voice.clone()),
            "response_format": "mp3",
            "speed": speed,
        });
        let resp = self
            .client
            .post(&url)
            .bearer_auth(&self.opts.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| tts_err(TtsProviderKind::OpenAi, format!("request failed: {e}")))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(tts_err(
                TtsProviderKind::OpenAi,
                format!("HTTP {status}: {}", crate::truncate(&text, 300)),
            ));
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| tts_err(TtsProviderKind::OpenAi, format!("read body: {e}")))?;
        let n = write_output(&req.output_path, &bytes).await?;
        Ok(TtsOutcome {
            bytes_written: n,
            format: "mp3",
        })
    }
}

#[async_trait]
impl TtsEngine for OpenAiTtsEngine {
    fn kind(&self) -> TtsProviderKind {
        TtsProviderKind::OpenAi
    }

    async fn synthesize(&self, req: &TtsRequest) -> SielmiResult<TtsOutcome> {
        if is_realtime_model(&self.opts.model) {
            self.synthesize_realtime(req).await
        } else {
            self.synthesize_speech_rest(req).await
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_realtime_models() {
        assert!(is_realtime_model("gpt-realtime-2.1-mini"));
        assert!(is_realtime_model("GPT-REALTIME-1.5"));
        assert!(!is_realtime_model("tts-1"));
        assert!(!is_realtime_model("moss-tts-v1"));
    }

    #[test]
    fn builds_realtime_ws_url() {
        assert_eq!(
            realtime_ws_url("https://api.openai.com/v1", "gpt-realtime-2.1-mini"),
            "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini"
        );
        assert_eq!(
            realtime_ws_url("https://api.openai.com", "gpt-realtime-2.1-mini"),
            "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini"
        );
        assert_eq!(
            realtime_ws_url(
                "http://127.0.0.1:8080/v1/audio/speech",
                "gpt-realtime-2.1-mini"
            ),
            "ws://127.0.0.1:8080/v1/realtime?model=gpt-realtime-2.1-mini"
        );
    }

    #[test]
    fn normalizes_realtime_voice() {
        assert_eq!(normalize_realtime_voice("coral"), "coral");
        assert_eq!(normalize_realtime_voice("alloy"), "alloy");
        assert_eq!(normalize_realtime_voice("onyx"), "alloy");
        assert_eq!(normalize_realtime_voice("nova"), "alloy");
    }

    #[test]
    fn wraps_pcm16_in_valid_wav_header() {
        let pcm = vec![0u8; 4800];
        let wav = pcm16_to_wav(&pcm, REALTIME_SAMPLE_RATE);
        assert_eq!(wav.len(), 44 + 4800);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 24_000);
        assert_eq!(u32::from_le_bytes(wav[40..44].try_into().unwrap()), 4800);
    }
}
