//! FFmpeg 二进制发现与进程执行器 (FFmpeg Runner & Binary Discovery)

use crate::probe::HardwareAccelerationKind;
use crate::scene::extract_time_line;
use sielmi_core::error::{SielmiError, SielmiResult};
use sielmi_core::{CancelToken, MediaScheduler, ResourceSlot};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{OnceLock, RwLock};

/// FFmpeg 进度回调: (已处理秒数, 百分比 0-100 if known)
pub type ProgressFn = dyn Fn(f64, Option<u8>) + Send + Sync;

#[derive(Debug, Clone)]
pub struct Ffmpeg {
    pub ffmpeg_bin: PathBuf,
    pub ffprobe_bin: PathBuf,
}

impl Ffmpeg {
    /// 从 PATH 发现 ffmpeg + ffprobe。缺失返回 `Ffmpeg` 错误。
    pub fn discover() -> SielmiResult<Self> {
        let ffmpeg = which("ffmpeg")
            .ok_or_else(|| SielmiError::Ffmpeg("ffmpeg 不在 PATH 中 (请先安装 ffmpeg)".into()))?;
        let ffprobe = which("ffprobe")
            .ok_or_else(|| SielmiError::Ffmpeg("ffprobe 不在 PATH 中 (请先安装 ffmpeg)".into()))?;
        Ok(Self {
            ffmpeg_bin: ffmpeg,
            ffprobe_bin: ffprobe,
        })
    }

    /// 是否可用 (不抛错版本)
    pub fn is_available() -> bool {
        which("ffmpeg").is_some() && which("ffprobe").is_some()
    }

    /// 自定义路径构造 (测试 / sidecar 场景)
    pub fn with_bins(ffmpeg: PathBuf, ffprobe: PathBuf) -> Self {
        Self {
            ffmpeg_bin: ffmpeg,
            ffprobe_bin: ffprobe,
        }
    }

    /// 探测当前机器支持的 GPU 硬件编解码加速器（按二进制路径缓存，避免每次压制重复拉起 `-encoders`）
    pub async fn probe_hardware_acceleration(&self) -> Vec<HardwareAccelerationKind> {
        static HW_CACHE: OnceLock<RwLock<HashMap<PathBuf, Vec<HardwareAccelerationKind>>>> =
            OnceLock::new();
        let cache = HW_CACHE.get_or_init(|| RwLock::new(HashMap::new()));

        if let Ok(guard) = cache.read() {
            if let Some(hit) = guard.get(&self.ffmpeg_bin) {
                return hit.clone();
            }
        }

        let mut supported = Vec::new();
        if let Ok(output) = self
            .run_raw(&self.ffmpeg_bin, &["-encoders"], None, None)
            .await
        {
            let lower = output.stdout.to_lowercase();
            if lower.contains("h264_videotoolbox") || lower.contains("hevc_videotoolbox") {
                supported.push(HardwareAccelerationKind::VideoToolbox);
            }
            if lower.contains("h264_nvenc") || lower.contains("hevc_nvenc") {
                supported.push(HardwareAccelerationKind::Nvenc);
            }
            if lower.contains("h264_qsv") || lower.contains("hevc_qsv") {
                supported.push(HardwareAccelerationKind::Qsv);
            }
            if lower.contains("h264_amf") || lower.contains("hevc_amf") {
                supported.push(HardwareAccelerationKind::Amf);
            }
            if lower.contains("h264_vaapi") || lower.contains("hevc_vaapi") {
                supported.push(HardwareAccelerationKind::Vaapi);
            }
        }
        if supported.is_empty() {
            supported.push(HardwareAccelerationKind::None);
        }

        if let Ok(mut guard) = cache.write() {
            if guard.len() > 32 {
                guard.clear();
            }
            guard.insert(self.ffmpeg_bin.clone(), supported.clone());
        }
        supported
    }

