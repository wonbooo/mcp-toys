//! Deskling host: transparent always-on-top pet window, click-through hit testing,
//! tray, and the geometry bridge the frontend uses to place/move the pet.
//!
//! The frontend owns the pet's behavior (animation, physics, UI). Rust only owns
//! things the webview cannot do reliably: window placement, click-through, tray.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{
    ipc::Channel,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, RunEvent, State,
    WebviewWindow,
};

mod ai;
mod api;
mod backup;
mod bootstrap;
mod environment;
mod foreground;
mod freellmapi;
mod hevc;
mod memory;
mod pet_import;
mod pet_manage;
mod pet_state;
mod runtime;
mod settings;
mod stock;
mod stt;
mod system;
mod todos;
mod tools;
mod voice;

use ai::{AiEvent, AiSettings, ChatMessage, ChatResult};
use freellmapi::FreellmapiState;
use pet_state::PetRegistry;

/// 光标轮询间隔：16ms 足够在用户点到之前翻转穿透状态。
const POINTER_POLL_MS: u64 = 16;

/// 置顶/任务栏看门狗间隔：Windows 会掉 topmost，也会重建任务栏按钮。
const WATCHDOG_MS: u64 = 5_000;

/// 交互矩形：CSS 像素，相对 webview 视口左上角。
#[derive(Clone, Serialize, Deserialize)]
struct RectCss {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// 每个宠物窗口独立的命中矩形 / DPR / AI 取消标志。
struct WindowRuntime {
    rects: Mutex<Vec<RectCss>>,
    /// WebView 自己报的 devicePixelRatio。命中换算以它为准：OS scale 在 WebView2 zoom 下会分叉。
    view_dpr: Mutex<f64>,
    ignoring: AtomicBool,
    /// 当前窗口 AI 流式请求的取消标志。
    ai_cancel: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl Default for WindowRuntime {
    fn default() -> Self {
        Self {
            rects: Mutex::new(Vec::new()),
            view_dpr: Mutex::new(1.0),
            ignoring: AtomicBool::new(false),
            ai_cancel: Mutex::new(HashMap::new()),
        }
    }
}

struct AppState {
    windows: Mutex<HashMap<String, Arc<WindowRuntime>>>,
    running: AtomicBool,
    /// 当前启用的宠物窗口数（1–3），托盘显示/隐藏据此决定。
    active_pets: Mutex<usize>,
    /// 多宠物可能同时发请求；串行化 AI 对话，避免聊天历史互相覆盖。
    chat_lock: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
}

impl AppState {
    fn runtime(&self, label: &str) -> Arc<WindowRuntime> {
        if let Ok(guard) = self.windows.lock() {
            if let Some(runtime) = guard.get(label) {
                return Arc::clone(runtime);
            }
        }
        let runtime = Arc::new(WindowRuntime::default());
        if let Ok(mut guard) = self.windows.lock() {
            guard.insert(label.to_string(), Arc::clone(&runtime));
        }
        runtime
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            windows: Mutex::new(HashMap::new()),
            running: AtomicBool::new(true),
            active_pets: Mutex::new(1),
            chat_lock: Mutex::new(HashMap::new()),
        }
    }
}

mod geometry;
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

mod chat_commands;
use chat_commands::{invalidate_history, retained_images};
#[tauri::command]
fn hide_window(window: WebviewWindow) {
    let _ = window.hide();
}

/// 设置页保存 extras 后调用：按数量显示 pet-2 / pet-3，多出来的隐藏。
/// 预创建的透明副宠物窗口在 WebView2 还没完全就绪时，Tauri 的 show() 可能只改内部状态；
/// 用 Win32 ShowWindow 再补一次，确保原生窗口真的出现。
#[cfg(windows)]
fn force_show(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOW};
    if let Ok(hwnd) = window.hwnd() {
        let raw = hwnd.0 as *mut core::ffi::c_void;
        if !raw.is_null() {
            unsafe {
                let _ = ShowWindow(windows::Win32::Foundation::HWND(raw), SW_SHOW);
            }
        }
    }
}

#[cfg(not(windows))]
fn force_show(_window: &WebviewWindow) {}

