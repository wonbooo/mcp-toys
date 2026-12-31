use super::*;
static MODEL_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
fn key_entry(settings: &AiSettings) -> Result<keyring::Entry, String> {
    keyring::Entry::new(
        KEYRING_SERVICE,
        settings.credential.as_deref().unwrap_or(KEYRING_USER),
    )
    .map_err(|e| e.to_string())
}
pub fn clear_key(app: &AppHandle) -> Result<(), String> {
    let _lock = MODEL_LOCK.lock().map_err(|e| e.to_string())?;
    let mut current = load_settings(app);
    if is_freellmapi_base(&current.base_url) {
        return Err("内置路由自行管理密钥".into());
    }
    match key_entry(&current)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {
            current.revision = current.revision.saturating_add(1);
            save_settings(app, &current)
        }
        Err(e) => Err(e.to_string()),
    }
}
pub fn has_api_key(settings: &AiSettings) -> bool {
    key_entry(settings)
        .and_then(|e| e.get_password().map_err(|e| e.to_string()))
        .is_ok()
}
fn is_local(url: &str) -> bool {
    reqwest::Url::parse(url)
        .is_ok_and(|u| matches!(u.host_str(), Some("127.0.0.1" | "localhost" | "[::1]")))
}
pub fn is_freellmapi_base(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|u| {
        is_local(url)
            && u.port() == Some(3001)
            && u.path().trim_end_matches('/') == "/v1"
            && u.scheme() == "http"
    })
}
pub(super) fn resolve_key(settings: &AiSettings, embedded_key: Option<String>) -> Option<String> {
    if is_freellmapi_base(&settings.base_url) {
        embedded_key
    } else {
        key_entry(settings).ok()?.get_password().ok()
    }
}
pub(super) fn checked_url(url: &str) -> Result<(), String> {
    let u = reqwest::Url::parse(url).map_err(|_| "服务地址无效")?;
    if !matches!(u.scheme(), "http" | "https")
        || u.host_str().is_none()
        || u.password().is_some()
        || !u.username().is_empty()
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return Err("请填写不含密钥、用户名或查询参数的 HTTP 服务地址".into());
    }
    Ok(())
}

pub async fn probe(
    app: &AppHandle,
    mut draft: AiSettings,
    key: Option<String>,
    embedded: Option<String>,
    apply: bool,
    test_message: bool,
) -> Result<serde_json::Value, String> {
    checked_url(&draft.base_url)?;
    if draft.model.trim().is_empty() {
        return Err("请先填写模型名".into());
    }
    let current = load_settings(app);
    if draft.revision != current.revision {
        return Err("服务配置已改变，请重新读取".into());
    }
    let same = current.base_url.trim_end_matches('/') == draft.base_url.trim_end_matches('/');
    let builtin = is_freellmapi_base(&draft.base_url);
    let supplied = key.filter(|s| !s.trim().is_empty() && !builtin);
    draft.credential = if same {
        current.credential.clone()
    } else {
        Some(format!("ai-{}", rand::random::<u64>()))
    };
    let secret = if builtin {
        embedded
    } else {
        supplied.clone().or_else(|| {
            if same {
                resolve_key(&current, None)
            } else {
                None
            }
        })
    };
    authorize(&draft, &secret)?;
    let models = if test_message {
        let url = format!("{}/chat/completions", draft.base_url.trim_end_matches('/'));
        let mut request = reqwest::Client::builder()
            .timeout(Duration::from_secs(25))
            .build()
            .map_err(|e| e.to_string())?
            .post(url);
        if let Some(k) = &secret {
            request = request.bearer_auth(k);
        }
        let res=request.json(&serde_json::json!({"model":draft.model,"messages":[{"role":"user","content":"ping"}],"max_tokens":8,"stream":false})).send().await.map_err(|e|e.to_string())?;
        if !res.status().is_success() {
            return Err(format!("试发失败 {}", res.status()));
        }
        let data: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
        if data["choices"][0]["message"].get("content").is_none() {
            return Err("没有收到消息".into());
        }
        vec![draft.model.clone()]
    } else {
        query_models(&draft, secret).await?
    };
    let available = models.contains(&draft.model);
    if apply {
        if models.is_empty() {
            return Err("服务返回空模型列表，请改用试发验证".into());
        }
        if !available {
            return Err("服务未列出选中模型，请改选或试发验证".into());
        }
        let _lock = MODEL_LOCK.lock().map_err(|e| e.to_string())?;
        if load_settings(app) != current {
            return Err("配置已被修改，请刷新".into());
        }
        draft.revision = current.revision.saturating_add(1);
        if let Some(key) = supplied {
            draft.credential = Some(format!("ai-{}", rand::random::<u64>()));
            let entry = key_entry(&draft)?;
            entry.set_password(key.trim()).map_err(|e| e.to_string())?;
            if let Err(e) = apply_settings(app, &current, &draft) {
                let _ = entry.delete_credential();
                return Err(e);
            }
        } else {
            apply_settings(app, &current, &draft)?;
        }
    }
    Ok(
        serde_json::json!({"models":models,"available":available,"revision":draft.revision,"applied":apply}),
    )
}