    /// 抽取首帧缩略图 (1 秒处防黑屏，受 `MediaScheduler(ResourceSlot::Ffmpeg)` 背压保护)
    pub async fn extract_thumbnail(
        &self,
        input: &Path,
        output: &Path,
        width: u32,
        cancel: &CancelToken,
    ) -> SielmiResult<()> {
        let _permit = MediaScheduler::global()
            .acquire_cancellable(ResourceSlot::Ffmpeg, cancel)
            .await
            .ok_or_else(|| SielmiError::Ffmpeg("缩略图生成任务已取消".into()))?;

        let w_str = width.to_string();
        let mut cmd = tokio::process::Command::new(&self.ffmpeg_bin);
        cmd.arg("-ss")
            .arg("1")
            .arg("-i")
            .arg(input)
            .arg("-vframes")
            .arg("1")
            .arg("-vf")
            .arg(format!("scale={w_str}:-1"))
            .arg("-y")
            .arg(output);

        let status = cancel
            .run_command(&mut cmd)
            .await
            .map_err(|e| SielmiError::Io(e.to_string()))?
            .ok_or_else(|| SielmiError::Ffmpeg("缩略图生成任务已取消".into()))?;

        if !status.status.success() {
            let stderr = String::from_utf8_lossy(&status.stderr);
            return Err(SielmiError::Ffmpeg(stderr.into_owned()));
        }
        let _ = tokio::fs::metadata(output)
            .await
            .map_err(|e| SielmiError::Io(e.to_string()))?;
        Ok(())
    }

    /// 竖屏画布: scale 适配 + pad 居中 (默认 1080x1920)
    pub async fn scale_pad_vertical(
        &self,
        input: &Path,
        output: &Path,
        width: u32,
        height: u32,
        fps: u32,
        bitrate: &str,
    ) -> SielmiResult<()> {
        let filter = format!(
            "scale={width}:{height}:force_original_aspect_ratio=decrease,\
             pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1"
        );
        self.run_encode(
            &[
                "-i",
                &input.to_string_lossy(),
                "-vf",
                &filter,
                "-r",
                &fps.to_string(),
                "-c:v",
                "libx264",
                "-b:v",
                bitrate,
                "-preset",
                "veryfast",
                "-c:a",
                "aac",
                &output.to_string_lossy(),
            ],
            None,
        )
        .await
    }

    /// SRT 字幕烧录（兼容 Windows 反斜杠与盘符冒号转义）
    pub async fn burn_captions(&self, input: &Path, srt: &Path, output: &Path) -> SielmiResult<()> {
        self.burn_captions_cancellable(input, srt, output, &CancelToken::new())
            .await
    }

    /// 可取消的 SRT 字幕烧录
    pub async fn burn_captions_cancellable(
        &self,
        input: &Path,
        srt: &Path,
        output: &Path,
        cancel: &CancelToken,
    ) -> SielmiResult<()> {
        let srt_escaped = escape_ffmpeg_filter_path(srt);
        let filter = format!("subtitles='{srt_escaped}'");
        self.run_encode_cancellable(
            &[
                "-i",
                &input.to_string_lossy(),
                "-vf",
                &filter,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-c:a",
                "copy",
                &output.to_string_lossy(),
            ],
            None,
            cancel,
        )
        .await
    }

    /// 配音混流: 视频 + 旁白音频 (无声视频安全兼容量,原声降低到 15%)
    pub async fn mix_narration(
        &self,
        video: &Path,
        narration: &Path,
        output: &Path,
    ) -> SielmiResult<()> {
        let has_audio = self
            .probe(video)
            .await
            .map(|p| p.audio_codec.is_some())
            .unwrap_or(true);

        if has_audio {
            self.run_encode(
                &[
                    "-i",
                    &video.to_string_lossy(),
                    "-i",
                    &narration.to_string_lossy(),
                    "-filter_complex",
                    "[0:a]volume=0.15[a0];[1:a]volume=1.0[a1];[a0][a1]amix=inputs=2:duration=first[aout]",
                    "-map",
                    "0:v",
                    "-map",
                    "[aout]",
                    "-c:v",
                    "copy",
                    "-c:a",
                    "aac",
                    "-shortest",
                    &output.to_string_lossy(),
                ],
                None,
            )
            .await
        } else {
            self.run_encode(
                &[
                    "-i",
                    &video.to_string_lossy(),
                    "-i",
                    &narration.to_string_lossy(),
                    "-map",
                    "0:v",
                    "-map",
                    "1:a",
                    "-c:v",
                    "copy",
                    "-c:a",
                    "aac",
                    "-shortest",
                    &output.to_string_lossy(),
                ],
                None,
            )
            .await
        }
    }

