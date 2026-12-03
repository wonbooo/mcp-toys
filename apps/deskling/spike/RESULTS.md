# Tauri 手感 spike · 实测结果

日期：2026-11-26  
环境：Windows 11 Pro 10.0.26300 / 1920×1080 @100% / WebView2 158.0.4370.33 / Tauri 2.12.7 / Rust 1.98.1 / Bun 1.4.2

## 结论：GO

| 验证点 | 结果 | 证据 |
| --- | --- | --- |
| 透明 WebView2 | ✅ 通过 | 白底截图中窗口矩形不可见，宠物与面板直接浮在白底上 |
| VP9-alpha 解码 | ✅ 通过 | canvas 探针：角 α=1（已知 1/255），身体 α=255，edgeMax=1 |
| 矩形命中 + 点击穿透 | ✅ 通过 | 透明区点击落到 Feishu；宠物命中区点击落到 deskling-spike，probe 记录 `click` |
| 60fps 窗口移动 | ✅ 通过（有代价） | 584 帧 / 10s = 58.4fps，页面 60fps，rAF p95 16.8ms |
| 托盘 | ✅ 构建通过 | setup 里 tray build 成功（失败会直接导致启动失败）；图标可能收在溢出区 |

## 关键数字

- 窗口：`580,196 · 760×640 · scale 1.00`
- WebView2：Chrome 158 / Edg 158
- 视频：640×360，4.917s，readyState 4
- alpha：corner `[0,0,0,1]`，body `[245,223,213,255]`，edgeMax 1
- IPC 移动：584 帧，RTT avg **8.09ms** / max 40.70ms，rAF p95 **16.8ms** / max 50ms，页面 **60.01fps**
- Rust `set_position`：p95 **6.88ms** / max 21.26ms
- 自动测试：启动 30s 后执行，10s 正弦路径，结束后回原位

## 怎么读这些数字

- **alpha 角=1 不是失败**。这是 dsh-pet 已知的 VP9 alpha 问题（透明背景实际是 1/255），不是 0。正式引擎要加同样的 1/255 修正滤镜（`feComponentTransfer` intercept=-0.0039），否则浅色背景上会有一层淡灰。
- **穿透是真的穿透**。在 (590,826) 点击，前台变成 Feishu（下层应用）；在 (960,697) 点击，前台变成 deskling-spike，`probe.log` 记录 `click`，说明命中区正常。
- **`set_position` p95 6.88ms 是主要成本**。760×640 的透明窗比真实宠物窗大；真实窗（~500×400）应更快。若实机手感仍抖，备选是“大窗 + CSS transform”，窗口不逐帧移动。
- **多屏 DPI 未测**。跨 100%/150%、`WM_DPICHANGED`、任务栏/全屏应用是下一轮风险。
- 截图里宠物左上的红色 X 是测试素材（工作状态动画）的一部分，不是 UI 问题；GIF 第 28–37 帧有红色像素。

## 原始 probe

```json
{"tag":"boot","tauri":true,"ua":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0","dpr":1,"screen":[1920,1080],"inner":[760,640],"video":{"w":640,"h":360,"duration":4.917,"readyState":4},"alpha":{"w":640,"h":360,"corner":[0,0,0,1],"body":[245,223,213,255],"edgeMax":1,"ok":true}}
{"tag":"ipc-move","frames":584,"seconds":10,"rttAvgMs":8.088527397801206,"rttMaxMs":40.69999998807907,"rafDtP95Ms":16.80000000000291,"rafDtMaxMs":50,"rustSetPosP95Us":6881,"rustSetPosMaxUs":21258,"pageFps":60}
{"tag":"click","clicks":1,"dpr":1,"inner":[760,640]}
```

## 复现

```powershell
cd C:\WS\deskling\spike
bun install
bunx tauri dev
```

窗口启动 30s 后自动跑一次 10s IPC 移动；也可以点面板上的「IPC 移动 10s」「跟随光标」。结果写到 `src-tauri/probe.log`，同时打印到 `dev.log`。

透明检查：先起一个全屏白底，再截图；窗口矩形应不可见。

```powershell
# 白底（另开一个终端）
powershell -NoProfile -Command 'Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $f=New-Object System.Windows.Forms.Form; $f.FormBorderStyle="None"; $f.WindowState="Maximized"; $f.BackColor=[System.Drawing.Color]::White; $f.ShowInTaskbar=$false; $t=New-Object System.Windows.Forms.Timer; $t.Interval=40000; $t.Add_Tick({$f.Close()}); $t.Start(); [System.Windows.Forms.Application]::Run($f)'
```

截图后看宠物/面板四周是否直接是白色。

## 下一步

1. 给舞台加 1/255 alpha 修正滤镜。
2. 真实 150% 已验证；剩跨物理屏（第二块显示器）测试，以及缩放变化后的窗口重锚定。
3. 把窗口缩到真实宠物尺寸（~500×400）重测移动；如果 p95 仍 > 8ms，再考虑“大窗 + CSS transform”。
4. 合并到正式架构：`DesktopBridge`（Tauri 实现）+ 本地 HTTP 服务 + A/B 视频状态机 + 物理。

## 多屏 / DPI（2026-11-26 补测）

本机只有一块显示器：`\\.\DISPLAY1`，1920×1080 @100%（工作区 1920×1032）。没有第二块屏，因此用 **WebView2 zoom + 窗口物理尺寸** 模拟“换到 150% 屏”：