#[tauri::command]
fn sync_pet_windows(app: AppHandle, state: State<'_, AppState>, count: usize) {
    let count = count.clamp(0, 2);
    if let Ok(mut guard) = state.active_pets.lock() {
        *guard = count + 1;
    }
    for (index, label) in ["pet-2", "pet-3"].iter().enumerate() {
        let active = index < count;
        if !active {
            app.state::<PetRegistry>().remove(label);
        }
        if let Some(window) = app.get_webview_window(label) {
            if active {
                let _ = window.show();
                force_show(&window);
            } else {
                let _ = window.hide();
            }
        }
        // 即使窗口暂时没就绪，也通知前端停止/恢复运动上报与互撞。
        // 带上 target，前端再过滤一次，避免事件系统把 pet-3 的事件广播到 pet-2。
        let _ = app.emit_to(
            *label,
            "pet-active",
            serde_json::json!({ "target": *label, "active": active }),
        );
    }
}

/// 设置页是 tauri.conf.json 里预创建的隐藏窗口；第一次打开时显示，之后复用。
#[tauri::command]
fn open_settings(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("settings")
        .ok_or("设置窗口没有创建（检查 tauri.conf.json）")?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

/// 完整聊天记录窗口，同样是预创建的隐藏窗口。
#[tauri::command]
async fn open_chat_window(
    app: AppHandle,
    window: WebviewWindow,
    pack: String,
) -> Result<(), String> {
    if !matches!(window.label(), "pet" | "pet-2" | "pet-3") || !pet_import::valid_id(&pack) {
        return Err("无效的会话".into());
    }
    let label = format!("chat-{}-{pack}", window.label());
    if let Some(existing) = app.get_webview_window(&label) {
        existing.show().map_err(|e| e.to_string())?;
        existing.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let url = format!("index.html?view=chat&owner={}&pack={pack}", window.label());
    tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App(url.into()))
        .title("Deskling 对话")
        .inner_size(720., 760.)
        .min_inner_size(480., 420.)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn open_history(
    app: AppHandle,
    pack: Option<String>,
    pet_name: Option<String>,
) -> Result<(), String> {
    let window = app
        .get_webview_window("history")
        .ok_or("聊天记录窗口没有创建（检查 tauri.conf.json）")?;
    let pack = pack.unwrap_or_else(|| "lulu".to_string());
    let _ = app.emit_to(
        "history",
        "history-pack",
        serde_json::json!({ "pack": pack, "name": pet_name }),
    );
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

/// 前端调试探针：写 stdout 与 src-tauri/probe.log。只在开发期调用。
#[tauri::command]
fn debug_log(line: String) {
    println!("[deskling] {line}");
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("probe.log");
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        use std::io::Write as _;
        let _ = writeln!(f, "{line}");
    }
}

fn any_hit(rects: &[RectCss], cursor: (i32, i32), origin: (i32, i32), dpr: f64) -> bool {
    let (cx, cy) = cursor;
    rects.iter().any(|r| {
        let x0 = origin.0 + (r.x * dpr).round() as i32;
        let y0 = origin.1 + (r.y * dpr).round() as i32;
        let x1 = x0 + (r.w * dpr).round() as i32;
        let y1 = y0 + (r.h * dpr).round() as i32;
        cx >= x0 && cx < x1 && cy >= y0 && cy < y1
    })
}

/// 光标轮询线程读取全局光标位置。
///
/// 不能用 `WebviewWindow::cursor_position()`：它会在后台线程里 clone Tao 的
/// `EventLoopRunner`（`Rc`），而 `Rc` 只能留在主线程；高频轮询会把引用计数
/// 弄坏，最终在 `alloc::rc::RcInnerPtr::inc_strong` 的 UB 检查处 `ud2`。
/// Windows 用 `GetCursorPos`，macOS 用 `CGEventGetLocation`，Linux 用 X11
/// `XQueryPointer`（Wayland 会话在 main 里优先切到 XWayland）。
#[cfg(windows)]
fn pointer_cursor_position(_scale: f64) -> Option<(i32, i32)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut point = POINT::default();
    unsafe { GetCursorPos(&mut point).ok()? };
    Some((point.x, point.y))
}

/// macOS 的全局光标是屏幕点坐标（左上原点）；Tao 的窗口位置是物理像素，
/// 需要乘窗口所在屏幕的缩放比例。
#[cfg(target_os = "macos")]
fn pointer_cursor_position(scale: f64) -> Option<(i32, i32)> {
    use core_graphics::event::CGEvent;
    use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
    let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState).ok()?;
    let event = CGEvent::new(source).ok()?;
    let point = event.location();
    Some((
        (point.x * scale).round() as i32,
        (point.y * scale).round() as i32,
    ))
}