    /// 多段拼接 (concat demuxer,先写 list 文件)
    pub async fn concat(&self, inputs: &[PathBuf], output: &Path) -> SielmiResult<()> {
        if inputs.is_empty() {
            return Err(SielmiError::Ffmpeg("concat: 输入列表为空".into()));
        }
        let list_path = output.with_extension("concat.txt");
        let list_content = inputs
            .iter()
            .map(|p| format!("file '{}'", p.to_string_lossy().replace('\'', "'\\''")))
            .collect::<Vec<_>>()
            .join("\n");
        tokio::fs::write(&list_path, list_content).await?;

        let result = self
            .run_encode(
                &[
                    "-f",
                    "concat",
                    "-safe",
                    "0",
                    "-i",
                    &list_path.to_string_lossy(),
                    "-c",
                    "copy",
                    &output.to_string_lossy(),
                ],
                None,
            )
            .await;
        let _ = tokio::fs::remove_file(&list_path).await;
        result
    }

    /// 执行编码类命令: 成功要求 exit 0,失败带 stderr tail。
    pub async fn run_encode(
        &self,
        args: &[&str],
        on_progress: Option<&ProgressFn>,
    ) -> SielmiResult<()> {
        let _ = self.run_stderr(args, on_progress).await?;
        Ok(())
    }

    /// 执行可取消的编码类命令 (受 MediaScheduler 并发槽位与 CancelToken 即时强杀保护)
    pub async fn run_encode_cancellable(
        &self,
        args: &[&str],
        on_progress: Option<&ProgressFn>,
        cancel: &CancelToken,
    ) -> SielmiResult<()> {
        let _ = self
            .run_stderr_cancellable(args, on_progress, cancel)
            .await?;
        Ok(())
    }

    /// 执行 ffmpeg 并返回 stderr (进度解析内嵌)。
    pub async fn run_stderr(
        &self,
        args: &[&str],
        on_progress: Option<&ProgressFn>,
    ) -> Result<String, SielmiError> {
        let cancel = CancelToken::new();
        self.run_stderr_cancellable(args, on_progress, &cancel)
            .await
    }

    /// 执行可取消的 ffmpeg 并返回 stderr (受 MediaScheduler 并发背压与 CancelToken 即时强杀保护)
    pub async fn run_stderr_cancellable(
        &self,
        args: &[&str],
        on_progress: Option<&ProgressFn>,
        cancel: &CancelToken,
    ) -> Result<String, SielmiError> {
        let mut full: Vec<&str> = vec!["-y", "-hide_banner"];
        if on_progress.is_none() {
            full.push("-nostats");
        }
        full.extend_from_slice(args);
        let out = self
            .run_raw_cancellable(&self.ffmpeg_bin, &full, on_progress, None, cancel)
            .await?;
        Ok(out.stderr)
    }

    /// 底层执行: 捕获 stdout/stderr,解析 time= 进度。exit != 0 → Err(stderr tail)。
    pub async fn run_raw(
        &self,
        bin: &Path,
        args: &[&str],
        on_progress: Option<&ProgressFn>,
        total_seconds: Option<f64>,
    ) -> Result<RawExecOutput, RawExecError> {
        let cancel = CancelToken::new();
        self.run_raw_cancellable(bin, args, on_progress, total_seconds, &cancel)
            .await
    }

