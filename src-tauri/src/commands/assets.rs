//! src-tauri 命令 · assets (素材资产管理)
//!
//! - assets_scan       : 扫描目录,返回可导入素材列表
//! - assets_metadata   : ffprobe 抽取单个素材元数据
//! - assets_thumbnail  : ffmpeg 生成首帧缩略图
//! - assets_search     : 在已有 media_files 中按 substring 过滤
//!
//! 所有命令通过 `AppContext.services` 解析 `AssetService` 单例。

use sielmi_core::error::SielmiError;
use sielmi_core::{AppContext, CancelToken};
use sielmi_detect::proxy::{
    extract_audio_peaks, generate_proxy_video, ProxyArtifact, ProxyConfig, WaveformPeaks,
};
use sielmi_detect::{Ffmpeg, FfmpegProbe};
use sielmi_storage::{AssetService, ScanResult, ThumbnailResult};
use tauri::{Manager, State};

use crate::path_guard::{
    allow_asset_dir, allow_asset_file, ensure_readable_dir, ensure_readable_file,
};

/// 扫描目录,返回可导入素材条目列表（校验目录边界并动态授权 Webview asset 协议读取）
#[tauri::command]
pub async fn assets_scan(
    app: tauri::AppHandle,
    state: State<'_, AppContext>,
    dir: String,
    recursive: Option<bool>,
) -> Result<ScanResult, SielmiError> {
    let rec = recursive.unwrap_or(false);
    let canon_dir = ensure_readable_dir(std::path::Path::new(&dir))?;
    allow_asset_dir(&app, &canon_dir, rec);

    let svc = state
        .service::<AssetService>()
        .await
        .map_err(|e| SielmiError::Project(e.to_string()))?;
    let canon_str = canon_dir.to_string_lossy().into_owned();
    svc.scan(&canon_str, rec)
        .map_err(|e| SielmiError::Project(e.to_string()))
}

/// 提取单个素材的元数据 (duration / resolution / codec / size)
#[tauri::command]
pub async fn assets_metadata(
    app: tauri::AppHandle,
    _state: State<'_, AppContext>,
    path: String,
) -> Result<FfmpegProbe, SielmiError> {
    let canon = ensure_readable_file(std::path::Path::new(&path))?;
    allow_asset_file(&app, &canon);

    let ff = Ffmpeg::discover()?;
    ff.probe(&canon).await
}

/// 生成首帧缩略图,返回本地路径（动态授权输入素材与输出缩略图 asset 协议访问）
#[tauri::command]
pub async fn assets_thumbnail(
    app: tauri::AppHandle,
    state: State<'_, AppContext>,
    path: String,
    width: Option<u32>,
) -> Result<ThumbnailResult, SielmiError> {
    let canon = ensure_readable_file(std::path::Path::new(&path))?;
    allow_asset_file(&app, &canon);

    let svc = state
        .service::<AssetService>()
        .await
        .map_err(|e| SielmiError::Project(e.to_string()))?;
    let canon_str = canon.to_string_lossy().into_owned();
    let w = width.unwrap_or(320);
    let out = svc
        .resolve_thumbnail_cache_path(&canon_str)
        .map_err(|e| SielmiError::Project(e.to_string()))?;

    let src_meta = tokio::fs::metadata(&canon)
        .await
        .map_err(|e| SielmiError::Io(e.to_string()))?;
    let cache_hit = if let Ok(cache_meta) = tokio::fs::metadata(&out).await {
        let fresh = match (cache_meta.modified(), src_meta.modified()) {
            (Ok(cm), Ok(sm)) => cm >= sm,
            _ => true,
        };
        cache_meta.len() > 0 && fresh
    } else {
        false
    };

    if !cache_hit {
        let ff = Ffmpeg::discover()?;
        ff.extract_thumbnail(&canon, &out, w, &CancelToken::new())
            .await?;
    }

    let res = ThumbnailResult {
        source: canon_str,
        thumbnail_path: out.to_string_lossy().into_owned(),
        width: w,
        height: 0,
    };
    allow_asset_file(&app, std::path::Path::new(&res.thumbnail_path));
    Ok(res)
}

/// 在已有 media_files 中按 substring 过滤
#[tauri::command]
pub async fn assets_search(
    state: State<'_, AppContext>,
    media_paths: Vec<String>,
    pattern: String,
) -> Result<Vec<String>, SielmiError> {
    let svc = state
        .service::<AssetService>()
        .await
        .map_err(|e| SielmiError::Project(e.to_string()))?;
    Ok(svc.search(&media_paths, &pattern))
}

/// 生成或复用 720p GOP=15 代理剪辑流 (P1-3)
#[tauri::command]
pub async fn assets_generate_proxy(
    app: tauri::AppHandle,
    source_path: String,
    config: Option<ProxyConfig>,
) -> Result<ProxyArtifact, SielmiError> {
    let p = ensure_readable_file(std::path::Path::new(&source_path))?;
    allow_asset_file(&app, &p);
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| SielmiError::Io(e.to_string()))?
        .join("proxies");
    let cfg = config.unwrap_or_default();
    let cancel = sielmi_core::CancelToken::new();
    let artifact = generate_proxy_video(&p, &cache_dir, &cfg, &cancel)
        .await
        .map_err(SielmiError::Ffmpeg)?;
    allow_asset_file(&app, &artifact.proxy_path);
    Ok(artifact)
}

/// 提取并缓存音频波形归一化峰值数据 (P1-3)
#[tauri::command]
pub async fn assets_get_waveform_peaks(
    app: tauri::AppHandle,
    source_path: String,
    buckets: Option<usize>,
) -> Result<WaveformPeaks, SielmiError> {
    let p = ensure_readable_file(std::path::Path::new(&source_path))?;
    allow_asset_file(&app, &p);
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| SielmiError::Io(e.to_string()))?
        .join("waveforms");
    let cancel = sielmi_core::CancelToken::new();
    extract_audio_peaks(&p, &cache_dir, buckets.unwrap_or(200), &cancel)
        .await
        .map_err(SielmiError::Ffmpeg)
}

/// 媒体访问网关：校验用户选中的本地媒体/配音/BGM 路径并动态授予 `asset://` 协议读取权限
#[tauri::command]
pub async fn assets_authorize_path(
    app: tauri::AppHandle,
    path: String,
) -> Result<String, SielmiError> {
    let canon = ensure_readable_file(std::path::Path::new(&path))?;
    allow_asset_file(&app, &canon);
    Ok(canon.to_string_lossy().into_owned())
}
