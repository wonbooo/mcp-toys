use super::*;
pub(crate) fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位应用数据目录：{e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败：{e}"))?;
    Ok(dir)
}

pub(super) fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("ai-settings.json"))
}

fn safe_history_pack(pack: &str) -> String {
    let pack = pack.trim();
    if !pack.is_empty()
        && pack.len() <= 64
        && pack
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
    {
        pack.to_string()
    } else {
        "lulu".to_string()
    }
}

fn history_path(app: &AppHandle, pack: &str) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join(format!("chat-{}.json", safe_history_pack(pack))))
}

fn legacy_history_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("chat.json"))
}

/// 所有聊天历史文件（含旧的 chat.json），用于跨宠物保留图片。
fn history_files(app: &AppHandle) -> Vec<PathBuf> {
    let Ok(dir) = data_dir(app) else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.starts_with("chat") && name.ends_with(".json")
        })
        .map(|entry| entry.path())
        .collect()
}

fn read_history_file(path: &Path) -> Option<Vec<ChatMessage>> {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
}

fn images_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("images");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建图片目录失败：{e}"))?;
    Ok(dir)
}

pub(super) fn save_image(
    app: &AppHandle,
    data_url: &str,
    ts: i64,
    index: usize,
) -> Result<String, String> {
    let (meta, encoded) = data_url
        .split_once(";base64,")
        .ok_or("图片不是 base64 data URL")?;
    let subtype = meta
        .strip_prefix("data:image/")
        .ok_or("图片不是 data:image/*")?;
    let ext = match subtype.to_ascii_lowercase().as_str() {
        "jpeg" | "jpg" => "jpg",
        "png" => "png",
        "webp" => "webp",
        "gif" => "gif",
        _ => "png",
    };
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|e| format!("图片解码失败：{e}"))?;
    let name = format!("{ts}-{index}-{}.{ext}", rand::random::<u64>());
    std::fs::write(images_dir(app)?.join(&name), bytes)
        .map_err(|e| format!("保存图片失败：{e}"))?;
    Ok(format!("images/{name}"))
}

/// 读历史图片，返回 data URL 给前端缩略图。只允许文件名字符，拒绝路径逃逸。
pub fn read_image(app: &AppHandle, name: &str) -> Result<String, String> {
    let file = name.strip_prefix("images/").unwrap_or(name);
    if file.is_empty() || file.contains('/') || file.contains('\\') || file.contains("..") {
        return Err("非法图片名".into());
    }
    let path = data_dir(app)?.join("images").join(file);
    let bytes = std::fs::read(&path).map_err(|e| format!("读取图片失败：{e}"))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "image/png",
    };
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

pub fn load_settings(app: &AppHandle) -> AiSettings {
    let Ok(path) = settings_path(app) else {
        return AiSettings::default();
    };
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_settings(app: &AppHandle, settings: &AiSettings) -> Result<(), String> {
    let path = settings_path(app)?;
    let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    atomic_write(&path, text.as_bytes())
}

pub static HISTORY_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
pub fn load_history(app: &AppHandle, pack: &str) -> Result<Vec<ChatMessage>, String> {
    let safe = safe_history_pack(pack);
    let mut path = history_path(app, &safe)?;
    if !path.try_exists().map_err(|e| e.to_string())? && safe == "lulu" {
        path = legacy_history_path(app)?;
    }
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(vec![]);
    }
    let mut history = read_history_file(&path).ok_or("聊天记录不可读，已停止覆盖")?;
    for (i, row) in history.iter_mut().enumerate() {
        if row.id.is_empty() {
            row.id = format!("old-{}-{i}", row.ts)
        }
    }
    Ok(history)
}

pub fn atomic_write(path: &Path, data: &[u8]) -> Result<(), String> {
    let temp = path.with_extension(format!("{}.tmp", rand::random::<u64>()));
    if let Err(e) = std::fs::write(&temp, data).and_then(|_| std::fs::rename(&temp, path)) {
        let _ = std::fs::remove_file(&temp);
        return Err(e.to_string());
    }
    Ok(())
}

pub(super) fn save_history(
    app: &AppHandle,
    pack: &str,
    history: &[ChatMessage],
) -> Result<(), String> {
    let safe = safe_history_pack(pack);
    let path = history_path(app, &safe)?;
    let text = serde_json::to_string_pretty(history).map_err(|e| e.to_string())?;
    atomic_write(&path, text.as_bytes()).map_err(|e| format!("保存聊天记录失败 {e}"))?;
    if safe == "lulu" {
        if let Ok(legacy) = legacy_history_path(app) {
            let _ = std::fs::remove_file(legacy);
        }
    }
    Ok(())
}

/// 历史窗口删除/清轮后落盘；图片清理与保存一起做，避免留下孤儿文件。
pub fn save_history_public(
    app: &AppHandle,
    pack: &str,
    history: &[ChatMessage],
) -> Result<(), String> {
    save_history(app, pack, history)
}