    /// 底层可取消执行：接入全局 `MediaScheduler(ResourceSlot::Ffmpeg)` 并发背压、超时强杀与有界缓冲
    pub async fn run_raw_cancellable(
        &self,
        bin: &Path,
        args: &[&str],
        on_progress: Option<&ProgressFn>,
        total_seconds: Option<f64>,
        cancel: &CancelToken,
    ) -> Result<RawExecOutput, RawExecError> {
        use tokio::io::AsyncReadExt;

        const MAX_STDERR_BYTES: usize = 2 * 1024 * 1024;
        const MAX_STDOUT_BYTES: usize = 8 * 1024 * 1024;
        let timeout_secs = std::env::var("SIELMI_FFMPEG_TIMEOUT_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&s| s > 0)
            .unwrap_or(1800);
        let timeout = std::time::Duration::from_secs(timeout_secs);

        if cancel.is_cancelled() {
            return Err(RawExecError {
                stderr_tail: "FFmpeg 任务已取消".into(),
            });
        }

        let _permit = MediaScheduler::global()
            .acquire_cancellable(ResourceSlot::Ffmpeg, cancel)
            .await
            .ok_or_else(|| RawExecError {
                stderr_tail: "FFmpeg 任务在等待并发槽位时已取消".into(),
            })?;

        let mut cmd = tokio::process::Command::new(bin);
        cmd.args(args)
            .kill_on_drop(true)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd.spawn().map_err(|e| RawExecError {
            stderr_tail: format!("spawn failed: {e}"),
        })?;

        let stdout_take = child.stdout.take();
        let stderr_take = child.stderr.take();
        let on_progress_ptr: Option<&ProgressFn> = on_progress;

        let stderr_task = async move {
            let mut buf = String::new();
            if let Some(mut err) = stderr_take {
                let mut chunk = [0u8; 4096];
                loop {
                    let n = err.read(&mut chunk).await.map_err(|e| RawExecError {
                        stderr_tail: format!("read stderr: {e}"),
                    })?;
                    if n == 0 {
                        break;
                    }
                    let text = String::from_utf8_lossy(&chunk[..n]);
                    append_bounded_string(&mut buf, &text, MAX_STDERR_BYTES);
                    if let Some(cb) = on_progress_ptr {
                        for line in text.split('\r') {
                            if let Some(sec) = extract_time_line(line) {
                                let pct = total_seconds
                                    .filter(|&t| t > 0.0)
                                    .map(|t| ((sec / t) * 100.0).clamp(0.0, 100.0).round() as u8);
                                cb(sec, pct);
                            }
                        }
                    }
                }
            }
            Ok::<String, RawExecError>(buf)
        };

        let stdout_task = async move {
            let mut buf = Vec::new();
            if let Some(mut out) = stdout_take {
                let mut chunk = [0u8; 8192];
                loop {
                    let n = out.read(&mut chunk).await.map_err(|e| RawExecError {
                        stderr_tail: format!("read stdout: {e}"),
                    })?;
                    if n == 0 {
                        break;
                    }
                    append_bounded_bytes(&mut buf, &chunk[..n], MAX_STDOUT_BYTES);
                }
            }
            Ok::<Vec<u8>, RawExecError>(buf)
        };

        let io_and_wait = async {
            let (stderr_res, stdout_res) = tokio::join!(stderr_task, stdout_task);
            let stderr_buf = stderr_res?;
            let stdout_buf = stdout_res?;
            let status = child.wait().await.map_err(|e| RawExecError {
                stderr_tail: format!("wait: {e}"),
            })?;
            Ok::<_, RawExecError>((status, stdout_buf, stderr_buf))
        };

        let (status, stdout_buf, stderr_buf) = tokio::select! {
            biased;
            _ = cancel.cancelled() => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                return Err(RawExecError {
                    stderr_tail: "FFmpeg 子进程已被即时取消".into(),
                });
            }
            _ = tokio::time::sleep(timeout) => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                return Err(RawExecError {
                    stderr_tail: format!("FFmpeg 子进程执行超时（>{timeout_secs}s），已强制终止"),
                });
            }
            res = io_and_wait => res?,
        };

