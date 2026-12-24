//! src-tauri 命令 · 视频导出、8 维消重矩阵与剪映草稿交付
//!
//! 宿主薄分发层 (Thin IPC Adapter):
//! - export_plan: 按 quick/custom/silent 模式生成导出计划
//! - export_validate_params: 校验自定义编码参数
//! - export_render_subtitles: 渲染字幕文本
//! - video_build_plans: 按 4 策略生成多视频编排计划
//! - export_capcut_draft: 导出剪映工程草稿
//! - export_get_dedup_preset: 获取消重预设
//! - export_render_video: 调度 GPU 加速流水线压制成片
//! - export_batch_fission: 批量并发生成独特指纹裂变视频
//! - export_open_folder: 打开本地文件夹
//! - export_launch_jianying: 唤起剪映 PC 客户端

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use crate::path_guard::{
    allow_asset_file, ensure_readable_dir, ensure_readable_file, ensure_writable_target,
};
use sielmi_core::domain::{ExportStrategy, MediaFile, ProjectSettings, Timeline};
use sielmi_core::error::SielmiError;
use sielmi_core::CancelToken;
pub use sielmi_export::capcut::{CapcutDraftOptions, CapcutDraftResult};
pub use sielmi_export::fcpxml::{export_fcpxml_file, FcpxmlOptions};
pub use sielmi_export::master::{
    DedupIntensity, DedupOptions, MasterOptions, PreFlightDedupReport,
};
pub use sielmi_export::pack::{export_pack_file, import_pack_file, SielmiPack};
pub use sielmi_export::renderer::{
    BatchFissionParams, BatchFissionResult, FissionProgressPayload, RenderProgressPayload,
    RenderVideoParams, RenderVideoResult,
};
use sielmi_export::{build_plans, OutputPlan, PlanOptions};
use sielmi_export::{
    create_capcut_draft, execute_batch_fission_cancellable, render_subtitles,
    render_video_pipeline_cancellable, validate_params, ExportMode, ExportParams, ExportPlan,
    ExportPlanner, SubtitleFormat, SubtitleItem,
};
use tauri::{Manager, State};

/// 导出任务取消令牌注册表（支持前端通过 jobId 实时中止 FFmpeg 子进程）
pub struct JobRegistry(Mutex<HashMap<String, CancelToken>>);

impl Default for JobRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl JobRegistry {
    pub fn new() -> Self {
        Self(Mutex::new(HashMap::new()))
    }

    pub fn register(&self, job_id: String, token: CancelToken) {
        if let Ok(mut map) = self.0.lock() {
            map.insert(job_id, token);
        }
    }

    pub fn cancel(&self, job_id: &str) -> bool {
        if let Ok(map) = self.0.lock() {
            if let Some(token) = map.get(job_id) {
                token.cancel();
                return true;
            }
        }
        false
    }

    pub fn remove(&self, job_id: &str) {
        if let Ok(mut map) = self.0.lock() {
            map.remove(job_id);
        }
    }
}

struct JobGuard<'a> {
    registry: &'a JobRegistry,
    job_id: Option<String>,
}

impl<'a> Drop for JobGuard<'a> {
    fn drop(&mut self) {
        if let Some(ref id) = self.job_id {
            self.registry.remove(id);
        }
    }
}

/// 按模式生成导出计划
#[tauri::command]
pub async fn export_plan(
    mode: ExportMode,
    settings: Option<ProjectSettings>,
) -> Result<ExportPlan, SielmiError> {
    ExportPlanner::new()
        .plan(mode, settings.as_ref())
        .map_err(|e| SielmiError::InvalidInput(e.to_string()))
}

/// 校验自定义编码参数
#[tauri::command]
pub async fn export_validate_params(params: ExportParams) -> Result<(), SielmiError> {
    validate_params(&params).map_err(|e| SielmiError::InvalidInput(e.to_string()))
}

