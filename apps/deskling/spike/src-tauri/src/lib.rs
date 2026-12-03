//! Deskling Tauri spike.
//!
//! 目标只有四个，全部围绕“能不能做”的验证：
//! 1. 透明 WebView2 窗口 + VP9-alpha 视频（窗口透明 vs 视频解码 alpha 是两件事，都要验）；
//! 2. 逐像素点击穿透：Rust 侧轮询光标，只有交互矩形内才接收鼠标；
//! 3. 60fps 窗口移动：JS -> IPC -> set_position 的往返与抖动；
//! 4. 托盘与退出。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, RunEvent, State, WebviewWindow,
};

/// 交互矩形：CSS 像素，相对 webview 视口左上角。
#[derive(Clone, Serialize, Deserialize)]
struct RectCss {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

struct SpikeState {
    rects: Mutex<Vec<RectCss>>,
    /// WebView 自己报的 devicePixelRatio。窗口缩到别的 DPI / 被 zoom 时以它为准，
    /// 不能用 OS 的 scale_factor 代替：两者在 WebView2 zoom 下会分叉。
    view_dpr: Mutex<f64>,
    ignoring: AtomicBool,
    follow: AtomicBool,
    running: AtomicBool,
}

impl Default for SpikeState {
    fn default() -> Self {
        Self {
            rects: Mutex::new(Vec::new()),
            view_dpr: Mutex::new(1.0),
            ignoring: AtomicBool::new(false),
            follow: AtomicBool::new(false),
            running: AtomicBool::new(true),
        }
    }
}

#[derive(Serialize)]
struct Diag {
    win_x: i32,
    win_y: i32,
    win_w: u32,
    win_h: u32,
    inner_w: u32,
    inner_h: u32,
    scale: f64,
    view_dpr: f64,
    cursor_x: i32,
    cursor_y: i32,
    ignoring: bool,
    follow: bool,
}

#[derive(Serialize)]
struct MonitorInfo {
    name: String,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    work_x: i32,
    work_y: i32,
    work_w: u32,
    work_h: u32,
    scale: f64,
    primary: bool,
}

#[derive(Serialize)]
struct ScreenRect {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

#[derive(Serialize)]
struct Geometry {
    origin_x: i32,
    origin_y: i32,
    dpr: f64,
    os_scale: f64,
    inner_w: u32,
    inner_h: u32,
    rects: Vec<ScreenRect>,
}

#[tauri::command]
fn set_interactive_rects(state: State<'_, SpikeState>, rects: Vec<RectCss>) {
    if let Ok(mut guard) = state.rects.lock() {
        *guard = rects;
    }
}

#[tauri::command]
fn get_window_origin(window: WebviewWindow) -> Result<(i32, i32), String> {
    let p = window.inner_position().map_err(|e| e.to_string())?;
    Ok((p.x, p.y))
}

/// JS 传 CSS 屏幕坐标，这里按 WebView 自己报的 DPR 换成物理像素再移动窗口。
/// 返回 set_position 本身的耗时（微秒），用来区分 IPC 开销和窗口移动开销。
#[tauri::command]
fn set_window_pos_css(
    window: WebviewWindow,
    state: State<'_, SpikeState>,
    x: f64,
    y: f64,
) -> Result<u64, String> {
    let dpr = state.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    let pos = PhysicalPosition::new((x * dpr).round() as i32, (y * dpr).round() as i32);
    let started = Instant::now();
    window.set_position(pos).map_err(|e| e.to_string())?;
    Ok(started.elapsed().as_micros() as u64)
}

#[tauri::command]
fn set_view_metrics(state: State<'_, SpikeState>, dpr: f64) {
    if dpr.is_finite() && dpr > 0.1 && dpr < 8.0 {
        if let Ok(mut guard) = state.view_dpr.lock() {
            *guard = dpr;
        }
    }
}

#[tauri::command]
fn set_webview_zoom(window: WebviewWindow, scale: f64) -> Result<(), String> {
    window.set_zoom(scale).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_window_size_logical(window: WebviewWindow, w: f64, h: f64) -> Result<(), String> {
    window
        .set_size(LogicalSize::new(w, h))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_window_size_physical(window: WebviewWindow, w: u32, h: u32) -> Result<(), String> {
    window
        .set_size(PhysicalSize::new(w, h))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_window_pos_physical(window: WebviewWindow, x: i32, y: i32) -> Result<(), String> {
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_monitors(window: WebviewWindow) -> Result<Vec<MonitorInfo>, String> {
    let monitors = window.available_monitors().map_err(|e| e.to_string())?;
    let primary = window.primary_monitor().ok().flatten();
    let mut out = Vec::with_capacity(monitors.len());
    for m in monitors {
        let p = m.position();
        let s = m.size();
        let wa = m.work_area();
        let is_primary = primary
            .as_ref()
            .map(|pm| pm.position() == p && pm.size() == s)
            .unwrap_or(false);
        out.push(MonitorInfo {
            name: m.name().cloned().unwrap_or_default(),
            x: p.x,
            y: p.y,
            w: s.width,
            h: s.height,
            work_x: wa.position.x,
            work_y: wa.position.y,
            work_w: wa.size.width,
            work_h: wa.size.height,
            scale: m.scale_factor(),
            primary: is_primary,
        });
    }
    Ok(out)
}

/// 当前交互矩形换算成屏幕物理坐标：用来和点击/光标坐标对照，验证 DPI/zoom 下的命中数学。
#[tauri::command]
fn get_geometry(window: WebviewWindow, state: State<'_, SpikeState>) -> Result<Geometry, String> {
    let origin = window.inner_position().map_err(|e| e.to_string())?;
    let inner = window.inner_size().map_err(|e| e.to_string())?;
    let dpr = state.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    let os_scale = window.scale_factor().map_err(|e| e.to_string())?;
    let rects = state
        .rects
        .lock()
        .map(|g| {
            g.iter()
                .map(|r| ScreenRect {
                    x: origin.x + (r.x * dpr).round() as i32,
                    y: origin.y + (r.y * dpr).round() as i32,
                    w: (r.w * dpr).round() as i32,
                    h: (r.h * dpr).round() as i32,
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(Geometry {
        origin_x: origin.x,
        origin_y: origin.y,
        dpr,
        os_scale,
        inner_w: inner.width,
        inner_h: inner.height,
        rects,
    })
}

#[tauri::command]
fn set_follow(state: State<'_, SpikeState>, enabled: bool) {
    state.follow.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn get_diag(window: WebviewWindow, state: State<'_, SpikeState>) -> Result<Diag, String> {
    let p = window.inner_position().map_err(|e| e.to_string())?;
    let s = window.outer_size().map_err(|e| e.to_string())?;
    let inner = window.inner_size().map_err(|e| e.to_string())?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let view_dpr = state.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    let cursor = window
        .cursor_position()
        .unwrap_or(PhysicalPosition::new(0.0, 0.0));
    Ok(Diag {
        win_x: p.x,
        win_y: p.y,
        win_w: s.width,
        win_h: s.height,
        inner_w: inner.width,
        inner_h: inner.height,
        scale,
        view_dpr,
        cursor_x: cursor.x.round() as i32,
        cursor_y: cursor.y.round() as i32,
        ignoring: state.ignoring.load(Ordering::Relaxed),
        follow: state.follow.load(Ordering::Relaxed),
    })
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// 前端探针写文件 + stdout：没有控制台时也能从 src-tauri/probe.log 读到结果。
#[tauri::command]
fn report_probe(line: String) {
    println!("[PROBE] {line}");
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

fn any_hit(rects: &[RectCss], cursor: (i32, i32), origin: (i32, i32), scale: f64) -> bool {
    let (cx, cy) = cursor;
    rects.iter().any(|r| {
        let x0 = origin.0 + (r.x * scale).round() as i32;
        let y0 = origin.1 + (r.y * scale).round() as i32;
        let x1 = x0 + (r.w * scale).round() as i32;
        let y1 = y0 + (r.h * scale).round() as i32;
        cx >= x0 && cx < x1 && cy >= y0 && cy < y1
    })
}

/// 16ms 轮询光标：
/// - 进入任一交互矩形 -> `set_ignore_cursor_events(false)`，让 WebView 收鼠标；
/// - 离开 -> `true`，整窗穿透。
/// 跟随模式只在交互区外移动窗口，避免窗口追着光标导致按钮点不到。
fn spawn_pointer_loop(window: WebviewWindow, app: AppHandle) {
    std::thread::spawn(move || {
        let mut last_inside: Option<bool> = None;
        loop {
            let state = app.state::<SpikeState>();
            if !state.running.load(Ordering::Relaxed) {
                break;
            }
            // 命中数学以 WebView 报的 DPR 为准，与窗口所在屏的 OS scale 解耦。
            let dpr = state.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
            let origin = window
                .inner_position()
                .or_else(|_| window.outer_position())
                .unwrap_or(PhysicalPosition::new(0, 0));
            let cursor = window
                .cursor_position()
                .map(|p| (p.x.round() as i32, p.y.round() as i32))
                .unwrap_or((0, 0));
            let rects = state.rects.lock().map(|g| (*g).clone()).unwrap_or_default();
            let inside = any_hit(&rects, cursor, (origin.x, origin.y), dpr);
            if last_inside != Some(inside) {
                let _ = window.set_ignore_cursor_events(!inside);
                state.ignoring.store(!inside, Ordering::Relaxed);
                last_inside = Some(inside);
            }
            if state.follow.load(Ordering::Relaxed) && !inside {
                if let (Ok(size), Ok(cur)) = (window.outer_size(), window.outer_position()) {
                    let tx = cursor.0 - size.width as i32 / 2;
                    let ty = cursor.1 - size.height as i32 / 2;
                    let nx = cur.x + ((tx - cur.x) as f64 * 0.12).round() as i32;
                    let ny = cur.y + ((ty - cur.y) as f64 * 0.12).round() as i32;
                    if nx != cur.x || ny != cur.y {
                        let _ = window.set_position(PhysicalPosition::new(nx, ny));
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(16));
        }
    });
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "显示窗口", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "隐藏窗口", true, None::<&str>)?;
    let follow_off = MenuItem::with_id(app, "follow_off", "停止跟随", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &hide, &follow_off, &quit])?;
    let mut builder = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => {
                if let Some(win) = app.get_webview_window("pet") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            "hide" => {
                if let Some(win) = app.get_webview_window("pet") {
                    let _ = win.hide();
                }
            }
            "follow_off" => {
                app.state::<SpikeState>()
                    .follow
                    .store(false, Ordering::Relaxed);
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
        .manage(SpikeState::default())
        .invoke_handler(tauri::generate_handler![
            set_interactive_rects,
            get_window_origin,
            set_window_pos_css,
            set_view_metrics,
            set_webview_zoom,
            set_window_size_logical,
            set_window_size_physical,
            set_window_pos_physical,
            list_monitors,
            get_geometry,
            set_follow,
            get_diag,
            quit_app,
            report_probe
        ])
        .setup(|app| {
            let window = app
                .get_webview_window("pet")
                .ok_or("pet window not found in tauri config")?;
            build_tray(app)?;
            let _ = window.set_ignore_cursor_events(true);
            window.show()?;
            spawn_pointer_loop(window.clone(), app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Deskling spike");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<SpikeState>()
                .running
                .store(false, Ordering::Relaxed);
        }
    });
}