fn missing_key_message(settings: &AiSettings) -> String {
    if is_freellmapi_base(&settings.base_url) {
        "内置 FreeLLMAPI 还没就绪，请稍等几秒再试。".to_string()
    } else {
        "还没有设置 API Key。点聊天面板右上角的齿轮填一个。".to_string()
    }
}

/// 测试连接：拉模型列表并报数量。
pub async fn test(app: &AppHandle, embedded_key: Option<String>) -> Result<String, String> {
    let models = list_models(app, embedded_key).await?;
    Ok(format!("连接成功，{} 个模型可用", models.len()))
}

/// GET {base}/models，返回模型 id 列表。
pub async fn list_models(
    app: &AppHandle,
    embedded_key: Option<String>,
) -> Result<Vec<String>, String> {
    let settings = load_settings(app);
    let key = resolve_key(&settings, embedded_key);
    query_models(&settings, key).await
}
async fn query_models(settings: &AiSettings, key: Option<String>) -> Result<Vec<String>, String> {
    authorize(settings, &key)?;
    let url = format!("{}/models", settings.base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP 客户端创建失败：{e}"))?;
    let mut request = client.get(&url);
    if let Some(key) = key.as_ref() {
        request = request.bearer_auth(key);
    }
    let response = request.send().await.map_err(|e| format!("连接失败：{e}"))?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        let snippet: String = text.chars().take(200).collect();
        return Err(format!("{status}：{snippet}"));
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("解析模型列表失败：{e}"))?;
    let models = value["data"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item["id"].as_str().map(|id| id.to_string()))
                .collect()
        })
        .unwrap_or_default();
    Ok(models)
}

/// AI 碎碎念：一次短请求，不进聊天历史、不流式；失败由前端回落到配置台词。
pub async fn mutter(
    app: &AppHandle,
    system: String,
    context: String,
    embedded_key: Option<String>,
) -> Result<String, String> {
    let settings = load_settings(app);
    let key = resolve_key(&settings, embedded_key);
    authorize(&settings, &key)?;
    let body = serde_json::json!({
        "model": &settings.model,
        "messages": [
            { "role": "system", "content": &system },
            { "role": "user", "content": format!(
                "{context}\n请只说一句碎片化的碎碎念，像宠物自言自语，不超过 30 个汉字；不要解释、不要引号、不要动作/表情标记。"
            ) }
        ],
        "stream": false,
        "temperature": 0.95,
        "max_tokens": 80,
    });
    let url = format!(
        "{}/chat/completions",
        settings.base_url.trim_end_matches('/')
    );
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("HTTP 客户端创建失败：{e}"))?;
    let mut request = client.post(&url).json(&body);
    if let Some(key) = key.as_ref() {
        request = request.bearer_auth(key);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("碎碎念请求失败：{e}"))?;
    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!(
            "AI 返回 {status}：{}",
            text.chars().take(200).collect::<String>()
        ));
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("解析碎碎念失败：{e}"))?;
    let text = value["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("")
        .trim()
        .to_string();
    if text.is_empty() {
        return Err("AI 没有返回碎碎念".into());
    }
    let clean = sanitize_mutter(&text).ok_or_else(|| "AI 碎碎念格式不合适".to_string())?;
    Ok(clean)
}

