use super::*;
// ---------- AI chat ----------

#[tauri::command]
pub(crate) fn ai_get_settings(app: AppHandle) -> AiSettings {
    ai::load_settings(&app)
}

#[tauri::command]
pub(crate) async fn ai_probe(
    app: AppHandle,
    fla: State<'_, FreellmapiState>,
    settings: AiSettings,
    key: Option<String>,
    test_message: bool,
) -> Result<serde_json::Value, String> {
    let embedded = fla.key();
    ai::probe(&app, settings, key, embedded, false, test_message).await
}
#[tauri::command]
pub(crate) async fn ai_apply(
    app: AppHandle,
    fla: State<'_, FreellmapiState>,
    settings: AiSettings,
    key: Option<String>,
    test_message: bool,
) -> Result<serde_json::Value, String> {
    let embedded = fla.key();
    ai::probe(&app, settings, key, embedded, true, test_message).await
}

#[tauri::command]
pub(crate) fn ai_rollback(
    app: AppHandle,
    fla: State<'_, FreellmapiState>,
    revision: u64,
) -> Result<AiSettings, String> {
    ai::rollback(&app, fla.key(), revision)
}
#[tauri::command]
pub(crate) fn ai_context_preview(
    app: AppHandle,
    pack: String,
    memory_rounds: usize,
    history_images: bool,
    max_history_images: usize,
) -> Result<serde_json::Value, String> {
    let _lock = ai::HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    let settings = settings::load(&app).settings;
    let rows = ai::load_history(&app, &pack)?;
    let (start, slots) = ai::history_selection(
        &rows,
        if settings.chat.share_history {
            memory_rounds.min(settings.behavior.memory_rounds as usize)
        } else {
            0
        },
        history_images && settings.chat.history_images,
        max_history_images.min(settings.chat.max_history_images as usize),
    );
    let images: usize = slots
        .iter()
        .map(|(index, limit)| {
            rows[*index]
                .images
                .iter()
                .take(*limit)
                .filter(|name| ai::read_image(&app, name).is_ok_and(|v| v.len() <= 4 * 1024 * 1024))
                .count()
        })
        .sum();
    let history: Vec<_> = rows[start..]
        .iter()
        .map(|m| serde_json::json!({"role":m.role,"content":m.content}))
        .collect();
    Ok(
        serde_json::json!({"history":history,"images":images,"revision":ai::revision(&pack,&rows),"settings":settings.updated_at,"model":ai::load_settings(&app).revision}),
    )
}
#[tauri::command]
pub(crate) fn ai_has_key(app: AppHandle, fla: State<'_, FreellmapiState>) -> bool {
    let settings = ai::load_settings(&app);
    if ai::is_freellmapi_base(&settings.base_url) {
        // 内置路由的 Key 由 sidecar 管理，凭据管理器里的旧 Key 不算数。
        return fla.key().is_some();
    }
    ai::has_api_key(&settings)
}

#[tauri::command]
pub(crate) fn ai_set_key(app: AppHandle, key: String) -> Result<(), String> {
    if !key.is_empty() {
        return Err("请使用模型设置验证并保存".into());
    }
    ai::clear_key(&app)
}

fn history_pack(pack: Option<String>) -> String {
    pack.unwrap_or_else(|| "lulu".to_string())
}

#[tauri::command]
pub(crate) fn ai_history(app: AppHandle, pack: Option<String>) -> Result<Vec<ChatMessage>, String> {
    ai::load_history(&app, &history_pack(pack))
}

struct UndoHistory {
    pack: String,
    before: Vec<ChatMessage>,
    after: Vec<String>,
}
static UNDO: Mutex<Option<UndoHistory>> = Mutex::new(None);
pub(crate) fn retained_images() -> Vec<String> {
    UNDO.lock()
        .ok()
        .and_then(|u| {
            u.as_ref()
                .map(|item| item.before.iter().flat_map(|r| r.images.clone()).collect())
        })
        .unwrap_or_default()
}
#[tauri::command]
pub(crate) fn ai_history_undo(app: AppHandle, pack: String) -> Result<(), String> {
    let _lock = ai::HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    let mut slot = UNDO.lock().map_err(|e| e.to_string())?;
    let item = slot.as_ref().ok_or("没有可撤销的删除")?;
    if item.pack != pack
        || ai::load_history(&app, &pack)?
            .iter()
            .map(|m| &m.id)
            .ne(item.after.iter())
    {
        return Err("会话已改变，无法自动撤销".into());
    }
    ai::save_history_public(&app, &pack, &item.before)?;
    ai::invalidate(Some(&pack));
    let _ = app.emit("history-edited", &pack);
    *slot = None;
    Ok(())
}
#[tauri::command]
pub(crate) fn ai_history_delete(
    app: AppHandle,
    index: usize,
    message_id: String,
    pack: Option<String>,
) -> Result<Vec<ChatMessage>, String> {
    let pack = history_pack(pack);
    let _lock = ai::HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    let mut history = ai::load_history(&app, &pack)?;
    let before = history.clone();
    if index >= history.len() || history[index].id != message_id {
        return Err("消息已变化，请刷新后重试".into());
    }
    history.remove(index);
    ai::save_history_public(&app, &pack, &history)?;
    ai::invalidate(Some(&pack));
    let _ = app.emit("history-edited", &pack);
    *UNDO.lock().map_err(|e| e.to_string())? = Some(UndoHistory {
        pack: pack.clone(),
        before,
        after: history.iter().map(|m| m.id.clone()).collect(),
    });
    ai::prune_images_public(&app);
    Ok(history)
}

