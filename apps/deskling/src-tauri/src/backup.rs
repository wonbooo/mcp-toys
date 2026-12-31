//! 分项备份仅接受已知数据类型。模型配置、凭据、可执行组件和运行日志不在清单中。
use crate::{ai, memory, settings, todos};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    hash::{Hash, Hasher},
    path::Path,
};
use tauri::{AppHandle, Emitter};

const LIMIT: usize = 64 * 1024 * 1024;
const PREVIOUS: &str = "previous-desktop.json";
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Archive {
    version: u32,
    files: BTreeMap<String, String>,
}

fn section(name: &str) -> Option<&'static str> {
    match name {
        "settings.json" => Some("settings"),
        "memory.json" => Some("memory"),
        "todos.json" => Some("todos"),
        "chat.json" => Some("chat"),
        _ if name.starts_with("chat-")
            && name.ends_with(".json")
            && name.len() > 10
            && name.len() <= 74
            && name[5..name.len() - 5]
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-')) =>
        {
            Some("chat")
        }
        _ if name.starts_with("images/")
            && name[7..]
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
            && !name.contains("..")
            && matches!(
                name.rsplit('.').next(),
                Some("png" | "jpg" | "jpeg" | "webp" | "gif")
            ) =>
        {
            Some("images")
        }
        _ => None,
    }
}
fn encode<T: Serialize>(item: &T) -> Result<String, String> {
    serde_json::to_string(item).map_err(|e| e.to_string())
}
fn decode<T: serde::de::DeserializeOwned>(raw: &str) -> Result<T, String> {
    serde_json::from_str(raw).map_err(|e| e.to_string())
}
fn validate(name: &str, raw: &str, images: bool) -> Result<(Vec<u8>, usize), String> {
    match section(name).ok_or("备份含未支持的文件")? {
        "settings" => {
            let row: settings::AppSettings = decode(raw)?;
            if row.version != settings::AppSettings::default().version {
                return Err("不兼容的偏好版本".into());
            }
            Ok((encode(&settings::normalize(row))?.into_bytes(), 1))
        }
        "todos" => {
            let rows = todos::parse_file(raw)?;
            Ok((
                encode(&serde_json::json!({"version":1,"todos":rows}))?.into_bytes(),
                rows.len(),
            ))
        }
        "memory" => {
            let rows: Vec<memory::MemoryEntry> = decode(raw)?;
            let mut ids = HashSet::new();
            if rows.len() > 500
                || rows.iter().any(|r| {
                    r.text.trim().is_empty() || r.id.is_empty() || !ids.insert(r.id.as_str())
                })
            {
                return Err("记忆记录无效或重复".into());
            }
            Ok((encode(&rows)?.into_bytes(), rows.len()))
        }
        "chat" => {
            let mut rows: Vec<ai::ChatMessage> = decode(raw)?;
            let mut ids = HashSet::new();
            if rows.len() > 200 {
                return Err("单个会话最多 200 条".into());
            }
            for r in &mut rows {
                if !matches!(r.role.as_str(), "assistant" | "user")
                    || !r.id.is_empty() && !ids.insert(r.id.clone())
                    || r.images.iter().any(|f| section(f) != Some("images"))
                {
                    return Err("会话记录无效".into());
                }
                if !images {
                    r.images.clear();
                }
            }
            Ok((encode(&rows)?.into_bytes(), rows.len()))
        }
        "images" => {
            let bytes = STANDARD.decode(raw).map_err(|e| e.to_string())?;
            if bytes.len() > 8 * 1024 * 1024
                || !(bytes.starts_with(b"\x89PNG")
                    || bytes.starts_with(b"GIF8")
                    || bytes.starts_with(b"\xff\xd8")
                    || bytes.get(8..12) == Some(b"WEBP"))
            {
                return Err("图片格式或大小无效".into());
            }
            Ok((bytes, 1))
        }
        _ => Err("未知备份项".into()),
    }
}
fn read(root: &Path, name: &str) -> Result<Option<String>, String> {
    let target = root.join(name);
    if !target.try_exists().map_err(|e| e.to_string())? {
        return Ok(None);
    }
    if !target
        .canonicalize()
        .map_err(|e| e.to_string())?
        .starts_with(root.canonicalize().map_err(|e| e.to_string())?)
    {
        return Err("数据路径无效".into());
    }
    let bytes = fs::read(target).map_err(|e| e.to_string())?;
    if section(name) == Some("images") {
        return Ok(Some(STANDARD.encode(bytes)));
    }
    Ok(Some(String::from_utf8(bytes).map_err(|e| e.to_string())?))
}
fn locked<T>(action: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let _a = ai::HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    let _b = todos::TODO_LOCK.lock().map_err(|e| e.to_string())?;
    let _c = memory::MEMORY_LOCK.lock().map_err(|e| e.to_string())?;
    let _d = settings::SETTINGS_LOCK.lock().map_err(|e| e.to_string())?;
    action()
}
#[tauri::command]
pub fn backup_export(app: AppHandle, parts: Vec<String>) -> Result<Archive, String> {
    locked(|| {
        let root = ai::data_dir(&app)?;
        let mut files = BTreeMap::new();
        let images = parts.iter().any(|s| s == "images");
        let mut total = 0;
        for entry in fs::read_dir(&root).map_err(|e| e.to_string())? {
            let name = entry
                .map_err(|e| e.to_string())?
                .file_name()
                .to_string_lossy()
                .to_string();
            let Some(kind) = section(&name) else { continue };
            if !parts.iter().any(|s| s == kind) {
                continue;
            }
            let raw = read(&root, &name)?.ok_or("文件已更改")?;
            let (data, _) = validate(&name, &raw, images)?;
            let raw = String::from_utf8(data).map_err(|e| e.to_string())?;
            total += raw.len();
            if kind == "chat" && images {
                for row in decode::<Vec<ai::ChatMessage>>(&raw)? {
                    for image in row.images {
                        if !files.contains_key(&image) {
                            let data =
                                read(&root, &image)?.ok_or("有聊天图片缺失，请取消图片后重试")?;
                            total += data.len();
                            if total > LIMIT {
                                return Err("备份超过 64 MiB，请分项导出".into());
                            }
                            files.insert(image, data);
                        }
                    }
                }
            }
            files.insert(name, raw);
        }
        if files.is_empty() || total > LIMIT {
            return Err("没有可导出的数据或超过 64 MiB".into());
        }
        Ok(Archive { version: 1, files })
    })
}

