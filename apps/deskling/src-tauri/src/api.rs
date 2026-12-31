//! 本地 HTTP 控制接口：默认 `127.0.0.1:17340`，仅配置本地凭据后启用。
//!
//! 动作类接口通过 Tauri 事件 `pet-command` 发给目标宠物窗口：
//! `POST /say`、`/anim`、`/throw`、`/position`、`/sleep`、`/wake`；
//! `GET /state` 读取 `PetRegistry` 里各窗口 50ms 上报的运动快照。

use std::io::Read;
use std::thread;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use tiny_http::{Header, Method, Response, Server};

use crate::pet_state::PetRegistry;

/// HTTP 端口：只监听本机回环。
pub const PORT: u16 = 17340;

const MAX_BODY: u64 = 64 * 1024;

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("static header")
}

fn respond(request: tiny_http::Request, status: u16, body: Value) {
    let text = body.to_string();
    let response = Response::from_string(text)
        .with_status_code(status)
        .with_header(header("Content-Type", "application/json; charset=utf-8"));
    let _ = request.respond(response);
}

fn param(url: &str, key: &str) -> Option<String> {
    let query = url.split_once('?')?.1;
    for pair in query.split('&') {
        let Some((name, value)) = pair.split_once('=') else {
            continue;
        };
        if name == key {
            return Some(value.to_string());
        }
    }
    None
}

fn target_pet(request: &tiny_http::Request) -> Result<String, String> {
    let target = param(request.url(), "pet").unwrap_or_else(|| "pet".to_string());
    match target.as_str() {
        "pet" | "pet-2" | "pet-3" => Ok(target),
        _ => Err("pet 只能是 pet / pet-2 / pet-3".to_string()),
    }
}

fn body_json(request: &mut tiny_http::Request) -> Result<Value, String> {
    let mut text = String::new();
    request
        .as_reader()
        .take(MAX_BODY + 1)
        .read_to_string(&mut text)
        .map_err(|error| format!("读取请求体失败：{error}"))?;
    if text.len() as u64 > MAX_BODY {
        return Err("请求体过大".into());
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|error| format!("请求体不是 JSON：{error}"))
}

fn emit(app: &AppHandle, target: &str, mut command: Value) -> Result<(), String> {
    if let Some(object) = command.as_object_mut() {
        object.insert("target".to_string(), Value::String(target.to_string()));
    }
    app.emit_to(target, "pet-command", command)
        .map_err(|error| format!("发送命令失败：{error}"))
}

static COMMANDS: std::sync::Mutex<Vec<(String, String, String)>> =
    std::sync::Mutex::new(Vec::new());
#[tauri::command]
pub fn pet_receipt(window: tauri::WebviewWindow, id: String, applied: bool) {
    if let Ok(mut commands) = COMMANDS.lock() {
        if let Some((_, _, state)) = commands
            .iter_mut()
            .find(|(key, target, _)| *key == id && target == window.label())
        {
            *state = if applied { "handled" } else { "unavailable" }.into();
        }
    }
}
fn task_text(body: &Value) -> Option<&str> {
    let text = body.get("text")?.as_str()?.trim();
    (!text.is_empty() && text.chars().count() <= 200).then_some(text)
}

fn reminder_time(body: &Value, now: i64) -> Result<Option<i64>, ()> {
    match body.get("dueAt") {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_i64()
            .filter(|ms| *ms > now && *ms <= 253402300799999)
            .map(Some)
            .ok_or(()),
    }
}

