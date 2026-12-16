//! sielmi-subtitle · vad — 语音端点检测（Voice Activity Detection）

use crate::SubtitleError;
use sielmi_core::{CancelToken, MediaScheduler, ResourceSlot};

/// VAD 配置参数
#[derive(Debug, Clone)]
pub struct VadConfig {
    /// 最小语音段时长（毫秒），小于此值的段将被忽略
    pub min_segment_ms: u64,
    /// 静音阈值（dB），低于此值视为静音
    pub silence_threshold_db: f32,
    /// 语音段合并间隔（毫秒），间隔小于此值的段将被合并
    pub merge_gap_ms: u64,
}

impl Default for VadConfig {
    fn default() -> Self {
        Self {
            min_segment_ms: 200,
            silence_threshold_db: -40.0,
            merge_gap_ms: 300,
        }
    }
}

/// 语音片段时间戳
#[derive(Debug, Clone)]
pub struct SpeechSegment {
    pub start_ms: u64,
    pub end_ms: u64,
}

/// 从 FFmpeg stderr 中解析 `Duration: HH:MM:SS.xx` 总时长（毫秒）
fn parse_ffmpeg_duration_ms(stderr: &str) -> Option<u64> {
    for line in stderr.lines() {
        if let Some(pos) = line.find("Duration:") {
            let rest = line[pos + "Duration:".len()..].trim();
            let token = rest.split(',').next()?.trim();
            let parts: Vec<&str> = token.split(':').collect();
            if parts.len() == 3 {
                let h: f64 = parts[0].parse().ok()?;
                let m: f64 = parts[1].parse().ok()?;
                let s: f64 = parts[2].parse().ok()?;
                let total_secs = h * 3600.0 + m * 60.0 + s;
                if total_secs > 0.0 {
                    return Some((total_secs * 1000.0).round() as u64);
                }
            }
        }
    }
    None
}

/// 纯函数解析 FFmpeg `silencedetect` 输出：
/// - 保留末段 `silence_end` 之后的尾段语音
/// - 按 `config.merge_gap_ms` 合并过近片段
/// - 按 `config.min_segment_ms` 过滤极短噪声片段
pub fn parse_silencedetect_segments(
    stderr: &str,
    total_duration_ms: Option<u64>,
    config: &VadConfig,
) -> Vec<SpeechSegment> {
    let mut raw_segments: Vec<SpeechSegment> = Vec::new();
    let mut current_speech_start: u64 = 0;
    let mut saw_silence = false;
    let mut in_silence = false;

    for line in stderr.lines() {
        if let Some(pos) = line.find("silence_start:") {
            let rest = &line[pos + "silence_start:".len()..];
            let val_str = rest.split_whitespace().next().unwrap_or("");
            if let Ok(sec) = val_str.parse::<f64>() {
                saw_silence = true;
                in_silence = true;
                let end_ms = (sec.max(0.0) * 1000.0).round() as u64;
                if end_ms > current_speech_start {
                    raw_segments.push(SpeechSegment {
                        start_ms: current_speech_start,
                        end_ms,
                    });
                }
            }
        } else if let Some(pos) = line.find("silence_end:") {
            let rest = &line[pos + "silence_end:".len()..];
            let val_str = rest.split_whitespace().next().unwrap_or("");
            if let Ok(sec) = val_str.parse::<f64>() {
                saw_silence = true;
                in_silence = false;
                current_speech_start = (sec.max(0.0) * 1000.0).round() as u64;
            }
        }
    }

    // 提取最后一个 silence_end 之后的尾段语音（或全程无静音时的整段语音）
    let resolved_total = total_duration_ms.or_else(|| parse_ffmpeg_duration_ms(stderr));
    if let Some(total_ms) = resolved_total {
        if (!in_silence && total_ms > current_speech_start) || (!saw_silence && total_ms > 0) {
            raw_segments.push(SpeechSegment {
                start_ms: if saw_silence { current_speech_start } else { 0 },
                end_ms: total_ms,
            });
        }
    }

    // 按 merge_gap_ms 合并相邻片段
    let mut merged: Vec<SpeechSegment> = Vec::new();
    for seg in raw_segments {
        if let Some(last) = merged.last_mut() {
            if seg.start_ms <= last.end_ms.saturating_add(config.merge_gap_ms) {
                last.end_ms = last.end_ms.max(seg.end_ms);
                continue;
            }
        }
        merged.push(seg);
    }

    // 过滤小于 min_segment_ms 的碎片
    merged
        .into_iter()
        .filter(|s| s.end_ms.saturating_sub(s.start_ms) >= config.min_segment_ms)
        .collect()
}

