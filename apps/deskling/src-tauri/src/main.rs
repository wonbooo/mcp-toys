#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // 原生 Wayland 不允许应用读取全局指针、也不允许任意定位窗口；
    // 有 XWayland 时优先走 X11，才能保留命中穿透、拖拽甩抛和漫游。
    #[cfg(target_os = "linux")]
    {
        let wayland = std::env::var("XDG_SESSION_TYPE")
            .map(|value| value.eq_ignore_ascii_case("wayland"))
            .unwrap_or(false);
        if wayland
            && std::env::var_os("GDK_BACKEND").is_none()
            && std::env::var_os("DISPLAY").is_some()
        {
            std::env::set_var("GDK_BACKEND", "x11");
        }
    }
    deskling_lib::run()
}