/// 渲染字幕文本 (SRT / ASS / VTT)
#[tauri::command]
pub async fn export_render_subtitles(
    items: Vec<SubtitleItem>,
    format: SubtitleFormat,
) -> Result<String, SielmiError> {
    render_subtitles(&items, format).map_err(|e| SielmiError::InvalidInput(e.to_string()))
}

/// 按 4 策略生成多视频编排计划
#[tauri::command]
pub async fn video_build_plans(
    sources: Vec<PathBuf>,
    strategy: ExportStrategy,
    options: Option<PlanOptions>,
) -> Result<Vec<OutputPlan>, SielmiError> {
    let opts = options.unwrap_or_default();
    build_plans(&sources, strategy, &opts).map_err(|e| SielmiError::InvalidInput(e.to_string()))
}

/// 导出剪映工程草稿 (.draft 完整多轨与材料)
#[tauri::command]
pub async fn export_capcut_draft(
    params: CapcutDraftOptions,
) -> Result<CapcutDraftResult, SielmiError> {
    create_capcut_draft(params)
}

/// 获取 8 维消重矩阵预设 (轻度/标准/强力)
#[tauri::command]
pub async fn export_get_dedup_preset(
    intensity: DedupIntensity,
) -> Result<DedupOptions, SielmiError> {
    Ok(match intensity {
        DedupIntensity::Mild => DedupOptions::mild(),
        DedupIntensity::Standard => DedupOptions::standard(),
        DedupIntensity::Aggressive => DedupOptions::aggressive(),
        DedupIntensity::Custom => DedupOptions::standard(),
    })
}

/// 发布前原创度与平台合规自检体检 (P1-4)
#[tauri::command]
pub async fn export_evaluate_preflight(
    options: MasterOptions,
    has_original_clips: Option<bool>,
    hard_sub_detected: Option<bool>,
) -> Result<PreFlightDedupReport, SielmiError> {
    Ok(options.evaluate_preflight(
        has_original_clips.unwrap_or(false),
        hard_sub_detected.unwrap_or(false),
    ))
}