fn handle(app: &AppHandle, mut request: tiny_http::Request, bearer: &str) {
    let method = request.method().clone();
    let authorized = request
        .headers()
        .iter()
        .any(|h| h.field.equiv("Authorization") && h.value.as_str() == bearer);
    if !authorized || request.headers().iter().any(|h| h.field.equiv("Origin")) {
        respond(request, 403, json!({"ok":false,"error":"需要本地脚本凭据"}));
        return;
    }
    let path = request.url().split('?').next().unwrap_or("/").to_string();
    // 旧的宠物控制令牌默认没有待办和通知权限。
    if matches!(
        path.as_str(),
        "/todos" | "/todos/complete" | "/todos/sync" | "/notify"
    ) && std::env::var("DESKLING_ENABLE_TASKS").as_deref() != Ok("1")
    {
        respond(request, 403, json!({"ok":false,"error":"未开启任务接口"}));
        return;
    }
    if method == Method::Get {
        match path.as_str() {
            "/" | "/health" => {
                respond(
                    request,
                    200,
                    json!({
                        "ok": true,
                        "name": "Deskling",
                        "version": env!("CARGO_PKG_VERSION"),
                        "port": PORT,
                    }),
                );
                return;
            }
            "/receipt" => {
                let id = param(request.url(), "id").unwrap_or_default();
                let result = COMMANDS
                    .lock()
                    .ok()
                    .and_then(|v| v.iter().find(|(key, _, _)| *key == id).cloned());
                if let Some((id, target, state)) = result {
                    respond(request, 200, json!({"id":id,"target":target,"state":state}))
                } else {
                    respond(request, 404, json!({"error":"记录不存在或已过期"}))
                }
                return;
            }
            "/todos" => {
                match crate::todos::load(app) {
                    Ok(mut items) => {
                        if let Some(id) = param(request.url(), "id") {
                            items.retain(|v| v.id == id);
                        }
                        if let Some(done) = param(request.url(), "done") {
                            items.retain(|v| v.done == (done == "true"));
                        }
                        let total = items.len();
                        let offset = param(request.url(), "offset")
                            .and_then(|v| v.parse::<usize>().ok())
                            .unwrap_or(0);
                        let limit = param(request.url(), "limit")
                            .and_then(|v| v.parse::<usize>().ok())
                            .unwrap_or(total);
                        let rows: Vec<_> = items.into_iter().skip(offset).take(limit).collect();
                        respond(request, 200, json!({"ok":true,"items":rows,"total":total}))
                    }
                    Err(_) => respond(request, 500, json!({"ok":false})),
                }
                return;
            }
            "/state" => {
                let states = app.state::<PetRegistry>().list();
                respond(request, 200, json!({ "ok": true, "pets": states }));
                return;
            }
            _ => {
                respond(request, 404, json!({ "ok": false, "error": "not found" }));
                return;
            }
        }
    }

    if method != Method::Post {
        respond(
            request,
            405,
            json!({ "ok": false, "error": "method not allowed" }),
        );
        return;
    }

    let target = match target_pet(&request) {
        Ok(value) => value,
        Err(error) => {
            respond(request, 400, json!({ "ok": false, "error": error }));
            return;
        }
    };
    let body = match body_json(&mut request) {
        Ok(value) => value,
        Err(error) => {
            respond(request, 400, json!({ "ok": false, "error": error }));
            return;
        }
    };

    let mut command = match path.as_str() {
        "/todos" | "/notify" => {
            let Some(text) = task_text(&body) else {
                respond(request, 400, json!({"ok":false}));
                return;
            };
            if path == "/notify" {
                if !crate::settings::load(app).settings.behavior.notifications {
                    respond(request, 403, json!({"ok":false,"error":"通知已关闭"}));
                } else if app
                    .notification()
                    .builder()
                    .title("Deskling")
                    .body(text.to_owned())
                    .show()
                    .is_ok()
                {
                    respond(request, 202, json!({"ok":true,"state":"submitted"}));
                } else {
                    respond(request, 500, json!({"ok":false}));
                }
                return;
            }
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as i64;
            let Ok(due) = reminder_time(&body, now) else {
                respond(request, 400, json!({"ok":false,"error":"提醒时间无效"}));
                return;
            };
            let Ok(meta) = serde_json::from_value::<crate::todos::TodoMeta>(
                body.get("meta").cloned().unwrap_or(json!({})),
            ) else {
                respond(request, 400, json!({"ok":false}));
                return;
            };
            match crate::todos::add_with_meta(app, text, due, meta) {
                Ok(todo) => {
                    crate::todos::remember_change(&todo, None);
                    respond(request, 201, json!({"ok":true,"todo":todo}));
                }
                Err(_) => respond(request, 500, json!({"ok":false})),
            }
            return;
        }
        "/todos/sync" => {
            let Ok(expected) =
                serde_json::from_value::<crate::todos::Todo>(body["expected"].clone())
            else {
                respond(request, 400, json!({"ok":false}));
                return;
            };
            match crate::todos::sync_source(
                app,
                &expected,
                body["status"].as_str().unwrap_or(""),
                body["done"].as_bool(),
            ) {
                Ok(todo) => {
                    crate::todos::remember_change(&todo, Some(expected));
                    respond(request, 200, json!({"ok":true,"todo":todo}))
                }
                Err(_) => respond(request, 409, json!({"ok":false,"error":"请刷新待办状态"})),
            }
            return;
        }
        "/todos/complete" => {
            let Ok(expected) = serde_json::from_value::<crate::todos::Todo>(body) else {
                respond(request, 400, json!({"ok":false}));
                return;
            };
            match crate::todos::complete_todo(app, &expected.id, &expected) {
                Ok(todo) => {
                    crate::todos::remember_change(&todo, Some(expected));
                    respond(request, 200, json!({"ok":true,"todo":todo}));
                }
                Err(_) => respond(request, 409, json!({"ok":false,"error":"请刷新待办状态"})),
            }
            return;
        }
        "/say" => {
            let text = body
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if text.is_empty() {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "text 不能为空" }),
                );
                return;
            }
            let duration = body
                .get("duration")
                .and_then(Value::as_u64)
                .unwrap_or(3000)
                .clamp(500, 60_000);
            json!({ "kind": "say", "text": text.chars().take(200).collect::<String>(), "duration": duration })
        }
        "/anim" => {
            let name = body
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if name.is_empty() {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "name 不能为空" }),
                );
                return;
            }
            json!({ "kind": "anim", "name": name.chars().take(80).collect::<String>() })
        }
        "/throw" => {
            let angle = body.get("angle").and_then(Value::as_f64);
            let power = body.get("power").and_then(Value::as_f64);
            let (Some(angle), Some(power)) = (angle, power) else {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "需要 angle 与 power" }),
                );
                return;
            };
            if !angle.is_finite() || !power.is_finite() || power < 0.0 {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "angle/power 不合法" }),
                );
                return;
            }
            json!({ "kind": "throw", "angle": angle, "power": power.clamp(0.0, 20.0) })
        }
        "/position" => {
            let rx = body.get("rx").and_then(Value::as_f64);
            let ry = body.get("ry").and_then(Value::as_f64);
            let (Some(rx), Some(ry)) = (rx, ry) else {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "需要 rx 与 ry" }),
                );
                return;
            };
            if !rx.is_finite() || !ry.is_finite() {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "rx/ry 不合法" }),
                );
                return;
            }
            json!({ "kind": "position", "rx": rx.clamp(0.0, 1.0), "ry": ry.clamp(0.0, 1.0) })
        }
        "/sleep" => json!({ "kind": "sleep" }),
        "/wake" => json!({ "kind": "wake" }),
        _ => {
            respond(request, 404, json!({ "ok": false, "error": "not found" }));
            return;
        }
    };

    let id = format!("{:032x}", rand::random::<u128>());
    command["receiptId"] = json!(&id);
    if let Ok(mut list) = COMMANDS.lock() {
        if list.len() >= 256 {
            list.remove(0);
        }
        list.push((id.clone(), target.clone(), "accepted".into()))
    }
    match emit(app, &target, command) {
        Ok(()) => respond(request, 202, json!({"ok":true,"state":"accepted","id":id})),
        Err(error) => respond(request, 500, json!({ "ok": false, "error": error })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_new_task_and_deadline() {
        assert_eq!(task_text(&json!({"text":"  提交测试  "})), Some("提交测试"));
        assert_eq!(task_text(&json!({"text":" "})), None);
        assert_eq!(task_text(&json!({"text":"a".repeat(201)})), None);
        assert_eq!(reminder_time(&json!({}), 10), Ok(None));
        assert_eq!(reminder_time(&json!({"dueAt":20}), 10), Ok(Some(20)));
        for due in [json!(9), json!(10), json!("11"), json!(253402300800000_i64)] {
            assert!(reminder_time(&json!({"dueAt":due}), 10).is_err());
        }
    }
}

/// 启动 HTTP 接口线程；端口被占用时只记录，不影响应用启动。
pub fn start(app: AppHandle) {
    let Ok(token) = std::env::var("DESKLING_CONTROL_TOKEN") else {
        return;
    };
    if token.trim().len() < 24 {
        return;
    }
    let bearer = format!("Bearer {}", token.trim());
    thread::spawn(move || {
        let server = match Server::http(("127.0.0.1", PORT)) {
            Ok(server) => server,
            Err(error) => {
                eprintln!("[deskling] HTTP API 启动失败（127.0.0.1:{PORT}）：{error}");
                return;
            }
        };
        eprintln!("[deskling] HTTP API listening on http://127.0.0.1:{PORT}");
        for request in server.incoming_requests() {
            handle(&app, request, &bearer);
        }
    });
}
