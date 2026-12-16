//! src-tauri 命令 · update
//!
//! - update_get_state: 查询当前状态(给前端轮询 fallback 用)
//! - update_check: 探测 GitHub Releases latest
//! - update_download: 下载到本地(带进度推送)
//! - update_install: 执行更新并平滑重启
//! - update_reset: 重置状态(用户取消)
//!
//! 所有命令通过 `AppContext.services` 解析 `UpdateService` 单例。

use sielmi_core::error::SielmiError;
use sielmi_core::AppContext;
use sielmi_update::{UpdateInfo, UpdateState};
use tauri::{AppHandle, Emitter, State};

/// 查询当前更新状态快照
#[tauri::command]
pub async fn update_get_state(state: State<'_, AppContext>) -> Result<UpdateState, SielmiError> {
    let svc = state
        .service::<sielmi_update::UpdateService>()
        .await
        .map_err(|e| SielmiError::Updater(e.to_string()))?;
    Ok(svc.snapshot().await)
}

/// 探测 GitHub Releases latest。返回 UpdateInfo(同时写状态)
#[tauri::command]
pub async fn update_check(state: State<'_, AppContext>) -> Result<UpdateInfo, SielmiError> {
    let svc = state
        .service::<sielmi_update::UpdateService>()
        .await
        .map_err(|e| SielmiError::Updater(e.to_string()))?;
    svc.check()
        .await
        .map_err(|e| SielmiError::Updater(e.to_string()))
}

/// 下载 latest binary 到本地。返回文件路径。
/// 实时进度通过 `updater:progress` / `updater:event` 事件推送。
#[tauri::command]
pub async fn update_download(
    app: AppHandle,
    state: State<'_, AppContext>,
) -> Result<String, SielmiError> {
    let svc = state
        .service::<sielmi_update::UpdateService>()
        .await
        .map_err(|e| SielmiError::Updater(e.to_string()))?;

    // 桥接 UpdateService 广播进度到前端 Tauri 事件，下载结束立即回收转发任务
    let mut rx = svc.subscribe();
    let app_for_progress = app.clone();
    let bridge_task = tokio::spawn(async move {
        while let Ok(progress) = rx.recv().await {
            let _ = app_for_progress.emit("updater:progress", &progress);
        }
    });

    let download_res = svc
        .download(None)
        .await
        .map_err(|e| SielmiError::Updater(e.to_string()));
    bridge_task.abort();
    let path = download_res?;

    // 额外 emit 一个 phase=ready 事件(给 listen 兜底)
    let _ = app.emit("updater:event", "ready");

    Ok(path.to_string_lossy().into_owned())
}

/// 拉起系统原生安装包执行更新（macOS .dmg/.pkg、Windows .msi/.exe、Linux AppImage）
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    state: State<'_, AppContext>,
) -> Result<UpdateInstallResult, SielmiError> {
    let svc = state
        .service::<sielmi_update::UpdateService>()
        .await
        .map_err(|e| SielmiError::Updater(e.to_string()))?;
    let snap = svc.snapshot().await;
    let path = snap
        .downloaded_path
        .ok_or_else(|| SielmiError::Updater("尚未下载更新，请先调用 update_download".into()))?;

    let file_path = std::path::PathBuf::from(&path);
    if !file_path.exists() {
        return Err(SielmiError::Updater(
            "下载的安装包不存在，请重新下载".into(),
        ));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(metadata) = tokio::fs::metadata(&file_path).await {
            let mut perms = metadata.permissions();
            perms.set_mode(0o755);
            let _ = tokio::fs::set_permissions(&file_path, perms).await;
        }
    }

    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(&path, None::<&str>)
        .map_err(|e| SielmiError::Updater(format!("拉起系统安装器失败，请手动打开 {path}: {e}")))?;

    Ok(UpdateInstallResult {
        downloaded_path: path,
        note: "已拉起系统更新安装器，请按向导完成升级并重启应用".into(),
    })
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallResult {
    pub downloaded_path: String,
    pub note: String,
}

/// 重置状态(用户取消 / 完成后清场)
#[tauri::command]
pub async fn update_reset(state: State<'_, AppContext>) -> Result<(), SielmiError> {
    let svc = state
        .service::<sielmi_update::UpdateService>()
        .await
        .map_err(|e| SielmiError::Updater(e.to_string()))?;
    svc.reset().await;
    Ok(())
}