/// 删除一条消息所在的整轮（用户 + 紧随其后的助手回复）。
#[tauri::command]
pub(crate) fn ai_history_clear_round(
    app: AppHandle,
    index: usize,
    message_id: String,
    pack: Option<String>,
) -> Result<Vec<ChatMessage>, String> {
    let pack = history_pack(pack);
    let _lock = ai::HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    let mut history = ai::load_history(&app, &pack)?;
    let before = history.clone();
    if index >= history.len() || history[index].id != message_id {
        return Err("消息已变化，请刷新后重试".into());
    }
    let mut start = index;
    while start > 0 && history[start].role != "user" {
        start -= 1;
    }
    if history[start].role != "user" {
        history.remove(index);
    } else {
        let end = if start + 1 < history.len() && history[start + 1].role == "assistant" {
            start + 2
        } else {
            start + 1
        };
        history.drain(start..end);
    }
    ai::save_history_public(&app, &pack, &history)?;
    ai::invalidate(Some(&pack));
    let _ = app.emit("history-edited", &pack);
    *UNDO.lock().map_err(|e| e.to_string())? = Some(UndoHistory {
        pack: pack.clone(),
        before,
        after: history.iter().map(|m| m.id.clone()).collect(),
    });
    ai::prune_images_public(&app);
    Ok(history)
}

pub(crate) fn invalidate_history(pack: Option<&str>) -> Result<(), String> {
    *UNDO.lock().map_err(|e| e.to_string())? = None;
    ai::invalidate(pack);
    Ok(())
}
#[tauri::command]
pub(crate) fn ai_clear_history(app: AppHandle, pack: Option<String>) -> Result<(), String> {
    let _lock = ai::HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    invalidate_history(pack.as_deref())?;
    let result = match &pack {
        Some(pack) => ai::clear_history(&app, &pack),
        None => ai::clear_all_histories(&app),
    };
    let _ = app.emit("history-invalidated", pack);
    result
}

#[tauri::command]
pub(crate) fn ai_cancel(window: WebviewWindow, state: State<'_, AppState>, request_id: String) {
    let runtime = state.runtime(window.label());
    if let Ok(mut requests) = runtime.ai_cancel.lock() {
        // 取消消息也可能比聊天命令先到达。
        if requests.len() < 64 || requests.contains_key(&request_id) {
            requests
                .entry(request_id)
                .or_default()
                .store(true, Ordering::Release);
        }
    };
}

#[tauri::command]
pub(crate) async fn ai_test(
    app: AppHandle,
    fla: State<'_, FreellmapiState>,
) -> Result<String, String> {
    let key = fla.key();
    drop(fla);
    ai::test(&app, key).await
}

#[tauri::command]
pub(crate) async fn ai_mutter(
    app: AppHandle,
    fla: State<'_, FreellmapiState>,
    system: String,
    context: String,
) -> Result<String, String> {
    let key = fla.key();
    drop(fla);
    ai::mutter(&app, system, context, key).await
}

#[tauri::command]
pub(crate) async fn ai_models(
    app: AppHandle,
    fla: State<'_, FreellmapiState>,
) -> Result<Vec<String>, String> {
    let key = fla.key();
    drop(fla);
    ai::list_models(&app, key).await
}

#[tauri::command]
pub(crate) fn ai_image(app: AppHandle, name: String) -> Result<String, String> {
    ai::read_image(&app, &name)
}

#[tauri::command]
pub(crate) async fn ai_chat(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    fla: State<'_, FreellmapiState>,
    on_event: Channel<AiEvent>,
    request_id: String,
    pack: String,
    message: String,
    system: String,
    memory_rounds: usize,
    images: Vec<String>,
    history_images: bool,
    max_history_images: usize,
    tools_enabled: bool,
    allowed_tools: Vec<String>,
    preview_revision: Option<String>,
    settings_revision: Option<i64>,
    model_revision: Option<u64>,
) -> Result<ChatResult, String> {
    let preferences = settings::load(&app).settings;
    if settings_revision.is_some_and(|v| v != preferences.updated_at)
        || model_revision.is_some_and(|v| v != ai::load_settings(&app).revision)
    {
        return Err("模型或授权设置已更改，请重新预览".into());
    }
    let c = preferences.chat;
    let allowed_tools: Vec<_> = allowed_tools
        .into_iter()
        .filter(|n| {
            c.tools
                && match n.as_str() {
                    "get_time" | "play_animation" => true,
                    "get_weather" => c.share_weather,
                    "get_system_stats" => c.share_system,
                    "get_market_quote" => c.share_market,
                    "list_todos" | "add_todo" | "complete_todo" => c.share_todos,
                    _ => false,
                }
        })
        .collect();
    let tools_enabled = tools_enabled && !allowed_tools.is_empty();
    let memory_rounds = if c.share_history {
        memory_rounds.min(preferences.behavior.memory_rounds as usize)
    } else {
        0
    };
    let history_images = history_images && c.history_images;
    let max_history_images = max_history_images.min(c.max_history_images as usize);
    let embedded_key = fla.key();
    drop(fla);
    let lock = state
        .chat_lock
        .lock()
        .map_err(|e| e.to_string())?
        .entry(pack.clone())
        .or_default()
        .clone();
    let _guard = lock.try_lock().map_err(|_| "该宠物正在回复，请稍后再发")?;
    let runtime = state.runtime(window.label());
    let cancel = runtime
        .ai_cancel
        .lock()
        .map_err(|e| e.to_string())?
        .entry(request_id.clone())
        .or_default()
        .clone();
    let result = ai::chat(
        &app,
        &pack,
        on_event,
        message,
        system,
        memory_rounds,
        images,
        history_images,
        max_history_images,
        tools_enabled,
        allowed_tools,
        embedded_key,
        cancel,
        preview_revision,
        model_revision,
    )
    .await;
    if let Ok(mut requests) = runtime.ai_cancel.lock() {
        requests.remove(&request_id);
    }
    result
}