/// Linux：X11 根窗口坐标就是物理像素；每条宠物线程复用一条 X 连接。
#[cfg(all(unix, not(target_os = "macos")))]
fn pointer_cursor_position(_scale: f64) -> Option<(i32, i32)> {
    use std::cell::RefCell;
    use x11_dl::xlib;

    thread_local! {
        static XLIB: Option<xlib::Xlib> = xlib::Xlib::open().ok();
        static DISPLAY: RefCell<Option<*mut xlib::Display>> = const { RefCell::new(None) };
    }

    XLIB.with(|xlib| {
        let xlib = xlib.as_ref()?;
        DISPLAY.with(|cell| {
            let mut guard = cell.borrow_mut();
            let display = match *guard {
                Some(display) => display,
                None => {
                    let display = unsafe { (xlib.XOpenDisplay)(std::ptr::null()) };
                    if display.is_null() {
                        return None;
                    }
                    *guard = Some(display);
                    display
                }
            };
            let root = unsafe { (xlib.XDefaultRootWindow)(display) };
            let mut root_return: u64 = 0;
            let mut child_return: u64 = 0;
            let mut root_x: i32 = 0;
            let mut root_y: i32 = 0;
            let mut win_x: i32 = 0;
            let mut win_y: i32 = 0;
            let mut mask: u32 = 0;
            let ok = unsafe {
                (xlib.XQueryPointer)(
                    display,
                    root,
                    &mut root_return,
                    &mut child_return,
                    &mut root_x,
                    &mut root_y,
                    &mut win_x,
                    &mut win_y,
                    &mut mask,
                )
            };
            (ok != 0).then_some((root_x, root_y))
        })
    })
}

/// Linux 的 GTK 窗口在 show 之前还没有底层 GdkWindow；Tao 处理
/// `CursorIgnoreEvents` 时会 `window().unwrap()`，对隐藏窗口调用会直接 abort。
/// 因此 Linux 上只对“可见且稳定 500ms”的窗口改输入形状。
#[cfg(target_os = "linux")]
fn cursor_shape_ready(window: &WebviewWindow, since: &mut Option<Instant>) -> bool {
    if !window.is_visible().unwrap_or(false) {
        *since = None;
        return false;
    }
    since.get_or_insert_with(Instant::now).elapsed() >= Duration::from_millis(500)
}

#[cfg(not(target_os = "linux"))]
fn cursor_shape_ready(_window: &WebviewWindow, _since: &mut Option<Instant>) -> bool {
    true
}

/// 16ms 光标轮询：进入任一交互矩形 -> 接收鼠标；否则整窗穿透。
/// 同时每 5s 重申置顶与跳过任务栏，防止 Windows 自己掉状态。
fn spawn_pointer_loop(window: WebviewWindow, app: AppHandle) {
    let label = window.label().to_string();
    std::thread::spawn(move || {
        let mut last_inside: Option<bool> = None;
        let mut last_watchdog = Instant::now();
        let mut shape_since: Option<Instant> = None;
        loop {
            let state = app.state::<AppState>();
            if !state.running.load(Ordering::Relaxed) {
                break;
            }
            if !window.is_visible().unwrap_or(false) {
                last_inside = None;
                std::thread::sleep(Duration::from_millis(350));
                continue;
            }
            let runtime = state.runtime(&label);
            let dpr = runtime.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
            let origin = window
                .inner_position()
                .or_else(|_| window.outer_position())
                .unwrap_or(PhysicalPosition::new(0, 0));
            let rects = runtime
                .rects
                .lock()
                .map(|g| (*g).clone())
                .unwrap_or_default();
            let shape_ready = cursor_shape_ready(&window, &mut shape_since);
            match pointer_cursor_position(dpr) {
                None => {
                    // 没有全局光标（例如原生 Wayland）：保持窗口可交互，避免整窗穿透。
                    if shape_ready && last_inside != Some(true) {
                        let _ = window.set_ignore_cursor_events(false);
                        runtime.ignoring.store(false, Ordering::Relaxed);
                        last_inside = Some(true);
                    }
                    if !shape_ready {
                        last_inside = None;
                    }
                }
                Some(cursor) => {
                    if shape_ready {
                        let inside = any_hit(&rects, cursor, (origin.x, origin.y), dpr);
                        if last_inside != Some(inside) {
                            let _ = window.set_ignore_cursor_events(!inside);
                            runtime.ignoring.store(!inside, Ordering::Relaxed);
                            last_inside = Some(inside);
                        }
                    } else {
                        last_inside = None;
                    }
                }
            }
            if shape_ready && last_watchdog.elapsed() >= Duration::from_millis(WATCHDOG_MS) {
                last_watchdog = Instant::now();
                let _ = window.set_always_on_top(true);
                let _ = window.set_skip_taskbar(true);
            }
            std::thread::sleep(Duration::from_millis(POINTER_POLL_MS));
        }
    });
}