/// 使用 FFmpeg 压制渲染视频 (GPU 加速 + 8 维消重 + 环境模糊 + 侧链闪避)
#[tauri::command]
pub async fn export_render_video(
    app_handle: tauri::AppHandle,
    params: RenderVideoParams,
    on_progress: tauri::ipc::Channel<RenderProgressPayload>,
    job_registry: State<'_, JobRegistry>,
) -> Result<RenderVideoResult, SielmiError> {
    let cancel = CancelToken::new();
    let job_id = params.job_id.clone().filter(|s| !s.trim().is_empty());
    if let Some(ref id) = job_id {
        job_registry.register(id.clone(), cancel.clone());
    }
    let _guard = JobGuard {
        registry: &job_registry,
        job_id,
    };

    let preset = params.platform_preset.as_deref().unwrap_or("douyin");
    let validated_video = ensure_readable_file(std::path::Path::new(&params.video_path))?;
    let validated_voice = params
        .voice_path
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(|s| ensure_readable_file(std::path::Path::new(s)))
        .transpose()?;
    let validated_bgm = params
        .bgm_path
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(|s| ensure_readable_file(std::path::Path::new(s)))
        .transpose()?;

    let output_file: PathBuf = if let Some(out) = params.output_path {
        ensure_writable_target(std::path::Path::new(&out))?
    } else {
        let download_dir = app_handle
            .path()
            .download_dir()
            .unwrap_or_else(|_| std::env::temp_dir());
        let filename = format!(
            "sielmi_{}_{}.mp4",
            preset.to_lowercase().replace([' ', '/'], "_"),
            chrono::Utc::now().timestamp_millis()
        );
        download_dir.join(filename)
    };

    let mut dedup = params.dedup.unwrap_or_default();
    if let Some(z) = params.anti_dup_zoom {
        dedup.enable_zoom = true;
        dedup.zoom_rate = z;
    }

    let enable_blur = params.enable_ambient_blur.unwrap_or(true);
    let ch_clone = on_progress.clone();

    // 动态探测素材预估真实时长，避免进度百分比在非 60 秒视频时断层失真
    let total_expected_dur = if let Ok(ff) = sielmi_detect::Ffmpeg::discover() {
        ff.probe_cancellable(&validated_video, &cancel)
            .await
            .map(|p| p.duration_seconds)
            .unwrap_or(60.0)
            .max(1.0)
    } else {
        60.0
    };

    let video_str = validated_video.to_string_lossy().into_owned();
    let voice_str = validated_voice.map(|p| p.to_string_lossy().into_owned());
    let bgm_str = validated_bgm.map(|p| p.to_string_lossy().into_owned());

    let render_res = render_video_pipeline_cancellable(
        &video_str,
        voice_str.as_deref(),
        &params.subtitles,
        Some(preset),
        enable_blur,
        &dedup,
        params.scene_cuts.as_deref(),
        bgm_str.as_deref(),
        params.bgm_volume,
        params.enable_audio_ducking.unwrap_or(true),
        params.subtitle_style.as_deref(),
        &output_file,
        &cancel,
        Some(Box::new(move |secs: f64| {
            let pct = (secs / total_expected_dur * 100.0).clamp(0.0, 99.0);
            let _ = ch_clone.send(RenderProgressPayload {
                percent: pct,
                time_seconds: secs,
                phase: "rendering".into(),
            });
        })),
    )
    .await;

    let (total_duration, size_bytes) = match render_res {
        Ok(v) => v,
        Err(e) => {
            if cancel.is_cancelled() {
                let _ = tokio::fs::remove_file(&output_file).await;
                return Err(SielmiError::Cancelled("视频渲染已取消".into()));
            }
            return Err(e);
        }
    };

    let _ = on_progress.send(RenderProgressPayload {
        percent: 100.0,
        time_seconds: total_duration,
        phase: "completed".into(),
    });
    allow_asset_file(&app_handle, &output_file);

    Ok(RenderVideoResult {
        output_path: output_file.to_string_lossy().to_string(),
        duration_seconds: total_duration,
        size_bytes,
    })
}

/// 批量裂变引擎: 基于 8 维消重矩阵生成 N 份参数各异的防重成片
#[tauri::command]
pub async fn export_batch_fission(
    app_handle: tauri::AppHandle,
    params: BatchFissionParams,
    on_progress: tauri::ipc::Channel<FissionProgressPayload>,
    job_registry: State<'_, JobRegistry>,
) -> Result<BatchFissionResult, SielmiError> {
    let cancel = CancelToken::new();
    let job_id = params.job_id.clone().filter(|s| !s.trim().is_empty());
    if let Some(ref id) = job_id {
        job_registry.register(id.clone(), cancel.clone());
    }
    let _guard = JobGuard {
        registry: &job_registry,
        job_id,
    };

    let output_dir: PathBuf = if let Some(dir) = &params.output_dir {
        ensure_writable_target(std::path::Path::new(dir))?
    } else {
        let download_dir = app_handle
            .path()
            .download_dir()
            .unwrap_or_else(|_| std::env::temp_dir());
        download_dir.join(format!("fission_{}", chrono::Utc::now().timestamp_millis()))
    };

    let res = execute_batch_fission_cancellable(
        params,
        &output_dir,
        &cancel,
        move |idx, total, pct, msg| {
            let _ = on_progress.send(FissionProgressPayload {
                current_index: idx,
                total_count: total,
                percent: pct,
                message: msg,
            });
        },
    )
    .await;

    match res {
        Ok(v) => Ok(v),
        Err(e) => {
            if cancel.is_cancelled() {
                Err(SielmiError::Cancelled("批量裂变已取消".into()))
            } else {
                Err(e)
            }
        }
    }
}

