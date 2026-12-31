//! 待办：一份用户级清单，落在应用数据目录的 todos.json。
//!
//! 对齐 dsh-pet 的字段与排序：正文 + 可选到期时间、创建/更新时间、完成时间、上次提醒时间。
//! 前端负责交互与提醒节奏，Rust 只做校验、排序与原子写；读旧格式（裸数组 / snake_case）时自动迁移。

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};

const TODO_FILE_VERSION: u32 = 1;
const TODO_TEXT_MAX: usize = 200;
const TODO_LIST_MAX: usize = 200;

pub(crate) static TODO_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderReceipt {
    version: u32,
    kind: String,
    scheduled_at: i64,
    delivered_at: i64,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Todo {
    #[serde(default)]
    pub meta: TodoMeta,
    #[serde(default)]
    pub failed_reminder_at: Option<i64>,
    #[serde(default)]
    pub schedule_version: u32,
    #[serde(default)]
    pub reminders: Vec<ReminderReceipt>,
    pub id: String,
    pub text: String,
    #[serde(default, alias = "due_at")]
    pub due_at: Option<i64>,
    #[serde(default)]
    pub done: bool,
    #[serde(default, alias = "created_at")]
    pub created_at: i64,
    #[serde(default, alias = "updated_at")]
    pub updated_at: i64,
    #[serde(default, alias = "completed_at", alias = "done_at")]
    pub completed_at: Option<i64>,
    #[serde(default, alias = "last_reminded_at")]
    pub last_reminded_at: Option<i64>,
    /// 手动排序位置；全部为 None 时按到期时间自动排序。拖动后由前端写入。
    #[serde(default)]
    pub order: Option<i64>,
    #[serde(default)]
    pub ahead_minutes: Option<i64>,
    #[serde(default)]
    pub repeat_minutes: Option<i64>,
    #[serde(default)]
    pub snooze_until: Option<i64>,
    #[serde(default)]
    pub recurrence: Option<String>,
}

#[derive(Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct TodoMeta {
    pub category: String,
    pub priority: u8,
    pub subtasks: Vec<Subtask>,
    pub source: Option<Source>,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Subtask {
    pub text: String,
    pub done: bool,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Source {
    pub kind: String,
    pub id: String,
    #[serde(default)]
    pub status: String,
}
impl TodoMeta {
    fn valid(&self) -> bool {
        self.priority <= 3
            && self.category.chars().count() <= 32
            && self.subtasks.len() <= 32
            && self
                .subtasks
                .iter()
                .all(|v| !v.text.trim().is_empty() && v.text.chars().count() <= 200)
            && self.source.as_ref().is_none_or(|v| {
                matches!(v.kind.as_str(), "feishu" | "zentao" | "mail" | "manual")
                    && !v.id.trim().is_empty()
                    && v.id.chars().count() <= 256
                    && v.status.chars().count() <= 80
            })
    }
}
#[derive(Serialize, Deserialize)]
struct TodoFile {
    version: u32,
    todos: Vec<Todo>,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::ai::data_dir(app)?.join("todos.json"))
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// 读一条：不合法返回 None；缺时间戳时补当前时间；已完成必须有完成时间。
fn normalize(mut todo: Todo, fallback_id: String) -> Option<Todo> {
    let text: String = todo.text.trim().chars().take(TODO_TEXT_MAX).collect();
    if text.is_empty() {
        return None;
    }
    todo.text = text;
    if !valid_id(&todo.id) {
        todo.id = fallback_id;
    }
    let now = now_ms();
    if todo.created_at <= 0 || todo.created_at > now {
        todo.created_at = now;
    }
    if todo.updated_at <= 0 || todo.updated_at < todo.created_at {
        todo.updated_at = todo.created_at;
    }
    if todo.done {
        todo.completed_at = Some(todo.completed_at.unwrap_or(todo.updated_at).min(now));
    } else {
        todo.completed_at = None;
    }
    let mut keys = HashSet::new();
    if todo.reminders.len() > 32
        || todo.reminders.iter().any(|r| {
            !matches!(r.kind.as_str(), "ahead" | "deadline" | "snooze" | "overdue")
                || r.delivered_at < r.scheduled_at
                || r.version > todo.schedule_version
                || !keys.insert((r.version, r.kind.as_str(), r.scheduled_at))
        })
    {
        return None;
    }
    todo.last_reminded_at = todo.last_reminded_at.filter(|at| *at > 0);
    todo.order = todo.order.filter(|order| *order >= 0 && *order < 100_000);
    Some(todo)
}

pub fn sort_todos(mut todos: Vec<Todo>) -> Vec<Todo> {
    let manual = todos.iter().any(|todo| todo.order.is_some());
    todos.sort_by(|a, b| {
        if a.done != b.done {
            return if a.done {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Less
            };
        }
        if a.done {
            return b
                .completed_at
                .unwrap_or(0)
                .cmp(&a.completed_at.unwrap_or(0));
        }
        if manual {
            let a_order = a.order.unwrap_or(i64::MAX);
            let b_order = b.order.unwrap_or(i64::MAX);
            if a_order != b_order {
                return a_order.cmp(&b_order);
            }
        }
        let a_due = a.due_at.unwrap_or(i64::MAX);
        let b_due = b.due_at.unwrap_or(i64::MAX);
        if a_due != b_due {
            return a_due.cmp(&b_due);
        }
        a.created_at.cmp(&b.created_at)
    });
    todos
}

pub fn load(app: &AppHandle) -> Result<Vec<Todo>, String> {
    let file = path(app)?;
    let raw = match std::fs::read_to_string(&file) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e.to_string()),
    };
    parse_file(&raw)
}
pub(crate) fn parse_file(raw: &str) -> Result<Vec<Todo>, String> {
    let value: Value =
        serde_json::from_str(raw).map_err(|e| format!("待办文件损坏，已停止写入 {e}"))?;
    if value
        .get("version")
        .is_some_and(|v| v.as_u64() != Some(TODO_FILE_VERSION as u64))
    {
        return Err("待办文件版本不支持".into());
    }
    let rows = value
        .as_array()
        .or_else(|| value.get("todos")?.as_array())
        .ok_or("待办清单缺失")?;
    let mut todos = Vec::new();
    for item in rows {
        todos.push(serde_json::from_value(item.clone()).map_err(|e| format!("待办记录损坏 {e}"))?);
    }
    clean(&todos)
}
fn clean(todos: &[Todo]) -> Result<Vec<Todo>, String> {
    if todos.len() > 5200 {
        return Err("归档容量已满，请先备份并清理".into());
    }
    if todos.iter().filter(|t| !t.done).count() > TODO_LIST_MAX {
        return Err("已有 200 条进行中待办，请先完成或删除部分任务".into());
    }
    let mut cleaned = Vec::new();
    let mut seen = HashSet::new();
    for todo in todos {
        if !todo.meta.valid() {
            return Err("待办分类、优先级、子任务或来源无效".into());
        }
        if !valid_id(&todo.id) || !seen.insert(todo.id.clone()) {
            return Err("待办 ID 无效或重复".into());
        }
        let mut todo = todo.clone();
        if todo.created_at <= 0 {
            todo.created_at = 1
        }
        cleaned.push(normalize(todo, String::new()).ok_or("待办内容不能为空")?);
    }
    Ok(sort_todos(cleaned))
}
// 只应用前端实际改过的行，保留其他窗口与工具刚写入的记录。
fn merge(mut current: Vec<Todo>, expected: &[Todo], next: &[Todo]) -> Result<Vec<Todo>, String> {
    let old_by_id: std::collections::HashMap<_, _> = expected.iter().map(|r| (&r.id, r)).collect();
    let new_by_id: std::collections::HashMap<_, _> = next.iter().map(|r| (&r.id, r)).collect();
    let mut positions: std::collections::HashMap<_, _> = current
        .iter()
        .enumerate()
        .map(|(i, t)| (t.id.clone(), i))
        .collect();
    let mut removed = HashSet::new();
    for old in expected {
        let change = new_by_id.get(&old.id).copied();
        if change == Some(old) {
            continue;
        }
        let at = positions.remove(&old.id);
        let saved = at.map(|i| &current[i]);
        if saved != Some(old) && saved != change {
            return Err("同一条待办已在别处修改，已保留最新内容，请刷新后重试".into());
        }
        if let Some(t) = change {
            let mut updated = t.clone();
            if !old.done && updated.done {
                advance(&mut updated)
            }
            if let Some(i) = at {
                current[i] = updated
            }
        } else {
            removed.insert(&old.id);
        }
    }
    current.retain(|t| !removed.contains(&t.id));
    for t in next {
        if !old_by_id.contains_key(&t.id) {
            current.push(t.clone())
        }
    }
    clean(&current)
}
fn advance(todo: &mut Todo) {
    use chrono::{Days, Local, Months, TimeZone};
    let Some(rule) = todo.recurrence.as_deref() else {
        return;
    };
    let Some(mut due) = todo
        .due_at
        .and_then(|t| Local.timestamp_millis_opt(t).single())
    else {
        return;
    };
    let now = now_ms();
    for _ in 0..10000 {
        let next = match rule {
            "weekly" => due.checked_add_days(Days::new(7)),
            "daily" => due.checked_add_days(Days::new(1)),
            "monthly" => due.checked_add_months(Months::new(1)),
            _ => None,
        };
        let Some(next) = next else { return };
        due = next;
        if due.timestamp_millis() > now {
            todo.due_at = Some(due.timestamp_millis());
            todo.completed_at = None;
            todo.done = false;
            todo.schedule_version = todo.schedule_version.saturating_add(1);
            todo.last_reminded_at = None;
            todo.snooze_until = None;
            return;
        }
    }
}

