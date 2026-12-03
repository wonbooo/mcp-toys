# Deskling · Tauri 手感 spike

这是 Deskling 的第 0 周 go/no-go 原型，只验证“Tauri 2 + WebView2 能不能做出 dsh-pet 那种桌面宠物手感”。不是产品代码，验证完就可以丢。

**实测结论：GO。** 透明窗、VP9-alpha、点击穿透、60fps 移动都过了；原始数字与截图见 [RESULTS.md](RESULTS.md)。

## 验什么

| # | 验证点 | 通过标准 |
| - | --- | --- |
| 1 | 透明 WebView2 窗口 | 窗口矩形内、宠物/面板之外能直接看到桌面，没有黑底/白底/灰边 |
| 2 | VP9-alpha 视频 | 页面里的 canvas 探针读到：四角 α≈0、身体 α≈255 |
| 3 | 逐像素点击穿透 | 宠物/面板可点；其余区域点击落到下层应用 |
| 4 | 60fps 窗口移动 | “IPC 移动 10s” 的 RTT、rAF p95 可接受（见 probe.log） |
| 5 | 托盘 | 托盘图标可显示/隐藏窗口、停止跟随、退出 |

## 运行

前置：Rust MSVC 工具链、VS 2022 Build Tools、WebView2 Runtime（Win11 自带）、Bun。

```powershell
cd C:\WS\deskling\spike
bun install
bunx tauri dev
```

首次会下载并编译 Tauri 依赖，几分钟起步。窗口默认居中，透明、无边框、置顶、不进任务栏。

## 怎么看

- 点「棋盘格」：宠物周围应露出棋盘格，而不是一块黑/白矩形。
- 点「命中区」：显示 Rust 侧使用的交互矩形（虚线）。
- 把鼠标移到宠物上：面板「穿透」变成「可交互」；移开变回「穿透中」。
- 点「IPC 移动 10s」：窗口走正弦路径，结束后把统计写进 `src-tauri/probe.log`。
- 点「跟随光标」：窗口以 12%/16ms 的插值追光标；把光标移到面板或宠物上会停住，方便点按钮。托盘右键也有「停止跟随」。
- 托盘右键：显示/隐藏/停止跟随/退出。

## 探针

前端会把关键结果同时写到 stdout 和 `src-tauri/probe.log`（JSON Lines）：

- `boot`：UA、DPR、屏幕/视口尺寸、视频尺寸、alpha 探针（corner/body/edgeMax/ok）
- `ignore`：每次穿透状态切换（光标、窗口矩形、缩放）
- `ipc-move`：帧数、IPC RTT 均值/峰值、rAF 间隔 p95/峰值、Rust `set_position` 耗时
- `click` / `follow` / `ui`：交互记录

`src-tauri/probe.log` 每次启动追加；跑之前可以先删掉。

## 已知边界

- 测试视频 `public/pet.webm` 不进 git：从 `C:\WS\dsh-pet\dsh-pet\assets\webm\` 复制任意一段过来，或放自己的 640×360 VP9-alpha webm。
- 当前这段来自 dsh-pet 仓库，**CC BY-NC-SA 4.0，仅本地验证用，不随 Deskling 发布**。
- `window.show()` 可能抢一次焦点；正式版要用 `SW_SHOWNOACTIVATE`（或只在托盘点击后显示）。
- 命中区目前是矩形，不是按视频 alpha 逐像素判定；正式版用固定的身体命中盒就够了。
- 只验证当前单屏/当前 DPI；跨 100%/150% 多屏、`WM_DPICHANGED`、任务栏/全屏应用还需要单独测。
- 这不是最终架构：验证通过后，真实宠物引擎会按 `DesktopBridge` 抽象重写，Tauri 只是其中一种壳。