/// 取消正在执行的视频压制或批量裂变任务
#[tauri::command]
pub fn export_cancel(job_id: String, state: State<'_, JobRegistry>) -> Result<bool, SielmiError> {
    Ok(state.cancel(&job_id))
}

/// 在操作系统文件资源管理器中安全打开指定路径
#[tauri::command]
pub async fn export_open_folder(app: tauri::AppHandle, path: String) -> Result<(), SielmiError> {
    let p = std::path::PathBuf::from(&path);
    let canon = if p.is_dir() {
        ensure_readable_dir(&p)?
    } else {
        ensure_readable_file(&p)?
    };

    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .reveal_item_in_dir(&canon)
        .map_err(|e| SielmiError::Io(format!("打开系统目录失败: {e}")))?;

    Ok(())
}

/// 唤起本机剪映 PC 客户端
#[tauri::command]
pub async fn export_launch_jianying() -> Result<(), SielmiError> {
    #[cfg(target_os = "macos")]
    {
        let status = tokio::process::Command::new("open")
            .args(["-a", "JianyingPro"])
            .status()
            .await;
        if !matches!(status, Ok(ref s) if s.success()) {
            let alt_status = tokio::process::Command::new("open")
                .args(["-a", "剪映专业版"])
                .status()
                .await;
            if !matches!(alt_status, Ok(ref s) if s.success()) {
                return Err(SielmiError::Other(
                    "未能在本机发现已安装的剪映专业版应用程序".into(),
                ));
            }
        }
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            let possible_exe = std::path::PathBuf::from(local_app_data)
                .join("JianyingPro")
                .join("Apps")
                .join("JianyingPro.exe");
            if possible_exe.exists() {
                tokio::process::Command::new(possible_exe)
                    .spawn()
                    .map_err(|e| SielmiError::Io(format!("启动剪映失败: {e}")))?;
                return Ok(());
            }
        }
        Err(SielmiError::Other(
            "未能在本机默认路径发现剪映可执行文件".into(),
        ))
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err(SielmiError::Other(
            "Linux 及其他平台暂不支持直接唤起剪映客户端".into(),
        ))
    }
}

/// 导出 Final Cut Pro XML (FCPXML 1.10) 格式时间线工程文件
#[tauri::command]
pub async fn export_fcpxml_timeline(
    timeline: Timeline,
    media_files: Vec<MediaFile>,
    options: FcpxmlOptions,
    output_path: String,
) -> Result<String, SielmiError> {
    let path = ensure_writable_target(std::path::Path::new(&output_path))?;
    export_fcpxml_file(&timeline, &media_files, &options, &path)
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| SielmiError::Other(e.to_string()))
}

/// 导出创作者资产模板包 (.sielmi-pack)
#[tauri::command]
pub async fn export_template_pack(
    pack: SielmiPack,
    output_path: String,
) -> Result<String, SielmiError> {
    let path = ensure_writable_target(std::path::Path::new(&output_path))?;
    export_pack_file(&pack, &path)
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| SielmiError::Other(e.to_string()))
}

/// 导入并解析创作者资产模板包 (.sielmi-pack)
#[tauri::command]
pub async fn import_template_pack(pack_path: String) -> Result<SielmiPack, SielmiError> {
    let path = ensure_readable_file(std::path::Path::new(&pack_path))?;
    import_pack_file(&path).map_err(|e| SielmiError::Other(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_registry_register_cancel_and_remove() {
        let reg = JobRegistry::new();
        let token = CancelToken::new();
        assert!(!reg.cancel("missing-job"));

        reg.register("job-1".into(), token.clone());
        assert!(!token.is_cancelled());
        assert!(reg.cancel("job-1"));
        assert!(token.is_cancelled());

        reg.remove("job-1");
        assert!(!reg.cancel("job-1"));
    }
}