fn save(app: &AppHandle, todos: &[Todo]) -> Result<Vec<Todo>, String> {
    let cleaned = clean(todos)?;
    let file = TodoFile {
        version: TODO_FILE_VERSION,
        todos: cleaned.clone(),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    let path = path(app)?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, json).map_err(|e| format!("保存待办失败：{e}"))?;
    std::fs::rename(&temp, &path).map_err(|e| format!("保存待办失败：{e}"))?;
    // 多宠物窗口共享一份待办：保存后通知所有窗口刷新。
    let _ = app.emit("todos-changed", &cleaned);
    Ok(cleaned)
}

/// 供 AI 工具调用：新增一条待办。due_at 是 epoch ms，可为空。
pub fn add_todo(app: &AppHandle, text: &str, due_at: Option<i64>) -> Result<Todo, String> {
    add_with_meta(app, text, due_at, TodoMeta::default())
}
pub fn add_with_meta(
    app: &AppHandle,
    text: &str,
    due_at: Option<i64>,
    meta: TodoMeta,
) -> Result<Todo, String> {
    let text: String = text.trim().chars().take(TODO_TEXT_MAX).collect();
    if text.is_empty() {
        return Err("待办正文不能为空".into());
    }
    let now = now_ms();
    let _guard = TODO_LOCK.lock().map_err(|e| e.to_string())?;
    let mut list = load(app)?;
    let id = format!("todo-ai-{now}-{}", list.len());
    let manual = list.iter().any(|item| item.order.is_some());
    let order = manual.then(|| {
        list.iter()
            .filter_map(|item| item.order)
            .max()
            .unwrap_or(-1)
            .saturating_add(1)
    });
    let todo = Todo {
        meta,
        failed_reminder_at: None,
        id,
        text,
        due_at,
        done: false,
        created_at: now,
        updated_at: now,
        completed_at: None,
        schedule_version: 0,
        reminders: vec![],
        last_reminded_at: None,
        ahead_minutes: None,
        repeat_minutes: None,
        snooze_until: None,
        recurrence: None,
        order,
    };
    list.push(todo.clone());
    let saved = save(app, &list)?;
    saved
        .into_iter()
        .find(|item| item.id == todo.id)
        .ok_or_else(|| "待办保存后丢失".to_string())
}