fn verify_references(files: &BTreeMap<String, String>) -> Result<(), String> {
    for (name, raw) in files {
        if section(name) != Some("chat") {
            continue;
        }
        for row in decode::<Vec<ai::ChatMessage>>(raw)? {
            if row
                .images
                .iter()
                .any(|key| section(key) != Some("images") || !files.contains_key(key))
            {
                return Err("会话引用的图片不在导入包内，请取消图片后重试".into());
            }
        }
    }
    Ok(())
}
fn clean_snapshot(archive: &mut Archive, parts: &[String]) -> Result<(), String> {
    let selected = |key: &str| parts.iter().any(|p| p == key);
    archive.files.retain(|name, _| !match section(name) {
        Some("chat") => selected("snapshotChat"),
        Some("images") => selected("snapshotImages"),
        Some("memory") => selected("snapshotMemory"),
        _ => false,
    });
    if selected("snapshotImages") {
        for (name, raw) in &mut archive.files {
            if section(name) == Some("chat") {
                *raw =
                    String::from_utf8(validate(name, raw, false)?.0).map_err(|e| e.to_string())?
            }
        }
    }
    Ok(())
}
#[tauri::command]
pub fn privacy_clear(app: AppHandle, parts: Vec<String>) -> Result<(), String> {
    locked(|| {
        let selected = |key: &str| parts.iter().any(|p| p == key);
        let root = ai::data_dir(&app)?;
        let path = root.join(PREVIOUS);
        if parts.iter().any(|s| s.starts_with("snapshot")) {
            if let Some(raw) = read(&root, PREVIOUS)? {
                let mut archive: Archive = decode(&raw)?;
                clean_snapshot(&mut archive, &parts)?;
                if archive.files.is_empty() {
                    fs::remove_file(path).map_err(|e| e.to_string())?
                } else {
                    ai::atomic_write(&path, encode(&archive)?.as_bytes())?
                }
            }
        }
        if selected("chat") || selected("images") || selected("memory") {
            crate::invalidate_history(None)?;
            let result = (|| -> Result<(), String> {
                if selected("memory") {
                    ai::atomic_write(&root.join("memory.json"), b"[]")?;
                }
                for entry in fs::read_dir(&root).map_err(|e| e.to_string())? {
                    let item = entry.map_err(|e| e.to_string())?;
                    let name = item.file_name().to_string_lossy().to_string();
                    if section(&name) != Some("chat") {
                        continue;
                    }
                    if selected("chat") {
                        fs::remove_file(item.path()).map_err(|e| e.to_string())?
                    } else if selected("images") {
                        let raw = read(&root, &name)?.ok_or("历史已更改")?;
                        ai::atomic_write(&item.path(), &validate(&name, &raw, false)?.0)?
                    }
                }
                if selected("images") {
                    let dir = root.join("images");
                    if dir.is_symlink() {
                        return Err("图片目录异常".into());
                    }
                    if dir.try_exists().map_err(|e| e.to_string())? {
                        for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
                            let item = entry.map_err(|e| e.to_string())?;
                            if section(&format!("images/{}", item.file_name().to_string_lossy()))
                                == Some("images")
                            {
                                fs::remove_file(item.path()).map_err(|e| e.to_string())?
                            }
                        }
                    }
                }
                Ok(())
            })();
            let _ = app.emit("history-invalidated", ());
            result?;
        }
        let _ = app.emit("privacy-cleared", &parts);
        Ok(())
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_attachment_and_selective_cleanup() {
        let raw = r#"[{"ts":1,"role":"user","content":"hello","images":["images/1.png"]}]"#;
        let mut archive = Archive {
            version: 1,
            files: BTreeMap::from([
                ("settings.json".into(), "{}".into()),
                ("chat.json".into(), raw.into()),
                ("todos.json".into(), "[]".into()),
            ]),
        };
        assert!(verify_references(&archive.files).is_err());
        archive.files.insert("images/1.png".into(), "png".into());
        verify_references(&archive.files).unwrap();
        clean_snapshot(&mut archive, &["snapshotImages".into()]).unwrap();
        assert!(!archive.files["chat.json"].contains("1.png"));
        clean_snapshot(&mut archive, &["snapshotChat".into()]).unwrap();
        assert_eq!(archive.files.len(), 2);
        assert!(archive.files.contains_key("todos.json"));
    }
    #[test]
    fn only_known_data_can_be_restored() {
        for f in [
            "ai-settings.json",
            "images/../foo.png",
            "auth.json",
            "chat-a/b.json",
            "../settings.json",
        ] {
            assert_eq!(section(f), None);
        }
        assert_eq!(section("chat-lulu.json"), Some("chat"));
        assert!(validate("todos.json", "not JSON", false).is_err());
        assert!(validate("images/p.png", "abcd", true).is_err());
    }
    #[test]
    fn chat_export_removes_images_unless_opted_in() {
        let raw = r#"[{"ts":1,"role":"user","content":"hello","images":["images/1.png"]}]"#;
        let (data, n) = validate("chat-lulu.json", raw, false).unwrap();
        assert_eq!(n, 1);
        assert!(!String::from_utf8(data).unwrap().contains("1.png"));
    }
}
#[tauri::command]
pub fn backup_previous(app: AppHandle) -> Result<Archive, String> {
    decode(
        &fs::read_to_string(ai::data_dir(&app)?.join(PREVIOUS))
            .map_err(|_| "没有可用的上次备份")?,
    )
}
#[tauri::command]
pub fn backup_restore(
    app: AppHandle,
    archive: Archive,
    parts: Vec<String>,
    expected: Option<String>,
) -> Result<serde_json::Value, String> {
    locked(|| {
        if archive.version != 1
            || archive.files.is_empty()
            || archive.files.values().map(|v| v.len()).sum::<usize>() > LIMIT
        {
            return Err("备份无效或版本不兼容".into());
        }
        let root = ai::data_dir(&app)?;
        let mut before = BTreeMap::new();
        let mut writes = BTreeMap::new();
        let mut count = BTreeMap::new();
        let images = parts.iter().any(|s| s == "images") && parts.iter().any(|s| s == "chat");
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        parts.hash(&mut hasher);
        archive.files.hash(&mut hasher);
        if images {
            verify_references(&archive.files)?
        }
        for (name, value) in archive.files {
            let kind = section(&name).ok_or("存在未知文件")?;
            if !parts.iter().any(|s| s == kind) || kind == "images" && !images {
                continue;
            }
            let (data, n) = validate(&name, &value, images)?;
            let prev = read(&root, &name)?;
            prev.hash(&mut hasher);
            if let Some(raw) = prev {
                before.insert(name.clone(), raw);
            }
            *count.entry(kind).or_insert(0usize) += n;
            writes.insert(name, data);
        }
        let overwritten = before.len();
        if parts.iter().any(|p| p == "chat") {
            let mut previous_images = HashSet::new();
            for (name, raw) in &before {
                if section(name) == Some("chat") {
                    for row in decode::<Vec<ai::ChatMessage>>(raw)? {
                        previous_images.extend(row.images)
                    }
                }
            }
            for image in previous_images {
                if section(&image) != Some("images") {
                    return Err("原聊天含无效图片路径".into());
                }
                if let Some(raw) = read(&root, &image)? {
                    before.insert(image, raw);
                }
            }
            if before.values().map(|s| s.len()).sum::<usize>() > LIMIT {
                return Err("恢复前快照超过 64 MiB".into());
            }
            before.hash(&mut hasher);
        }
        if writes.is_empty() {
            return Err("未选中可导入的项目".into());
        }
        let revision = hasher.finish().to_string();
        if let Some(old) = expected {
            if old != revision {
                return Err("预览后数据发生变化，请重新预览".into());
            }
            if let Some(data) = writes.get_mut("settings.json") {
                let mut row: settings::AppSettings =
                    serde_json::from_slice(data).map_err(|e| e.to_string())?;
                let previous = settings::load(&app).settings.updated_at;
                row.updated_at = settings::now_ms().max(previous.saturating_add(1));
                *data = encode(&row)?.into_bytes();
            }
            if images {
                let dest = root.join("images");
                if dest.is_symlink() {
                    return Err("图片目录异常".into());
                }
                fs::create_dir_all(dest).map_err(|e| e.to_string())?
            }
            ai::atomic_write(
                &root.join(PREVIOUS),
                encode(&Archive {
                    version: 1,
                    files: before.clone(),
                })?
                .as_bytes(),
            )?;
            let mut applied: Vec<String> = vec![];
            for (name, data) in &writes {
                if let Err(e) = ai::atomic_write(&root.join(name), data) {
                    for previous in applied.iter().rev() {
                        if let Some(raw) = before.get(previous) {
                            let bytes = if section(previous) == Some("images") {
                                STANDARD.decode(raw).map_err(|e| e.to_string())?
                            } else {
                                raw.as_bytes().to_vec()
                            };
                            ai::atomic_write(&root.join(previous), &bytes)?;
                        } else {
                            fs::remove_file(root.join(previous)).map_err(|e| e.to_string())?
                        }
                    }
                    return Err(format!("导入失败，已回滚 {e}"));
                }
                applied.push(name.clone());
            }
            if count.contains_key("chat") || count.contains_key("memory") {
                crate::invalidate_history(None)?;
                let _ = app.emit("history-invalidated", ());
            }
            if count.contains_key("todos") {
                let _ = app.emit("todos-changed", todos::load(&app)?);
            }
            if count.contains_key("settings") {
                let _ = app.emit("settings-changed", settings::load(&app).settings);
            }
        }
        Ok(
            serde_json::json!({"revision":revision,"counts":count,"overwritten":overwritten,"files":writes.len()}),
        )
    })
}
