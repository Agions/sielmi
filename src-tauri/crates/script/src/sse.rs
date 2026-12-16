//! SSE (Server-Sent Events) 流式响应解析器
//!
//! 统一支持 OpenAI 兼容协议、Anthropic Claude 与 Google Gemini 的流式增量解析。

/// 解析 OpenAI 兼容 SSE 行 (`data: {"choices":[{"delta":{"content":"..."}}]}`)
pub fn parse_openai_sse_delta(line: &str) -> Option<String> {
    let trimmed = line.trim();
    let payload = trimmed.strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let val: serde_json::Value = serde_json::from_str(payload).ok()?;
    let delta = val
        .get("choices")?
        .get(0)?
        .get("delta")?
        .get("content")?
        .as_str()?;
    if delta.is_empty() {
        None
    } else {
        Some(delta.to_string())
    }
}

/// 解析 Anthropic Claude SSE 行 (`data: {"type":"content_block_delta","delta":{"text":"..."}}`)
pub fn parse_claude_sse_delta(line: &str) -> Option<String> {
    let trimmed = line.trim();
    let payload = trimmed.strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let val: serde_json::Value = serde_json::from_str(payload).ok()?;
    if val.get("type").and_then(|v| v.as_str()) != Some("content_block_delta") {
        return None;
    }
    let text = val.get("delta")?.get("text")?.as_str()?;
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

/// 解析 Google Gemini SSE 行 (`data: {"candidates":[{"content":{"parts":[{"text":"..."}]}}]}`)
pub fn parse_gemini_sse_delta(line: &str) -> Option<String> {
    let trimmed = line.trim();
    let payload = trimmed.strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let val: serde_json::Value = serde_json::from_str(payload).ok()?;
    let parts = val
        .get("candidates")?
        .get(0)?
        .get("content")?
        .get("parts")?
        .as_array()?;
    let mut out = String::new();
    for p in parts {
        if let Some(t) = p.get("text").and_then(|v| v.as_str()) {
            out.push_str(t);
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_openai_sse_lines_and_ignores_done() {
        assert_eq!(
            parse_openai_sse_delta(r#"data: {"choices":[{"delta":{"content":"没想到"}}]}"#),
            Some("没想到".into())
        );
        assert_eq!(parse_openai_sse_delta("data: [DONE]"), None);
        assert_eq!(parse_openai_sse_delta(": keepalive"), None);
    }

    #[test]
    fn parses_claude_and_gemini_sse_lines() {
        assert_eq!(
            parse_claude_sse_delta(
                r#"data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"反转来了"}}"#
            ),
            Some("反转来了".into())
        );
        assert_eq!(
            parse_gemini_sse_delta(
                r#"data: {"candidates":[{"content":{"parts":[{"text":"第一幕"}]}}]}"#
            ),
            Some("第一幕".into())
        );
    }
}
