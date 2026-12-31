use super::*;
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
pub(crate) struct DesktopGeometry {
    monitors: Vec<MonitorInfo>,
    work_x: i32,
    work_y: i32,
    work_w: u32,
    work_h: u32,
    scale: f64,
    view_dpr: f64,
    cursor_x: i32,
    cursor_y: i32,
    win_x: i32,
    win_y: i32,
    win_w: u32,
    win_h: u32,
}

#[tauri::command]
pub(crate) fn set_interactive_rects(
    window: WebviewWindow,
    state: State<'_, AppState>,
    rects: Vec<RectCss>,
) {
    let runtime = state.runtime(window.label());
    if let Ok(mut guard) = runtime.rects.lock() {
        *guard = rects;
    };
}

#[tauri::command]
pub(crate) fn set_view_metrics(window: WebviewWindow, state: State<'_, AppState>, dpr: f64) {
    if dpr.is_finite() && dpr > 0.1 && dpr < 8.0 {
        let runtime = state.runtime(window.label());
        if let Ok(mut guard) = runtime.view_dpr.lock() {
            *guard = dpr;
        };
    };
}

/// 窗口左上角（CSS 屏幕坐标）。拖拽和抛掷都按 CSS 坐标算，跨 DPI 不用改逻辑。
#[tauri::command]
pub(crate) fn get_window_position_css(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<(f64, f64), String> {
    let runtime = state.runtime(window.label());
    let dpr = runtime.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    let p = window.inner_position().map_err(|e| e.to_string())?;
    Ok((p.x as f64 / dpr, p.y as f64 / dpr))
}

#[tauri::command]
pub(crate) fn move_window_css(
    window: WebviewWindow,
    state: State<'_, AppState>,
    x: f64,
    y: f64,
) -> Result<(), String> {
    let runtime = state.runtime(window.label());
    let dpr = runtime.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    window
        .set_position(PhysicalPosition::new(
            (x * dpr).round() as i32,
            (y * dpr).round() as i32,
        ))
        .map_err(|e| e.to_string())
}

/// 逻辑尺寸：DPI 变化时重设一次，窗口物理尺寸会跟着缩放，CSS 视口保持不变。
#[tauri::command]
pub(crate) fn set_window_size_css(window: WebviewWindow, w: f64, h: f64) -> Result<(), String> {
    window
        .set_size(LogicalSize::new(w, h))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn get_desktop_geometry(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<DesktopGeometry, String> {
    let monitors = window.available_monitors().map_err(|e| e.to_string())?;
    let primary = window.primary_monitor().ok().flatten();
    let current = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| primary.clone());

    let mut list = Vec::with_capacity(monitors.len());
    for m in monitors {
        let p = m.position();
        let s = m.size();
        let wa = m.work_area();
        let is_primary = primary
            .as_ref()
            .map(|pm| pm.position() == p && pm.size() == s)
            .unwrap_or(false);
        list.push(MonitorInfo {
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

    let (work_x, work_y, work_w, work_h, scale) = match current {
        Some(m) => {
            let wa = m.work_area();
            (
                wa.position.x,
                wa.position.y,
                wa.size.width,
                wa.size.height,
                m.scale_factor(),
            )
        }
        None => (0, 0, 0, 0, 1.0),
    };

    let runtime = state.runtime(window.label());
    let dpr = runtime.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    let win_pos = window.inner_position().map_err(|e| e.to_string())?;
    let win_size = window.inner_size().map_err(|e| e.to_string())?;
    let cursor = window
        .cursor_position()
        .unwrap_or(PhysicalPosition::new(0.0, 0.0));

    Ok(DesktopGeometry {
        monitors: list,
        work_x,
        work_y,
        work_w,
        work_h,
        scale,
        view_dpr: dpr,
        cursor_x: cursor.x.round() as i32,
        cursor_y: cursor.y.round() as i32,
        win_x: win_pos.x,
        win_y: win_pos.y,
        win_w: win_size.width,
        win_h: win_size.height,
    })
}