/// 供 AI 工具调用：按 id 完成一条待办；返回完成后的条目。
pub fn complete_todo(app: &AppHandle, id: &str, expected: &Todo) -> Result<Todo, String> {
    let _guard = TODO_LOCK.lock().map_err(|e| e.to_string())?;
    let mut list = load(app)?;
    let now = now_ms();
    let mut found = None;
    for todo in &mut list {
        if todo.id == id {
            if todo != expected || todo.done {
                return Err("待办已变动或已经完成，请刷新".into());
            }
            todo.done = true;
            todo.completed_at = Some(now);
            todo.updated_at = now;
            advance(todo);
            found = Some(todo.clone());
            break;
        }
    }
    let todo = found.ok_or_else(|| format!("找不到待办：{id}"))?;
    save(app, &list)?;
    Ok(todo)
}

pub fn sync_source(
    app: &AppHandle,
    expected: &Todo,
    status: &str,
    done: Option<bool>,
) -> Result<Todo, String> {
    let _guard = TODO_LOCK.lock().map_err(|e| e.to_string())?;
    let mut rows = load(app)?;
    let item = rows
        .iter_mut()
        .find(|r| r.id == expected.id)
        .ok_or("未找到待办")?;
    if item != expected || status.trim().is_empty() || status.chars().count() > 80 {
        return Err("记录已变更或状态无效".into());
    }
    let source = item.meta.source.as_mut().ok_or("未关联外部来源")?;
    if source.kind == "manual" {
        return Err("手动待办没有外部状态".into());
    }
    source.status = status.trim().to_string();
    item.updated_at = now_ms();
    if let Some(value) = done {
        if item.done != value {
            item.done = value;
            item.completed_at = value.then_some(item.updated_at);
            if value {
                advance(item)
            } else {
                item.last_reminded_at = None;
                item.schedule_version = item.schedule_version.saturating_add(1)
            }
        }
    }
    let result = item.clone();
    save(app, &rows)?;
    Ok(result)
}
static AI_UNDO: std::sync::Mutex<Vec<(Todo, Option<Todo>)>> = std::sync::Mutex::new(Vec::new());
pub fn remember_change(saved: &Todo, old: Option<Todo>) {
    if let Ok(mut v) = AI_UNDO.lock() {
        v.retain(|(row, _)| row.id != saved.id);
        if v.len() >= 100 {
            v.remove(0);
        }
        v.push((saved.clone(), old));
    }
}
#[tauri::command]
pub fn todos_undo(app: AppHandle, id: String, stamp: i64) -> Result<(), String> {
    let _guard = TODO_LOCK.lock().map_err(|e| e.to_string())?;
    let mut entries = AI_UNDO.lock().map_err(|e| e.to_string())?;
    let i = entries
        .iter()
        .position(|(row, _)| row.id == id && row.updated_at == stamp)
        .ok_or("没有可撤销的操作")?;
    let (saved, old) = &entries[i];
    let mut current = load(&app)?;
    if !current.contains(saved) {
        return Err("待办已有后续修改，请在清单中核对".into());
    }
    current.retain(|t| t.id != id);
    if let Some(row) = old {
        current.push(row.clone())
    }
    save(&app, &current)?;
    entries.remove(i);
    Ok(())
}
#[tauri::command]
pub fn todos_get(app: AppHandle) -> Result<Vec<Todo>, String> {
    load(&app)
}