/// 从音频路径检测语音端点（真实 FFmpeg silencedetect，失败显式报错，绝不静默返回假片段）
pub async fn detect_segments(
    audio_path: &std::path::Path,
    config: &VadConfig,
) -> Result<Vec<SpeechSegment>, SubtitleError> {
    if !audio_path.exists() {
        return Err(SubtitleError::VadError(format!(
            "VAD 音频文件不存在: {}",
            audio_path.display()
        )));
    }

    let cancel = CancelToken::new();
    let _permit = MediaScheduler::global()
        .acquire_cancellable(ResourceSlot::Ffmpeg, &cancel)
        .await
        .ok_or_else(|| SubtitleError::VadError("VAD 任务在等待 FFmpeg 槽位时被取消".into()))?;

    let ffmpeg_bin = sielmi_core::tools::resolve_binary("ffmpeg")
        .unwrap_or_else(|| std::path::PathBuf::from("ffmpeg"));
    let mut cmd = tokio::process::Command::new(&ffmpeg_bin);
    cmd.args([
        "-i",
        &audio_path.to_string_lossy(),
        "-af",
        &format!(
            "silencedetect=noise={}dB:d=0.2",
            config.silence_threshold_db
        ),
        "-f",
        "null",
        "-",
    ]);

    let output = cancel
        .run_command(&mut cmd)
        .await
        .map_err(|e| SubtitleError::VadError(format!("调用 FFmpeg silencedetect 失败: {e}")))?
        .ok_or_else(|| SubtitleError::VadError("VAD 检测已被取消".into()))?;

    let stderr = String::from_utf8_lossy(&output.stderr);
    if !output.status.success() {
        return Err(SubtitleError::VadError(format!(
            "FFmpeg silencedetect 退出异常 ({:?}): {}",
            output.status.code(),
            stderr.lines().rev().take(4).collect::<Vec<_>>().join(" | ")
        )));
    }

    let segments = parse_silencedetect_segments(&stderr, None, config);
    if segments.is_empty() {
        return Err(SubtitleError::VadError(
            "未检测到有效人声片段，请检查音频是否为纯静音或调低静音阈值".into(),
        ));
    }

    tracing::info!("FFmpeg silencedetect 提取了 {} 条语音片段", segments.len());
    Ok(segments)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_trailing_segment_and_merges_short_gaps() {
        let stderr = "\
Duration: 00:00:10.00, start: 0.000000, bitrate: 128 kb/s
[silencedetect @ 0x1] silence_start: 2.0
[silencedetect @ 0x1] silence_end: 2.2 | silence_duration: 0.2
[silencedetect @ 0x1] silence_start: 5.0
[silencedetect @ 0x1] silence_end: 6.5 | silence_duration: 1.5
";
        let cfg = VadConfig {
            min_segment_ms: 200,
            silence_threshold_db: -40.0,
            merge_gap_ms: 300,
        };
        let segs = parse_silencedetect_segments(stderr, None, &cfg);
        // 0..2000 与 2200..5000 间隔 200ms <= 300ms 应合并为 0..5000；尾段 6500..10000 应保留
        assert_eq!(segs.len(), 2);
        assert_eq!((segs[0].start_ms, segs[0].end_ms), (0, 5000));
        assert_eq!((segs[1].start_ms, segs[1].end_ms), (6500, 10000));
    }

    #[test]
    fn continuous_speech_without_silence_returns_full_duration() {
        let stderr = "Duration: 00:00:08.50, start: 0.000000, bitrate: 128 kb/s\n";
        let segs = parse_silencedetect_segments(stderr, None, &VadConfig::default());
        assert_eq!(segs.len(), 1);
        assert_eq!((segs[0].start_ms, segs[0].end_ms), (0, 8500));
    }

    #[tokio::test]
    async fn missing_file_returns_explicit_error_not_fake_segments() {
        let res = detect_segments(
            std::path::Path::new("/nonexistent/sielmi_missing_audio.wav"),
            &VadConfig::default(),
        )
        .await;
        assert!(res.is_err());
    }
}