/// 小模型偶尔会把提示词复述出来；只接受带中文、没有明显英文指令痕迹的短句。
fn sanitize_mutter(text: &str) -> Option<String> {
    let trimmed = text
        .trim()
        .trim_matches(['"', '\'', '“', '”', '‘', '’', '「', '」', '『', '』'])
        .trim();
    if trimmed.is_empty() {
        return None;
    }
    let total = trimmed.chars().count();
    if total > 60 {
        return None;
    }
    let cjk = trimmed
        .chars()
        .filter(|c| {
            let code = *c as u32;
            (0x3400..=0x4DBF).contains(&code) || (0x4E00..=0x9FFF).contains(&code)
        })
        .count();
    if cjk == 0 {
        return None;
    }
    let ascii_letters = trimmed.chars().filter(|c| c.is_ascii_alphabetic()).count();
    if ascii_letters > cjk.saturating_mul(2) + 6 {
        return None;
    }
    let lower = trimmed.to_lowercase();
    for marker in [
        "sentence",
        "mutter",
        "character",
        "instruction",
        "output",
        "respond",
        "chinese",
        "no quotes",
        "explanation",
        "assistant",
    ] {
        if lower.contains(marker) {
            return None;
        }
    }
    Some(trimmed.chars().take(60).collect())
}

pub(super) fn authorize(settings: &AiSettings, key: &Option<String>) -> Result<(), String> {
    checked_url(&settings.base_url)?;
    if (is_freellmapi_base(&settings.base_url) || !is_local(&settings.base_url))
        && key.as_ref().is_none_or(|v| v.trim().is_empty())
    {
        return Err(missing_key_message(settings));
    }
    Ok(())
}
fn previous_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("previous-model.json"))
}
fn previous(app: &AppHandle) -> Option<AiSettings> {
    serde_json::from_slice(&std::fs::read(previous_path(app).ok()?).ok()?).ok()
}
fn apply_settings(app: &AppHandle, current: &AiSettings, draft: &AiSettings) -> Result<(), String> {
    let old = previous(app);
    let path = previous_path(app)?;
    atomic_write(
        &path,
        &serde_json::to_vec(current).map_err(|e| e.to_string())?,
    )?;
    if let Err(err) = save_settings(app, draft) {
        if let Some(item) = old {
            atomic_write(
                &path,
                &serde_json::to_vec(&item).map_err(|e| e.to_string())?,
            )?
        } else {
            let _ = std::fs::remove_file(path);
        }
        return Err(err);
    }
    if let Some(old) = old {
        if old.credential != current.credential
            && old.credential != draft.credential
            && !is_freellmapi_base(&old.base_url)
        {
            if let Ok(entry) = key_entry(&old) {
                let _ = entry.delete_credential();
            }
        }
    }
    Ok(())
}
pub fn rollback(
    app: &AppHandle,
    embedded: Option<String>,
    revision: u64,
) -> Result<AiSettings, String> {
    let _guard = MODEL_LOCK.lock().map_err(|e| e.to_string())?;
    let current = load_settings(app);
    if revision != current.revision {
        return Err("模型已变更，请刷新".into());
    }
    let mut prev = previous(app).ok_or("没有可用的上一配置")?;
    authorize(&prev, &resolve_key(&prev, embedded))?;
    prev.revision = current.revision.saturating_add(1);
    apply_settings(app, &current, &prev)?;
    Ok(prev)
}
#[test]
fn require_key_before_anonymous_model_list() {
    let mut row = AiSettings::default();
    assert!(authorize(&row, &None).is_err());
    row.base_url = "https://example.invalid/v1".into();
    assert!(authorize(&row, &None).is_err());
    assert!(authorize(&row, &Some("test".into())).is_ok());
    row.base_url = "http://127.0.0.1:11434/v1".into();
    assert!(authorize(&row, &None).is_ok());
}