- 窗口 1140×960（= 760×640 × 1.5），`set_zoom(1.5)`；
- CSS 视口仍是 760×640，`devicePixelRatio = 1.5`，OS `scale_factor = 1`；
- 命中换算改用 WebView 报的 DPR，不再用 OS scale。

### 结果

| 检查 | 结果 |
| --- | --- |
| 窗口物理 / CSS 一致 | 1140×960 physical，inner 760×640 CSS；1140 / 1.5 = 760 ✅ |
| 几何 | origin (100,50)，dpr 1.5，os_scale 1；宠物命中区 (454,640,432,324) = CSS (236,393,288,216) × 1.5 + origin ✅ |
| 穿透切换 | 1.5 下窗口被 IPC 移动时，固定光标 (960,697) 的 `ignore` 按矩形在 true/false 间正确切换 ✅ |
| 移动性能 | 601 帧 / 10s，RTT 均 7.43ms / 峰 14.6ms，set_position p95 5.08ms，页面 60fps ✅ |
| 还原 | 回到 dpr 1 / 760×640，几何复位 ✅ |

关键 probe：

```json
{"tag":"sim-dpi","scale":1.5,"outer":[1140,960],"dpr":1.5,"inner":[760,640],"geo":{"origin_x":100,"origin_y":50,"dpr":1.5,"os_scale":1,"inner_w":1140,"inner_h":960,"rects":[{"x":454,"y":640,"w":432,"h":324},{"x":124,"y":74,"w":495,"h":684}]},"diag":{"win_x":100,"win_y":50,"win_w":1140,"win_h":960,"inner_w":1140,"inner_h":960,"scale":1,"view_dpr":1.5,"cursor_x":960,"cursor_y":697,"ignoring":true,"follow":false}}
{"tag":"ipc-move","frames":601,"seconds":10,"rttAvgMs":7.431281197834729,"rttMaxMs":14.599999994039536,"rafDtP95Ms":16.80000000000291,"rafDtMaxMs":16.900000000001455,"rustSetPosP95Us":5082,"rustSetPosMaxUs":7587,"pageFps":60}
{"tag":"restore-dpi","dpr":1,"inner":[760,640],"geo":{"origin_x":100,"origin_y":50,"dpr":1,"os_scale":1,"inner_w":760,"inner_h":640,"rects":[{"x":336,"y":443,"w":288,"h":216},{"x":116,"y":66,"w":330,"h":532}]}}
```

### 真实 150%（系统缩放，2026-11-26 补测）

用 Settings 的缩放下拉（AutomationId `SystemSettings_Display_Scaling_ItemSizeOverride_ComboBox`）把系统缩放从 100% 改到 150%，DPI 96→144，**无需注销，立即生效**。

- 窗口在 `WM_DPICHANGED` 后：760×640 → 1140×960，位置 (580,196) → (580,48)（Windows 建议矩形把它上移，避免底部越出工作区）。
- `dpr-change`：1 → 1.5，`view_dpr` 1.5。
- 几何：origin (580,48)，dpr 1.5，os_scale 1.5，inner 1140×960；宠物命中区 (934,638,432,324) = CSS (236,393,288,216) × 1.5 + origin；面板 (604,72,495,685)。
- 实际点击：宠物中心 (1150,800) → 前台 deskling-spike，probe 记录 `click` + `dpr:1.5`；透明区 (595,900) → 前台 Settings（ApplicationFrameHost），穿透成功。
- 150% 下的 4s 移动：241 帧（60.25fps），RTT 均 8.53ms / 峰 16ms，`set_position` p95 6.35ms，页面 60fps。
- 还原 100%：DPI 96，窗口回 760×640 @ (580,196)，dpr 1，几何复位。

原始：

```json
{"tag":"dpr-change","dpr":1.5,"inner":[760,640],"view_dpr":1.5}
{"tag":"periodic","dpr":1.5,"inner":[760,640],"diag":{"win_x":580,"win_y":48,"win_w":1140,"win_h":960,"inner_w":1140,"inner_h":960,"scale":1.5,"view_dpr":1.5,"cursor_x":960,"cursor_y":540,"ignoring":false,"follow":false},"geo":{"origin_x":580,"origin_y":48,"dpr":1.5,"os_scale":1.5,"inner_w":1140,"inner_h":960,"rects":[{"x":934,"y":638,"w":432,"h":324},{"x":604,"y":72,"w":495,"h":685}]}}
{"tag":"click","clicks":1,"dpr":1.5,"inner":[760,640]}
{"tag":"ipc-move","frames":241,"seconds":4,"dpr":1.5,"rttAvgMs":8.534024895845112,"rttMaxMs":16,"rafDtP95Ms":16.79999999998836,"rafDtMaxMs":16.899999999965075,"rustSetPosP95Us":6347,"rustSetPosMaxUs":9259,"pageFps":60}
{"tag":"dpr-change","dpr":1,"inner":[760,640],"view_dpr":1}
```

### 限制

- **跨物理屏仍未测**（本机只有一块屏）；真正的“拖到另一块 150% 屏”还需要第二块显示器。
- DPI 变化后窗口位置被 Windows 建议矩形上移（y 196→48）。正式引擎应在 `ScaleFactorChanged` 后按配置角落 / 逻辑位置重新锚定，否则宠物会在缩放变化时跳一下。
- 结论：真实 `WM_DPICHANGED` 路径已验证；正式引擎用 WebView 上报的 DPR 做命中换算，并在缩放变化后重排窗口。