pub fn prune_images_public(app: &AppHandle) {
    prune_all_images(app);
}

pub fn clear_history(app: &AppHandle, pack: &str) -> Result<(), String> {
    let safe = safe_history_pack(pack);
    save_history(app, &safe, &[])?;
    if safe == "lulu" {
        if let Ok(legacy) = legacy_history_path(app) {
            let _ = std::fs::remove_file(legacy);
        }
    }
    prune_all_images(app);
    Ok(())
}

/// 设置页的「清空全部聊天记录」：删除所有宠物历史和图片。
pub fn clear_all_histories(app: &AppHandle) -> Result<(), String> {
    for path in history_files(app) {
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    prune_all_images(app);
    Ok(())
}

/// 删除没有被任何宠物历史引用的图片文件。
fn prune_all_images(app: &AppHandle) {
    let mut keep: HashSet<String> = crate::retained_images().into_iter().collect();
    for path in history_files(app) {
        if let Some(history) = read_history_file(&path) {
            for message in history {
                keep.extend(message.images.iter().cloned());
            }
        } else {
            return;
        }
    }
    let Ok(dir) = images_dir(app) else {
        return;
    };
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };
    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(name) = file_name.to_str() else {
            continue;
        };
        let relative = format!("images/{name}");
        if !keep.contains(&relative) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

use std::sync::{LazyLock, Mutex, Weak};
#[derive(Default)]
struct Generations {
    epoch: u64,
    cleared: u64,
    packs: BTreeMap<String, u64>,
    requests: BTreeMap<String, (u64, Weak<AtomicBool>)>,
}
static ACTIVE: LazyLock<Mutex<Generations>> = LazyLock::new(Default::default);
pub(crate) fn invalidate(pack: Option<&str>) {
    let mut state = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
    state.epoch += 1;
    let epoch = state.epoch;
    if let Some(name) = pack {
        state.packs.insert(safe_history_pack(name), epoch);
    } else {
        state.cleared = epoch;
        state.packs.clear();
    }
    for (name, (_, flag)) in &state.requests {
        if pack.is_none_or(|p| safe_history_pack(p) == *name) {
            if let Some(flag) = flag.upgrade() {
                flag.store(true, Ordering::Release);
            }
        }
    }
    state
        .requests
        .retain(|name, _| pack.is_some_and(|p| safe_history_pack(p) != *name));
}
pub(super) fn register(pack: &str, flag: &Arc<AtomicBool>) -> u64 {
    let mut state = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
    state.epoch += 1;
    let epoch = state.epoch;
    state
        .requests
        .retain(|_, (_, item)| item.strong_count() > 0);
    state
        .requests
        .insert(safe_history_pack(pack), (epoch, Arc::downgrade(flag)));
    epoch
}
pub(super) fn ensure_current(pack: &str, epoch: u64) -> Result<(), String> {
    let state = ACTIVE.lock().map_err(|e| e.to_string())?;
    if state.requests.get(&safe_history_pack(pack)).map(|p| p.0) != Some(epoch) {
        return Err("会话已清理或恢复，已丢弃原回复".into());
    }
    Ok(())
}
pub(crate) fn revision(pack: &str, rows: &[ChatMessage]) -> String {
    use std::hash::{Hash, Hasher};
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    serde_json::to_vec(rows).unwrap_or_default().hash(&mut hash);
    pack.hash(&mut hash);
    let state = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
    state.cleared.hash(&mut hash);
    state.packs.get(&safe_history_pack(pack)).hash(&mut hash);
    hash.finish().to_string()
}
pub(crate) fn history_selection(
    history: &[ChatMessage],
    memory_rounds: usize,
    history_images: bool,
    max_history_images: usize,
) -> (usize, BTreeMap<usize, usize>) {
    let keep = memory_rounds.min(100) * 2;
    let start = history.len().saturating_sub(keep);

    // 后续轮次带历史图片：只取最近几条带图的用户消息，且受张数预算限制。
    let mut image_slots = if history_images {
        max_history_images.min(8) as usize
    } else {
        0
    };
    let mut with_images = BTreeMap::new();
    if image_slots > 0 {
        for index in (start..history.len()).rev() {
            if history[index].role == "user" && !history[index].images.is_empty() {
                with_images.insert(index, image_slots);
                image_slots = image_slots.saturating_sub(history[index].images.len().max(1));
                if image_slots == 0 {
                    break;
                }
            }
        }
    }

    (start, with_images)
}
#[test]
fn stale_reply_cannot_commit_after_clear() {
    let flag = Arc::new(AtomicBool::new(false));
    let epoch = register("clear-test", &flag);
    let other_flag = Arc::new(AtomicBool::new(false));
    let other = register("other", &other_flag);
    invalidate(Some("clear-test"));
    assert!(ensure_current("clear-test", epoch).is_err());
    assert!(flag.load(Ordering::Acquire));
    assert!(ensure_current("other", other).is_ok());
}