/// 整份保存（前端串行调用）；返回校验、排序后的清单，前端以此为准。
#[tauri::command]
pub fn todos_save(
    app: AppHandle,
    todos: Vec<Todo>,
    expected: Vec<Todo>,
) -> Result<Vec<Todo>, String> {
    let _guard = TODO_LOCK.lock().map_err(|e| e.to_string())?;
    let merged = merge(load(&app)?, &expected, &todos)?;
    save(&app, &merged)
}

#[cfg(test)]
mod tests {
    use super::{sort_todos, Todo};

    #[test]
    fn archive_does_not_consume_active_quota() {
        let mut rows: Vec<_> = (0..205)
            .map(|i| todo(&format!("item-{i}"), "demo", None, true, 1, Some(1)))
            .collect();
        rows.push(todo("open", "demo", None, false, 1, None));
        assert!(super::clean(&rows).is_ok());
        rows[0].meta.priority = 4;
        assert!(super::clean(&rows).is_err());
    }
    fn todo(
        id: &str,
        text: &str,
        due: Option<i64>,
        done: bool,
        created: i64,
        completed: Option<i64>,
    ) -> Todo {
        Todo {
            meta: Default::default(),
            failed_reminder_at: None,
            id: id.into(),
            text: text.into(),
            due_at: due,
            done,
            created_at: created,
            updated_at: created,
            completed_at: completed,
            schedule_version: 0,
            reminders: vec![],
            last_reminded_at: None,
            ahead_minutes: None,
            repeat_minutes: None,
            snooze_until: None,
            recurrence: None,
            order: None,
        }
    }