        if !status.success() {
            let tail = tail_lines(&stderr_buf, 8);
            tracing::warn!(
                bin = %bin.display(),
                code = ?status.code(),
                stderr = %tail,
                "FFmpeg process exited with error status"
            );
            return Err(RawExecError { stderr_tail: tail });
        }
        Ok(RawExecOutput {
            stdout: String::from_utf8_lossy(&stdout_buf).into_owned(),
            stderr: stderr_buf,
        })
    }
}

/// FFmpeg 执行原始捕获输出
#[derive(Debug, Clone)]
pub struct RawExecOutput {
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug)]
pub struct RawExecError {
    pub stderr_tail: String,
}

impl From<RawExecError> for SielmiError {
    fn from(e: RawExecError) -> Self {
        SielmiError::Ffmpeg(e.stderr_tail)
    }
}

fn tail_lines(s: &str, n: usize) -> String {
    let lines: Vec<&str> = s.lines().filter(|l| !l.trim().is_empty()).collect();
    let start = lines.len().saturating_sub(n);
    lines[start..].join("\n")
}

/// 增强型 which: 统一委托 sielmi_core::tools（AppData/tools/bin + PATH + Sidecar + OS 包管理目录）
fn which(bin: &str) -> Option<PathBuf> {
    sielmi_core::tools::resolve_binary(bin)
}

/// 跨平台转义 FFmpeg filtergraph 路径（Windows 反斜杠归一为 `/` 并转义 `:`、`'`、`[`、`]`）
pub fn escape_ffmpeg_filter_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "\\'")
        .replace('[', "\\[")
        .replace(']', "\\]")
}

fn append_bounded_string(buf: &mut String, chunk: &str, max_bytes: usize) {
    if max_bytes == 0 {
        return;
    }
    if chunk.len() >= max_bytes {
        let mut start = chunk.len() - max_bytes;
        while start < chunk.len() && !chunk.is_char_boundary(start) {
            start += 1;
        }
        buf.clear();
        buf.push_str(&chunk[start..]);
        return;
    }
    if buf.len() + chunk.len() > max_bytes {
        let mut drain_to = buf.len() + chunk.len() - max_bytes;
        while drain_to < buf.len() && !buf.is_char_boundary(drain_to) {
            drain_to += 1;
        }
        buf.drain(..drain_to);
    }
    buf.push_str(chunk);
}

fn append_bounded_bytes(buf: &mut Vec<u8>, chunk: &[u8], max_bytes: usize) {
    if max_bytes == 0 {
        return;
    }
    if chunk.len() >= max_bytes {
        buf.clear();
        buf.extend_from_slice(&chunk[chunk.len() - max_bytes..]);
        return;
    }
    if buf.len() + chunk.len() > max_bytes {
        let overflow = buf.len() + chunk.len() - max_bytes;
        buf.drain(..overflow);
    }
    buf.extend_from_slice(chunk);
}

#[cfg(test)]
mod p0_tests {
    use super::*;

    #[test]
    fn test_escape_ffmpeg_filter_path_handles_windows_and_quotes() {
        let p = Path::new(r"C:\Users\Alice's [Drama]\sub.srt");
        assert_eq!(
            escape_ffmpeg_filter_path(p),
            r"C\:/Users/Alice\'s \[Drama\]/sub.srt"
        );
    }

    #[test]
    fn test_append_bounded_string_preserves_utf8_boundaries() {
        let mut buf = String::new();
        append_bounded_string(&mut buf, "你好世界abcdef", 10);
        assert!(buf.len() <= 10);
        assert!(buf.ends_with("abcdef"));
        append_bounded_string(&mut buf, "剧叙测试123", 10);
        assert!(buf.len() <= 10);
        assert!(buf.ends_with("123"));
    }

    #[test]
    fn test_append_bounded_bytes_caps_at_limit() {
        let mut buf = Vec::new();
        append_bounded_bytes(&mut buf, b"0123456789", 6);
        assert_eq!(buf, b"456789");
        append_bounded_bytes(&mut buf, b"ab", 6);
        assert_eq!(buf, b"6789ab");
    }
}