/// 首次显示前先落到当前屏右下角（24px 边距）。前端拿到配置后会按同样的锚点再校正一次。
fn initial_anchor(window: &WebviewWindow) -> tauri::Result<()> {
    let monitor = window
        .current_monitor()?
        .or_else(|| window.primary_monitor().ok().flatten());
    if let Some(m) = monitor {
        let scale = m.scale_factor();
        let work = m.work_area();
        let size = window.outer_size()?.to_logical::<f64>(scale);
        let right = (work.position.x + work.size.width as i32) as f64 / scale;
        let bottom = (work.position.y + work.size.height as i32) as f64 / scale;
        let x = right - size.width - 24.0;
        let y = bottom - size.height - 24.0;
        window.set_position(LogicalPosition::new(x, y))?;
    }
    Ok(())
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "显示 Deskling", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "隐藏", true, None::<&str>)?;
    let setup = MenuItem::with_id(app, "setup", "准备素材 / 运行环境", true, None::<&str>)?;
    let mute = MenuItem::with_id(
        app,
        "mute",
        "切换全局语音（回复、提醒、碎碎念）",
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &hide, &mute, &setup, &quit])?;
    let mut builder = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "mute" => {
                let mut value = settings::load(app).settings;
                value.voice.enabled = !value.voice.enabled;
                if let Err(e) = settings::settings_save(app.clone(), value) {
                    eprintln!("切换语音失败 {e}")
                }
            }
            "show" => {
                if !bootstrap::status(app).pet_ready {
                    let _ = bootstrap::open_setup(app);
                    return;
                }
                let count = app
                    .state::<AppState>()
                    .active_pets
                    .lock()
                    .map(|guard| *guard)
                    .unwrap_or(1);
                for (index, label) in ["pet", "pet-2", "pet-3"].iter().enumerate() {
                    if index >= count {
                        break;
                    }
                    if let Some(win) = app.get_webview_window(label) {
                        let _ = win.show();
                    }
                }
                if let Some(win) = app.get_webview_window("pet") {
                    let _ = win.set_focus();
                }
            }
            "hide" => {
                for label in ["pet", "pet-2", "pet-3"] {
                    if let Some(win) = app.get_webview_window(label) {
                        let _ = win.hide();
                    }
                }
            }
            "setup" => {
                let _ = bootstrap::open_setup(app);
            }
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .manage(FreellmapiState::default())
        .manage(bootstrap::BootstrapState::default())
        .manage(system::SystemState::default())
        .manage(voice::VoiceState::default())
        .manage(PetRegistry::default())
        // 语音输入要麦克风：这是本地受信任的桌宠，允许 WebView2 的麦克风请求。
        .on_permission_request(|_, kind| match kind {
            tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
            _ => tauri::webview::PermissionResponse::Default,
        })
        .invoke_handler(tauri::generate_handler![
            geometry::set_interactive_rects,
            geometry::set_view_metrics,
            geometry::get_window_position_css,
            geometry::move_window_css,
            geometry::set_window_size_css,
            geometry::get_desktop_geometry,
            quit_app,
            hide_window,
            debug_log,
            chat_commands::ai_get_settings,
            chat_commands::ai_probe,
            chat_commands::ai_apply,
            chat_commands::ai_has_key,
            chat_commands::ai_set_key,
            chat_commands::ai_history,
            chat_commands::ai_history_delete,
            chat_commands::ai_history_undo,
            chat_commands::ai_history_clear_round,
            chat_commands::ai_clear_history,
            chat_commands::ai_chat,
            chat_commands::ai_cancel,
            chat_commands::ai_test,
            chat_commands::ai_mutter,
            chat_commands::ai_models,
            chat_commands::ai_image,
            freellmapi::freellmapi_status,
            freellmapi::freellmapi_start,
            freellmapi::freellmapi_stop,
            freellmapi::freellmapi_open_console,
            todos::todos_get,
            todos::todos_save,
            todos::todos_undo,
            environment::environment_get,
            environment::environment_get_city,
            environment::environment_set_city,
            stock::stock_search,
            system::system_stats,
            system::desktop_diagnostics,
            settings::settings_get,
            settings::settings_save,
            settings::settings_reset,
            settings::settings_window_focus,
            open_settings,
            open_history,
            open_chat_window,
            sync_pet_windows,
            voice::voice_status,
            voice::voice_start,
            voice::voice_stop,
            voice::voice_speak,
            voice::voice_voices,
            stt::stt_listen,
            foreground::foreground_get,
            pet_state::report_pet_state,
            pet_state::get_pet_states,
            pet_import::import_scan_folder,
            pet_import::import_pet,
            pet_import::imported_pets_list,
            pet_import::imported_pet_config,
            pet_manage::pet_overlay_info,
            pet_manage::pet_save_config,
            pet_manage::pet_add_actions,
            pet_manage::delete_imported_pet,
            pet_manage::pet_reset_overlay,
            runtime::runtime_status,
            api::pet_receipt,
            backup::backup_export,
            backup::backup_restore,
            backup::privacy_clear,
            chat_commands::ai_rollback,
            chat_commands::ai_context_preview,
            backup::backup_previous,
            bootstrap::bootstrap_status,
            bootstrap::bootstrap_start,
            bootstrap::bootstrap_offline,
            bootstrap::bootstrap_cancel,
            bootstrap::bootstrap_enter,
            bootstrap::bootstrap_open,
            memory::memory_list,
            memory::memory_search,
            memory::memory_add,
            memory::memory_delete,
            memory::memory_clear
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                // 桌宠不需要 Dock 图标和菜单栏；设置/记录窗口仍可正常获得焦点。
                let _ = app
                    .handle()
                    .set_activation_policy(tauri::ActivationPolicy::Accessory);
                for label in ["pet", "pet-2", "pet-3"] {
                    if let Some(window) = app.get_webview_window(label) {
                        let _ = window.set_visible_on_all_workspaces(true);
                    }
                }
            }
            let window = app
                .get_webview_window("pet")
                .ok_or("pet window not found in tauri config")?;
            // Linux 上 appindicator 不一定存在；没有托盘时仍可从宠物右键菜单退出。
            if let Err(error) = build_tray(app) {
                eprintln!("[deskling] 托盘图标不可用：{error}");
            }
            api::start(app.handle().clone());
            // 设置/记录窗口是预创建的；点关闭只隐藏，不销毁，下次还能直接 show。
            for label in ["settings", "history"] {
                if let Some(win) = app.get_webview_window(label) {
                    let handle = win.clone();
                    win.on_window_event(move |event| {
                        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                            api.prevent_close();
                            let _ = handle.hide();
                        }
                    });
                }
            }
            // 首启引导：宠物素材还没就绪时不放走窗口；就绪后关闭窗口等于直接进入。
            if let Some(win) = app.get_webview_window("setup") {
                let handle = win.clone();
                win.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let app = handle.app_handle();
                        if bootstrap::status(app).pet_ready {
                            bootstrap::show_pet(app);
                        }
                    }
                });
            }
            initial_anchor(&window)?;
            // Linux 等窗口 show 后由 pointer loop 设置；隐藏时调用会让 Tao abort。
            #[cfg(not(target_os = "linux"))]
            let _ = window.set_ignore_cursor_events(true);
            let bootstrap_status = bootstrap::status(app.handle());
            if bootstrap_status.pet_ready {
                window.show()?;
            } else if let Err(error) = bootstrap::open_setup(app.handle()) {
                // 没有 setup 窗口时至少让宠物窗可见，错误会显示在气泡里。
                eprintln!("[bootstrap] 无法打开首启窗口：{error}");
                window.show()?;
            }
            for label in ["pet", "pet-2", "pet-3"] {
                if let Some(extra) = app.get_webview_window(label) {
                    if label != "pet" {
                        let _ = extra.hide();
                    }
                    initial_anchor(&extra)?;
                    #[cfg(not(target_os = "linux"))]
                    let _ = extra.set_ignore_cursor_events(true);
                    spawn_pointer_loop(extra.clone(), app.handle().clone());
                }
            }
            // 内置路由随应用启动；首次会建库、播种 25 个模型和 keyless 提供方。
            // Node 由首启引导下载，缺少时等下载完成再启动 sidecar。
            if freellmapi::vendor_ready(app.handle())
                && (runtime::node_binary(app.handle()).is_some()
                    || runtime::system_node().is_some())
            {
                freellmapi::start(app.handle().clone());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Deskling");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            freellmapi::stop(&app.state::<FreellmapiState>());
            voice::shutdown(&app.state::<voice::VoiceState>());
            app.state::<AppState>()
                .running
                .store(false, Ordering::Relaxed);
        }
    });
}