    #[test]
    fn sorts_pending_by_due_then_done_recent_first() {
        let list = vec![
            todo("a", "无期限", None, false, 1, None),
            todo("b", "后", Some(200), false, 1, None),
            todo("c", "先", Some(100), false, 1, None),
            todo("d", "完成早", None, true, 1, Some(10)),
            todo("e", "完成晚", None, true, 1, Some(20)),
        ];
        let sorted = sort_todos(list);
        let ids: Vec<&str> = sorted.iter().map(|todo| todo.id.as_str()).collect();
        assert_eq!(ids, ["c", "b", "a", "e", "d"]);
    }

    #[test]
    fn manual_order_wins_over_due_date() {
        let mut a = todo("a", "后", Some(200), false, 1, None);
        let mut b = todo("b", "先", Some(100), false, 1, None);
        a.order = Some(2);
        b.order = Some(1);
        let sorted = sort_todos(vec![a, b]);
        let ids: Vec<&str> = sorted.iter().map(|todo| todo.id.as_str()).collect();
        assert_eq!(ids, ["b", "a"]);
    }

    #[test]
    fn three_way_merge_preserves_parallel_create() {
        let first = todo("old", "a", None, false, 1, None);
        let other = todo("ai", "AI", None, false, 1, None);
        let mut edited = first.clone();
        edited.text = "b".into();
        let updated = super::merge(vec![first.clone(), other], &[first], &[edited]).unwrap();
        assert_eq!(updated.len(), 2);
        assert!(updated.iter().any(|t| t.text == "AI"));
    }
    #[test]
    fn outdated_delete_and_overflow_refused() {
        let t = todo("old", "a", None, false, 1, None);
        let mut edited = t.clone();
        edited.text = "b".into();
        assert!(super::merge(vec![edited], &[t], &[]).is_err());
        let many: Vec<_> = (0..201)
            .map(|i| todo(&format!("t{i}"), "task", None, false, 1, None))
            .collect();
        assert!(super::clean(&many).is_err());
        assert!(super::parse_file("broken").is_err());
        assert!(super::parse_file(r#"{"version":2,"todos":[]}"#).is_err());
    }
    #[test]
    fn recurring_advances_without_changing_deadline_on_snooze() {
        let due = super::now_ms() + 60000;
        let mut t = todo("daily", "a", Some(due), true, 1, Some(2));
        t.recurrence = Some("daily".into());
        t.snooze_until = Some(due + 100);
        super::advance(&mut t);
        assert!(!t.done);
        assert!(t.due_at > Some(due));
        assert!(t.snooze_until.is_none());
    }
}
