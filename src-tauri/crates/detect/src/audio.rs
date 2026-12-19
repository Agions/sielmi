//! 音轨抽取与字幕辅助工具 (Audio Extraction & Subtitle Helper)

use sielmi_core::error::SielmiResult;
use std::path::Path;

impl crate::ffmpeg::Ffmpeg {
    /// 抽取音轨 → wav (16k 单声道, TTS 参考音频标准格式)
    pub async fn extract_audio(&self, input: &Path, output: &Path) -> SielmiResult<()> {
        self.run_encode(
            &[
                "-i",
                &input.to_string_lossy(),
                "-vn",
                "-acodec",
                "pcm_s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                &output.to_string_lossy(),
            ],
            None,
        )
        .await
    }
}

fn format_srt_ts(sec: f64) -> String {
    let total_ms = (sec.max(0.0) * 1000.0).round() as u64;
    let ms = total_ms % 1000;
    let s = (total_ms / 1000) % 60;
    let m = (total_ms / 60_000) % 60;
    let h = total_ms / 3_600_000;
    format!("{h:02}:{m:02}:{s:02},{ms:03}")
}

/// SRT 字幕生成 helper: (start, end, text) → SRT 文本
pub fn build_srt(entries: &[(f64, f64, String)]) -> String {
    entries
        .iter()
        .enumerate()
        .map(|(i, (start, end, text))| {
            format!(
                "{}\n{} --> {}\n{}\n",
                i + 1,
                format_srt_ts(*start),
                format_srt_ts(*end),
                text.trim()
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}
