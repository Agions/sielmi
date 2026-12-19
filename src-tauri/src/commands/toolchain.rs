//! src-tauri 命令 · toolchain 托管工具链探测与一键下载器薄适配层
//!
//! 核心探测、流式下载、SHA-256 校验与归档提取逻辑已下沉至 `sielmi_core::toolchain`，
//! 本模块仅负责 Tauri `AppHandle` 目录解析、`Channel` 进度转发与 `ConfigService` 快照同步。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use tauri::{Manager, State};
use tokio::sync::Mutex;

use sielmi_core::error::SielmiError;
use sielmi_core::services::ConfigService;
pub use sielmi_core::toolchain::{
    current_platform_tag, default_download_url, install_component, probe_binary_status,
    probe_whisper_model_with_override, ToolchainComponent, ToolchainProgressEvent, ToolchainStatus,
    ToolchainUrls,
};
use sielmi_core::tools::register_tool_bin_dir;
use sielmi_core::{AppContext, CancelToken};

use crate::commands::settings::persist_snapshot;

/// 运行期工具下载并发保护与取消令牌池
#[derive(Debug, Default)]
pub struct ToolchainState {
    active: Arc<Mutex<HashMap<String, CancelToken>>>,
}

impl ToolchainState {
    pub fn new() -> Self {
        Self::default()
    }
}

fn app_tools_root(app: &tauri::AppHandle) -> Result<PathBuf, SielmiError> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| SielmiError::Io(format!("无法获取 app data 目录: {e}")))?;
    Ok(base.join("tools"))
}

/// 探测本机与 AppData 托管目录工具链就绪状态
#[tauri::command]
pub async fn toolchain_status(
    app: tauri::AppHandle,
    app_ctx: State<'_, AppContext>,
) -> Result<ToolchainStatus, SielmiError> {
    let tools_dir = app_tools_root(&app)?;
    register_tool_bin_dir(tools_dir.join("bin"));

    let configured_model = if let Ok(svc) = app_ctx.service::<ConfigService>().await {
        svc.snapshot().await.asr_whisper_model_path
    } else {
        None
    };

    let (ffmpeg, ffprobe, whisper_cli, whisper_model) = tokio::join!(
        probe_binary_status("ffmpeg", Some("-version")),
        probe_binary_status("ffprobe", Some("-version")),
        probe_binary_status("whisper-cli", None),
        probe_whisper_model_with_override(configured_model)
    );

    Ok(ToolchainStatus {
        platform: current_platform_tag().to_string(),
        tools_dir: tools_dir.to_string_lossy().into_owned(),
        ffmpeg,
        ffprobe,
        whisper_cli,
        whisper_model,
        recommended_urls: ToolchainUrls {
            ffmpeg: default_download_url(ToolchainComponent::Ffmpeg).to_string(),
            whisper_cli: default_download_url(ToolchainComponent::WhisperCli).to_string(),
            whisper_model: default_download_url(ToolchainComponent::WhisperModel).to_string(),
        },
    })
}

/// 一键下载并安装指定工具链组件到 `<app_data_dir>/tools`
#[tauri::command]
pub async fn toolchain_download(
    app: tauri::AppHandle,
    app_ctx: State<'_, AppContext>,
    state: State<'_, ToolchainState>,
    component: ToolchainComponent,
    custom_url: Option<String>,
    expected_sha256: Option<String>,
    on_progress: tauri::ipc::Channel<ToolchainProgressEvent>,
) -> Result<ToolchainStatus, SielmiError> {
    let key = component.key().to_string();
    let cancel = CancelToken::new();

    {
        let mut guard = state.active.lock().await;
        if guard.contains_key(&key) {
            return Err(SielmiError::Pipeline(format!(
                "{} 正在下载中，请勿重复启动",
                component.label()
            )));
        }
        guard.insert(key.clone(), cancel.clone());
    }

    let tools_dir = app_tools_root(&app)?;
    let channel_ref = &on_progress;
    let forward_progress = move |ev: ToolchainProgressEvent| {
        let _ = channel_ref.send(ev);
    };

    let result = install_component(
        &tools_dir,
        component,
        custom_url.as_deref(),
        expected_sha256.as_deref(),
        &cancel,
        &forward_progress,
    )
    .await;

    state.active.lock().await.remove(&key);

    match result {
        Ok(outcome) => {
            if let Some(cli_path) = outcome.installed_cli_path {
                if let Ok(svc) = app_ctx.service::<ConfigService>().await {
                    let mut snap = svc.snapshot().await;
                    snap.asr_whisper_cli_path = Some(cli_path.to_string_lossy().into_owned());
                    let _ = persist_snapshot(&app, &app_ctx, snap).await;
                }
            }
            if let Some(model_path) = outcome.installed_model_path {
                if let Ok(svc) = app_ctx.service::<ConfigService>().await {
                    let mut snap = svc.snapshot().await;
                    snap.asr_whisper_model_path = Some(model_path.to_string_lossy().into_owned());
                    let _ = persist_snapshot(&app, &app_ctx, snap).await;
                }
            }
            toolchain_status(app, app_ctx).await
        }
        Err(e) => {
            let _ = on_progress.send(ToolchainProgressEvent {
                component,
                phase: "error".to_string(),
                downloaded_bytes: 0,
                total_bytes: None,
                percent: None,
                message: e.to_string(),
            });
            Err(e)
        }
    }
}

/// 取消指定或全部正在进行的工具链下载
#[tauri::command]
pub async fn toolchain_cancel(
    state: State<'_, ToolchainState>,
    component: Option<ToolchainComponent>,
) -> Result<bool, SielmiError> {
    let guard = state.active.lock().await;
    if let Some(c) = component {
        if let Some(tok) = guard.get(c.key()) {
            tok.cancel();
            return Ok(true);
        }
        return Ok(false);
    }
    let any = !guard.is_empty();
    for tok in guard.values() {
        tok.cancel();
    }
    Ok(any)
}

/// 在系统文件管理器中打开 AppData 托管工具目录（方便手动放入二进制或离线模型）
#[tauri::command]
pub async fn toolchain_open_dir(app: tauri::AppHandle) -> Result<String, SielmiError> {
    let tools_dir = app_tools_root(&app)?;
    tokio::fs::create_dir_all(tools_dir.join("bin"))
        .await
        .map_err(|e| SielmiError::Io(e.to_string()))?;
    tokio::fs::create_dir_all(tools_dir.join("models"))
        .await
        .map_err(|e| SielmiError::Io(e.to_string()))?;

    use tauri_plugin_opener::OpenerExt;
    let _ = app
        .opener()
        .open_path(tools_dir.to_string_lossy().as_ref(), None::<&str>);

    Ok(tools_dir.to_string_lossy().into_owned())
}
