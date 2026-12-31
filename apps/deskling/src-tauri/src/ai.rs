//! AI chat: OpenAI-compatible streaming client, Windows Credential Manager key,
//! and local chat history. The frontend owns persona/prompt; Rust owns secrets and HTTP.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

const KEYRING_SERVICE: &str = "deskling";
const KEYRING_USER: &str = "ai-api-key";

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct AiSettings {
    pub base_url: String,
    pub model: String,
    pub temperature: f32,
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub credential: Option<String>,
}

impl Default for AiSettings {
    fn default() -> Self {
        // Deskling 自带 FreeLLMAPI sidecar；没有配置文件时默认用它（Key 自动读取）。
        Self {
            base_url: "http://127.0.0.1:3001/v1".into(),
            model: "auto".into(),
            temperature: 0.8,
            revision: 0,
            credential: None,
        }
    }
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_tokens: u32,
    /// 服务端没有返回 usage 时按字数估算。
    #[serde(default)]
    pub estimated: bool,
}

impl TokenUsage {
    fn estimated(prompt: u32, completion: u32) -> Self {
        Self {
            prompt_tokens: prompt,
            completion_tokens: completion,
            total_tokens: prompt.saturating_add(completion),
            estimated: true,
        }
    }

    #[allow(dead_code)]
    fn merge(&mut self, other: &TokenUsage) {
        self.prompt_tokens = self.prompt_tokens.saturating_add(other.prompt_tokens);
        self.completion_tokens = self
            .completion_tokens
            .saturating_add(other.completion_tokens);
        self.total_tokens = self.total_tokens.saturating_add(other.total_tokens);
        self.estimated = self.estimated || other.estimated;
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub receipts: Vec<String>,
    pub role: String,
    pub content: String,
    pub ts: i64,
    /// 相对应用数据目录的图片路径，形如 `images/<ts>-<i>.png`。
    #[serde(default)]
    pub images: Vec<String>,
    /// 助手消息的 token 用量；用户消息通常没有。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage: Option<TokenUsage>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AiEvent {
    Delta {
        text: String,
    },
    Done {
        text: String,
    },
    Error {
        message: String,
    },
    /// 工具调用轨迹：state = call/done，detail 是参数或结果摘要。
    Tool {
        name: String,
        state: String,
        detail: String,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatResult {
    pub text: String,
    pub history: Vec<ChatMessage>,
    pub cancelled: bool,
    pub usage: TokenUsage,
    pub todos_changed: bool,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn estimate_tokens(text: &str) -> u32 {
    let mut cjk = 0u64;
    let mut other = 0u64;
    for c in text.chars() {
        let code = c as u32;
        if (0x3400..=0x4DBF).contains(&code)
            || (0x4E00..=0x9FFF).contains(&code)
            || (0xF900..=0xFAFF).contains(&code)
            || (0x3000..=0x303F).contains(&code)
            || (0xFF00..=0xFFEF).contains(&code)
        {
            cjk += 1;
        } else {
            other += 1;
        }
    }
    (cjk as f64 + other as f64 / 4.0).ceil() as u32
}

fn usage_from_value(value: &serde_json::Value) -> Option<TokenUsage> {
    let prompt = value
        .get("prompt_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let completion = value
        .get("completion_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let total = value
        .get("total_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    if prompt == 0 && completion == 0 && total == 0 {
        return None;
    }
    Some(TokenUsage {
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: if total > 0 {
            total
        } else {
            prompt.saturating_add(completion)
        },
        estimated: false,
    })
}

#[cfg(test)]
mod workflow_tests {
    #[test]
    fn embedded_service_has_exact_address() {
        assert!(super::is_freellmapi_base("http://127.0.0.1:3001/v1"));
        assert!(!super::is_freellmapi_base(
            "https://example.com/localhost:3001/v1"
        ));
        assert!(super::checked_url("https://user:pw@example.com").is_err());
    }
}

mod history;
mod model;
mod stream;
mod tool_calls;
pub use history::*;
pub use model::*;
use stream::stream_round;
/// 流式对话：delta 走 Channel，最终文本落历史并返回。`cancel` 置位时保留已收到的部分。
pub async fn chat(
    app: &AppHandle,
    pack: &str,
    on_event: Channel<AiEvent>,
    message: String,
    system: String,
    memory_rounds: usize,
    images: Vec<String>,
    history_images: bool,
    max_history_images: usize,
    tools_enabled: bool,
    allowed_tools: Vec<String>,
    embedded_key: Option<String>,
    cancel: Arc<AtomicBool>,
    preview_revision: Option<String>,
    model_revision: Option<u64>,
) -> Result<ChatResult, String> {
    if images.len() > 4 {
        return Err("一次最多 4 张图片".into());
    }
    let mut total = 0;
    for image in &images {
        if !image.starts_with("data:image/") {
            return Err("图片格式不对（只接受 data:image/*）".into());
        }
        total += image.len();
    }
    if total > 12 * 1024 * 1024 {
        return Err("图片总量太大（base64 上限约 12MB）".into());
    }
    let settings = load_settings(app);
    if model_revision.is_some_and(|v| v != settings.revision) {
        return Err("模型已切换，请重新查看发送内容".into());
    }
    let key = resolve_key(&settings, embedded_key);
    if let Err(message) = model::authorize(&settings, &key) {
        let _ = on_event.send(AiEvent::Error {
            message: message.clone(),
        });
        return Err(message);
    }
    let (history, generation) = {
        let _guard = HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
        let rows = load_history(app, pack)?;
        if preview_revision.is_some_and(|expected| revision(pack, &rows) != expected) {
            return Err("会话已变化，请重新预览".into());
        }
        (rows, history::register(pack, &cancel))
    };
    let mut messages = vec![serde_json::json!({
        "role": "system",
        "content": &system,
    })];
    let (start, with_images) =
        history_selection(&history, memory_rounds, history_images, max_history_images);

    let mut prompt_chars = String::new();
    prompt_chars.push_str(&system);
    prompt_chars.push_str(&message);
    let mut history_image_tokens = 0u32;
    for index in start..history.len() {
        let item = &history[index];
        prompt_chars.push_str(&item.content);
        let mut content = serde_json::json!(&item.content);
        if let Some(limit) = with_images.get(&index) {
            let mut parts = vec![serde_json::json!({ "type": "text", "text": &item.content })];
            for name in item.images.iter().take(*limit) {
                if let Ok(url) = read_image(app, name) {
                    if url.len() <= 4 * 1024 * 1024 {
                        parts.push(serde_json::json!({
                            "type": "image_url",
                            "image_url": { "url": url }
                        }));
                        history_image_tokens = history_image_tokens.saturating_add(85);
                    }
                }
            }
            if parts.len() > 1 {
                content = serde_json::Value::Array(parts);
            }
        }
        messages.push(serde_json::json!({
            "role": &item.role,
            "content": content,
        }));
    }

    let user_content = if images.is_empty() {
        serde_json::json!(&message)
    } else {
        let mut parts = vec![serde_json::json!({ "type": "text", "text": &message })];
        for image in &images {
            parts.push(serde_json::json!({
                "type": "image_url",
                "image_url": { "url": image }
            }));
        }
        serde_json::Value::Array(parts)
    };
    messages.push(serde_json::json!({
        "role": "user",
        "content": user_content,
    }));
    let prompt_estimate = estimate_tokens(&prompt_chars)
        .saturating_add(history_image_tokens)
        .saturating_add((images.len() as u32).saturating_mul(85));

    let url = format!(
        "{}/chat/completions",
        settings.base_url.trim_end_matches('/')
    );
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("HTTP 客户端创建失败：{e}"))?;

    let mut tools_active = tools_enabled;
    let mut retried_without_tools = false;
    let mut include_stream_usage = true;
    let mut all_text = String::new();
    let mut effects = String::new();
    let mut usage = TokenUsage::default();
    let mut todos_changed = false;
    let mut cancelled = false;
    let max_rounds = 4usize;

    let mut receipts = Vec::new();
    let request_id = rand::random::<u64>();
    let mut done_calls: BTreeMap<String, String> = BTreeMap::new();
    let mut round_index = 0;
    while round_index < max_rounds {
        history::ensure_current(pack, generation)?;
        if cancel.load(Ordering::Acquire) {
            cancelled = true;
            break;
        }
        let mut body = serde_json::json!({
            "model": &settings.model,
            "messages": &messages,
            "stream": true,
            "temperature": settings.temperature,
        });
        if include_stream_usage {
            body["stream_options"] = serde_json::json!({ "include_usage": true });
        }
        if tools_active {
            let mut definitions = crate::tools::definitions();
            if let Some(list) = definitions.as_array_mut() {
                list.retain(|item| {
                    allowed_tools
                        .iter()
                        .any(|n| n == item["function"]["name"].as_str().unwrap_or_default())
                });
            }
            body["tools"] = definitions;
            body["tool_choice"] = serde_json::json!("auto");
        }

        let round =
            match stream_round(&client, &url, key.as_deref(), &body, &on_event, &cancel).await {
                Ok(round) => round,
                Err(error) => {
                    let lower = error.to_lowercase();
                    if include_stream_usage
                        && (lower.contains("stream_options") || lower.contains("include_usage"))
                    {
                        include_stream_usage = false;
                        continue;
                    }
                    if tools_active
                        && !retried_without_tools
                        && (lower.contains("tool") || lower.contains("function"))
                    {
                        tools_active = false;
                        retried_without_tools = true;
                        continue;
                    }
                    let _ = on_event.send(AiEvent::Error {
                        message: error.clone(),
                    });
                    if todos_changed {
                        all_text.push_str(&format!(
                            "操作已生效，后续回复失败 {error}。请查阅操作回执，无需重复执行。"
                        ));
                        break;
                    }
                    return Err(error);
                }
            };

        round_index += 1;
        if let Some(next) = round.usage {
            if usage.total_tokens == 0 && usage.prompt_tokens == 0 && usage.completion_tokens == 0 {
                usage = next;
            } else {
                usage.merge(&next);
            }
        }
        all_text.push_str(&round.text);
        if round.cancelled {
            cancelled = true;
            break;
        }
        if round.tool_calls.is_empty() {
            break;
        }
        if round_index >= max_rounds {
            break;
        }

        let (prepared, tool_calls_json) = tool_calls::prepare(&round.tool_calls, round_index);
        messages.push(serde_json::json!({
            "role": "assistant",
            "content": round.text,
            "tool_calls": tool_calls_json
        }));

        for (id, name, raw, args) in prepared {
            if let Some(content) = done_calls.get(&id) {
                messages
                    .push(serde_json::json!({"role":"tool","tool_call_id":id,"content":content}));
                continue;
            }
            let detail: String = raw.chars().take(300).collect();
            let _ = on_event.send(AiEvent::Tool {
                name: name.clone(),
                state: "call".into(),
                detail,
            });
            if !tools_active || !allowed_tools.contains(&name) {
                return Err(format!("本次未授权工具 {name}"));
            }
            history::ensure_current(pack, generation)?;
            if cancel.load(Ordering::Acquire) {
                cancelled = true;
                break;
            }
            let outcome = crate::tools::execute(app, &name, &args, || {
                cancel.load(Ordering::Acquire) || history::ensure_current(pack, generation).is_err()
            })
            .await;
            if outcome.todos_changed {
                todos_changed = true;
            }
            if let Some(effect) = outcome.effect {
                effects.push_str(&effect);
            }
            let content = serde_json::to_string(&outcome.content).unwrap_or_else(|_| "{}".into());
            done_calls.insert(id.clone(), content.clone());
            let summary: String = if outcome.todos_changed {
                content.clone()
            } else {
                content.chars().take(600).collect()
            };
            if outcome.todos_changed {
                receipts.push(format!("请求 {request_id} · 操作 {id} · {name} {summary}"));
            }
            let _ = on_event.send(AiEvent::Tool {
                name: name.clone(),
                state: "done".into(),
                detail: summary,
            });
            messages.push(serde_json::json!({
                "role": "tool",
                "tool_call_id": id,
                "content": content
            }));
        }
    }

    if todos_changed && all_text.trim().is_empty() {
        all_text.push_str("待办操作已生效，请查看回执。")
    }
    let full = format!("{all_text}{effects}");
    if full.trim().is_empty() && !cancelled {
        let message = "AI 没有返回内容".to_string();
        let _ = on_event.send(AiEvent::Error {
            message: message.clone(),
        });
        return Err(message);
    }

    let _lock = HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    history::ensure_current(pack, generation)?;
    let mut history = load_history(app, pack)?;
    let user_ts = now_ms();
    let mut stored_images = Vec::new();
    for (index, image) in images.iter().enumerate() {
        match save_image(app, image, user_ts, index) {
            Ok(name) => stored_images.push(name),
            Err(error) => eprintln!("[deskling] 保存图片失败：{error}"),
        }
    }
    let completion_estimate = estimate_tokens(&full);
    if usage.total_tokens == 0 && usage.prompt_tokens == 0 && usage.completion_tokens == 0 {
        usage = TokenUsage::estimated(prompt_estimate, completion_estimate);
    } else {
        if usage.prompt_tokens == 0 {
            usage.prompt_tokens = prompt_estimate;
            usage.estimated = true;
        }
        if usage.completion_tokens == 0 && !full.is_empty() {
            usage.completion_tokens = completion_estimate;
            usage.estimated = true;
        }
        if usage.total_tokens == 0 {
            usage.total_tokens = usage.prompt_tokens.saturating_add(usage.completion_tokens);
        }
    }
    history.push(ChatMessage {
        id: format!("u-{user_ts}-{}", rand::random::<u64>()),
        receipts: Vec::new(),
        role: "user".into(),
        content: message,
        ts: user_ts,
        images: stored_images,
        usage: None,
    });
    let assistant_text = if cancelled && full.trim().is_empty() {
        "（已停止）".to_string()
    } else {
        full.clone()
    };
    history.push(ChatMessage {
        id: format!("a-{user_ts}-{}", rand::random::<u64>()),
        receipts,
        role: "assistant".into(),
        content: assistant_text,
        ts: now_ms(),
        images: Vec::new(),
        usage: Some(usage.clone()),
    });
    if history.len() > 200 {
        let drop = history.len() - 200;
        history.drain(..drop);
    }
    save_history(app, pack, &history)?;
    prune_images_public(app);

    let _ = on_event.send(AiEvent::Done { text: full.clone() });
    Ok(ChatResult {
        text: full,
        history,
        cancelled,
        usage,
        todos_changed,
    })
}
