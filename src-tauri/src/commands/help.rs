//! src-tauri 命令 · help (M5.7 · 接 sielmi-help)
//!
//! - help_topics: 全量主题列表 (可按分类过滤)
//! - help_topic_get: 按 id 取单篇主题 (含 markdown 正文)
//! - help_search: 加权全文搜索 (标题/关键词权重高于正文)
//!
//! `HelpRegistry::with_defaults()` 已统一注册至 `AppContext.services`。

use sielmi_core::error::SielmiError;
use sielmi_core::{AppContext, HelpCategory, HelpRegistry, HelpTopic, SearchHit};
use tauri::State;

/// 全量主题列表。category 非空时按分类过滤 (kebab-case,非法分类返回错误)。
#[tauri::command]
pub async fn help_topics(
    state: State<'_, AppContext>,
    category: Option<String>,
) -> Result<Vec<HelpTopic>, SielmiError> {
    let reg = state.service::<HelpRegistry>().await?;
    let topics = match category {
        Some(raw) if !raw.trim().is_empty() => {
            let cat = HelpCategory::parse(&raw)
                .ok_or_else(|| SielmiError::InvalidInput(format!("未知帮助分类: {raw}")))?;
            reg.list_by_category(cat)
        }
        _ => reg.list_all(),
    };
    Ok(topics.into_iter().cloned().collect())
}

/// 按 id 取单篇主题 (含 markdown 正文);不存在返回错误
#[tauri::command]
pub async fn help_topic_get(
    state: State<'_, AppContext>,
    id: String,
) -> Result<HelpTopic, SielmiError> {
    let reg = state.service::<HelpRegistry>().await?;
    reg.get(&id)
        .cloned()
        .map_err(|e| SielmiError::InvalidInput(e.to_string()))
}

/// 加权全文搜索。空查询返回空列表;按得分降序、同分按 id 升序。
#[tauri::command]
pub async fn help_search(
    state: State<'_, AppContext>,
    query: String,
) -> Result<Vec<SearchHit>, SielmiError> {
    let reg = state.service::<HelpRegistry>().await?;
    Ok(reg.search(&query))
}
