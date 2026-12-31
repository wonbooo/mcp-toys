# Deskling

一只住在桌面上的小宠物。Tauri 2 + WebView2 / WKWebView / WebKitGTK，前端 **React 19 + TypeScript + Tailwind CSS 4**（Vite 8）。支持 Windows、macOS 和 Linux（X11 / XWayland），Windows 优先验证。

当前已经是一个能日常用的版本：透明置顶窗、逐像素点击穿透、A/B 视频动画链、拖拽甩抛/双击弹弓、气泡、右键菜单、睡觉/梦话、漫游、换装与多宠物、宠物互撞、AI 聊天（流式、图片、表情包、工具调用、用量、长期记忆）、Edge 在线语音与语音输入、可插拔语音 provider、独立设置页、待办、天气、行情（全球 / 股票 / 持仓 / 提醒）、系统资源、系统通知、本地 HTTP 控制接口，以及随应用启停的内置 FreeLLMAPI。

## 运行

需要 Bun、Rust，以及各平台的 Tauri 系统依赖：

- **Windows**：WebView2（安装版会自动处理）
- **macOS**：Xcode Command Line Tools（本地构建时也用它编译 HEVC 编码器）
- **Linux（Ubuntu / Debian）**：`libwebkit2gtk-4.1-dev`、`build-essential`、`curl`、`wget`、`file`、`libxdo-dev`、`libssl-dev`、`libayatana-appindicator3-dev`、`librsvg2-dev`、`patchelf`

```bash
bun install --frozen-lockfile
bun run --cwd apps/deskling prepare:desktop
bun run --cwd apps/deskling tauri dev
```

在仓库根目录执行上述命令。`bun run --cwd apps/deskling test:native` 可准备好依赖并运行原生库测试。

首次编译需要几分钟。窗口默认落在右下角，不进任务栏；托盘图标右键有显示/隐藏/退出。语音输入需要麦克风。开发版首次启动可按需下载宠物素材和运行时到应用数据目录，和安装版一致；macOS 还会在本机把动画转成 HEVC（不额外下载）。

Linux 会话如果是 Wayland 且存在 XWayland（`DISPLAY` 非空），应用会自动用 `GDK_BACKEND=x11` 启动，否则退化为原生 Wayland：宠物还能点，但透明区域会挡住鼠标，拖拽甩抛/漫游也不可靠。

## 构建安装包

```bash
cd apps/deskling
bun run installer
```

`installer` 会准备 `runtime/pipeline`、编译 release，再按当前平台打包：

- **Windows**：NSIS 安装包 `dist-installer/Deskling_0.1.0_x64-setup.exe`
- **macOS**：`src-tauri/target/release/bundle/macos/Deskling.app` 和 `bundle/dmg/*.dmg`
- **Linux**：`src-tauri/target/release/bundle/deb/*.deb` 和 `bundle/appimage/*.AppImage`

安装包只包含应用、voice / 素材管线，以及 macOS 的 HEVC 编码器，**不内置宠物素材、FreeLLMAPI 路由器和 Node/Bun/ffmpeg**。组件由应用按需在引导窗口里下载：

- 宠物素材包：从 GitHub Releases 读取 `manifest.json`，校验 sha256 后解压到应用数据目录的 `pets/lulu`
- macOS 透明动画：WKWebView 不支持 VP9-alpha WebM（透明区域会变黑），首启会用随包的 Swift 编码器（AVFoundation）把 `pets/lulu/anim/*.webm` 转成 `pets/lulu/anim-mac/*.mov`（HEVC-with-Alpha）；转换在本机完成，不需要额外下载
- FreeLLMAPI 路由器：从 npm 下载 `dsh-freellmapi@1.2.12` 的 tarball，校验 sha256 后解出 vendor（`server-dist` / `node_modules` / `client-dist`）到 `freellmapi/vendor-1.2.12`
- Node >= 22.13：系统有可用版本就用系统版本（PATH、Homebrew、nvm、`~/.bun` 等常见位置），否则下载 Node 22.13 官方包到 `runtime/node`
- Bun 1.4.2：系统有就用，否则下载便携 Bun 到 `runtime/bun`
- ffmpeg/ffprobe：系统有就用，否则 Windows 用 gyan.dev 构建，macOS/Linux 用 ffmpeg-static 的静态构建下载到 `runtime/ffmpeg`
- WebView2：仅 Windows，缺少时用随包 bootstrapper 自动安装

应用数据目录：Windows `%APPDATA%\com.deskling.app`，macOS `~/Library/Application Support/com.deskling.app`，Linux `~/.local/share/com.deskling.app`。

网络不可用时首次启动会提示下载失败，可以稍后重试；宠物素材没准备好之前不会进入主界面。FreeLLMAPI 下载失败时宠物仍可使用，AI 聊天会提示路由未就绪，可在「准备素材 / 运行环境」窗口重试。安装包没有 Apple 开发者证书：Windows 会提示 SmartScreen；macOS 构建用 ad-hoc 签名（未公证），首次打开需要在「系统设置 → 隐私与安全性」里点「仍要打开」，或先执行 `xattr -dr com.apple.quarantine /Applications/Deskling.app`；Linux AppImage 需要 `libfuse2`（或加 `--appimage-extract` 运行）。

### 平台差异

- **点击穿透 / 拖拽甩抛**：Windows 用 `GetCursorPos`，macOS 用 CoreGraphics，Linux 用 X11；原生 Wayland 没有全局指针，只能退化为整窗可交互。
- **语音输入**：Windows 有 Web Speech → System.Speech 离线兜底；macOS 只依赖 WebView 的 Web Speech；Linux 没有离线识别。
- **前台应用感知**：目前仅 Windows 实现，macOS/Linux 返回空。
- **凭据存储**：Windows 用 Credential Manager，macOS 用 Keychain，Linux 用 Secret Service（静态链接 libdbus，需要桌面密钥环服务）。
- **托盘**：Linux 需要 appindicator；没有托盘时仍可从宠物右键菜单退出。
- **ffmpeg 许可**：Windows 用 gyan.dev 构建，macOS/Linux 用 ffmpeg-static 的 GPL 静态构建；对外分发前请确认相关许可。

### 发布宠物素材

素材包放在公共仓库 `wonbooo/mcp-toys` 的 Releases 里。仓库不提交 `public/pets/lulu/`，发版前先把素材放回该目录（可从 `dist-assets/lulu-1.0.0.zip` 解压，或用素材管线重新生成）。发版时：

```powershell
cd apps/deskling
bun scripts/publish-assets.mjs 1.0.0
```

脚本会生成 `dist-assets/lulu-1.0.0.zip` 和 `manifest.json`（含 sha256/大小），并打印对应的 release tag（`pets-v1.0.0`）。到 GitHub 新建 release、上传这两个文件即可。清单里的 `url` 写的是相对文件名（`lulu-1.0.0.zip`），应用按清单所在目录解析，因此素材包和清单放在哪个仓库、哪个 Release 下都能对上；如果清单里是失效的绝对地址，应用还会尝试同一 Release 下的同名文件，下载后仍会校验 sha256。

> 发布脚本目前用 PowerShell 的 `Compress-Archive` 生成带 UTF-8 文件名标志的 zip，需要在 Windows 上运行（macOS/Linux 上可以手动用 Python 的 `zipfile` 打包）。

应用当前读取 `releases/download/pets-v1.0.0/manifest.json`。发布**新 tag** 的素材包时，需要同步修改 `src-tauri/src/bootstrap.rs` 里的 `MANIFEST_URL` 并重新打包；也可以在新机器上用 `DESKLING_ASSET_MANIFEST` 指向别的清单地址。仓库名不同时，发布用 `DESKLING_ASSETS_REPO` 指定。

> 内置 Lulu 的 109 个 webm 约 53MB，VP9-alpha 已经是压缩格式；实测整体 zip 约 53.9MB，再压缩没有收益。现在已经从安装包里拆出来作为首次启动下载的独立素材包。

## 当前能力

- **动画**：宠物包里的 `anim/*.webm`（VP9-alpha），A/B 双视频交叉淡入，按池随机续播；支持多套睡姿（素材镜像）。Windows/Linux 直接播 WebM，macOS 播首启生成的 `anim-mac/*.mov`（HEVC-with-Alpha）。内置 Lulu 首次启动下载到应用数据目录，自定义包放 `public/pets/<包>/anim/`。
- **素材管线**：`pipeline/` 把绿幕视频经「抠像 → 归一化 → 640×360 转码」变成播放资源，支持手工抠像覆盖与断点续跑；用法见 [`pipeline/README.md`](pipeline/README.md)。
- **交互**：左键点击回应；拖拽弹簧跟手，松手甩出，重力/反弹/摩擦/落地挤压；**双击后拖拽进入弹弓**，拉距决定力度、方向与拉向相反；飞行中再点中（接到）按速度与体型计分，弹出 `+N` 与速度/大小信息卡并爆一圈粒子，计分的那次不再播普通点击；右键菜单含动作子菜单（显示名可在 `pet.jsonc` 的 `animations.labels` 配，`menu.actions=false` 可隐藏，睡觉入口仍保留）；点击可播合成短音效。
- **工作状态联动**：聊天发送/工具调用/完成/出错时按宠物包 `animations.workStatus` 的六档索引播放思考、忙碌、整理、等待、成功、出错动画。
- **多宠物互撞**：每只窗口每 50ms 上报身体包围盒和速度到 Rust `PetRegistry`，各窗口读取快照做 AABB 碰撞，沿最小穿透轴弹开并推开窗口；可在设置里开振动。
- **本地控制接口** 默认关闭。按 [API 指南](API.md) 设置 `DESKLING_CONTROL_TOKEN` 并重启后，可在 `127.0.0.1:17340` 发送命令、查询回执。
- **手机传感器**：支持 DeviceOrientation/DeviceMotion 的浏览器里可开倾斜重力、摇一摇抛出、落地/碰撞振动；iOS 首次点宠物授权。桌面 Tauri 上不触发。
- **系统通知**：窗口失焦时，聊天完成与待办提醒走系统通知（Tauri notification 插件），设置里可关。
- **睡觉 / 梦话**：菜单里睡下/叫醒；多套睡姿随机或从「睡姿」子菜单指定；睡着后按间隔冒一句梦话。
- **漫游**：空闲 90–240 秒（可设置）在当前屏幕工作区内横向走两步；拖拽、开面板、睡觉时自动停下；菜单「走两步」可立即触发。
- **AI 聊天**：右键「对话」或按 T；OpenAI 兼容流式接口，可中止、朗读、发多图；默认走内置 FreeLLMAPI（Key 自动读取），也可以换 DeepSeek/OpenAI/本地服务；Key 存系统凭据管理器。
- **AI 聊天增强**：完整记录窗口（`760×720`，单条删除/按轮清理/清空）；token 用量（服务端有 usage 用真实值，否则按字数估算并标 ≈）；后续轮次可带历史图片；内置 6 张原创 SVG 表情包；AI 碎碎念；8 个本地工具（时间、天气、行情、系统资源、待办查询/新增/完成、动作）并带调用轨迹；**长期记忆**默认关闭。保存前可以编辑并确认，保存在 `memory.json`。在设置中可以搜索、单条删除或清空，关掉功能后保留已有数据。
- **语音**：Edge 在线角色音色（8 个中文音色）、语速、音量；长回复按句合成、预取下一句；自动碎碎念、待办提醒、聊天回复默认朗读（可在设置里逐项关）；失败自动回落系统语音。聊天里的 🎙 优先 Web Speech；Windows 失败时回落 System.Speech，macOS 依赖 WebView 的 Web Speech，Linux 没有离线识别。**provider 槽位**：设置页的来源列表由注册表生成，内置 edge/system，可用 `registerVoiceProvider` 追加自定义实现。
- **待办事项** 支持手动排序、按期排序、自然语言时间、提前提醒、到期提醒、稍后提醒、每日 / 每周 / 每月重复。多条到期合并提醒。
- **查询天气**：头顶浮层有「现在 / 逐小时 / 7 天 / 空气」四页；当前天气 + 体感/湿度/风速/降水、逐小时温湿度与降雨概率、7 天高低温、US AQI/PM2.5/PM10；降雨/大风/高低温/雷雨/空气提醒按预报推算。城市默认按出口 IP 粗定位（UAPI 优先，ip-api / ipwho.is + Open-Meteo 兜底），可填城市覆盖；环境也交给聊天和碎碎念。
- **行情**：右键「看行情」或按 `M` 打开浮层，分「全球 / 股票 / 持仓 / 提醒」四个页签。全球默认 `XAUUSD`，「＋ 添加自选」先列常用品种（黄金、白银、原油、美元指数、比特币、标普 500 等），支持中文/英文/代码搜索，biquote 5 秒轮询。股票默认贵州茅台，支持 A股、ETF、指数、港股、美股，热门名单 + 名称/代码/拼音搜索；腾讯报价优先、东财兜底，交易时段 5 秒、休市 60 秒。点股票行进入蜡烛 K 线（日/周/月/5分/15分/60分、成交量、MA5/MA10，缓存 10 分钟）。自选最多 12 个/只，可拖 `⋮⋮` 排序、按品种类型分组筛选、按涨幅/名称排序，最近搜索会记住。行情仅供参考，不含 Level-2 和交易所授权数据。
- **持仓 / 提醒**：持仓记录数量、成本价和币种，按实时报价算市值、当日盈亏和累计盈亏，USD/HKD 按 USDCNH/USDHKD 折人民币。提醒支持价格高于/低于、涨幅/跌幅达到阈值；命中时桌宠气泡 + 系统通知 + 朗读，条件解除后自动复位，休市不会误报。数据都存 `localStorage`（`deskling.positions` / `deskling.price.alerts`）。
- **行情资料**：设置 → 行情 可备份/导入自选、提醒和持仓 JSON；可选填本机 AKTools 地址（`pip install aktools` 后 `python -m aktools`），股票 K 线页的「资料」按钮会读取 `stock_individual_info_em`。Deskling 不内置 Python。
- **系统资源**：CPU、内存、GPU 占用与显存、网络上下行速率/累计；CPU/内存/网络每秒刷新，GPU 每 2 秒采样，磁盘列表 15 秒缓存。浮层关闭后停止轮询。
- **碎碎念**：空闲时按设置间隔（默认 90–240 秒）自动冒一句，结合待办/天气/时间段；可让 AI 生成（可设概率，失败回落配置台词）；自动念出来。
- **换装 / 宠物包**：`pet.jsonc` 支持 `outfits`（动画池/尺寸/贴图配饰）和 `assetPack`（多个宠物包共用素材）；默认包为 Lulu，首次启动下载到 `%APPDATA%\com.deskling.app\pets\lulu`，其他包可按同样结构自行添加。
- **导入宠物**：设置 → 宠物 → 导入新宠物，选择视频文件夹；自动按文件名分到待机/点击/拖拽/转身/移动/睡觉/工作状态，绿幕 mp4 会直接跑抠像→归一化→640×360 转码，生成 `pet.jsonc` 并存到应用数据目录，通过 Tauri asset 协议播放。原始视频导入需要 Bun 与 ffmpeg；macOS 导入完成后会再转一份 HEVC `.mov`（`anim-mac/`）。
- **宠物管理**：设置 → 宠物列出所有宠物包；导入的宠物可删除，默认 Lulu 和内置包不能删。选中宠物后可以增删动作：添加时选择 mp4/mov/webm 并指定待机/点击/拖拽/转身/移动/睡觉/工作状态/分类池；删除会从所有池移除，导入包/用户覆盖里已无引用的 webm 会一起删除。内置宠物的修改写入 `%APPDATA%\com.deskling.app\overlays\<pack>`，可一键恢复原版动作。macOS 上新增动作也会同时生成 `anim-mac/*.mov`。
- **多宠物**：设置页最多再加 2 只陪玩，各自一个透明窗口（pet-2 / pet-3），可独立选宠物包、换装、停靠角落和漫游；碎碎念/提醒/说梦话/前台感知只由主宠物负责，避免多只同时说话。
- **前台应用联动**：可选读取当前前台进程名，在切换到代码编辑器、浏览器、聊天软件等时给一句本地气泡；窗口标题默认不交给 AI，打开「允许把窗口标题交给 AI」后才作为聊天/碎碎念背景。
- **独立设置页**：`780×720` 独立窗口，分组：外观（字号）、宠物（包/换装/大小/位置/物理/动画池/漫游/梦话/前台）、语音、聊天、行为（人设/碎碎念间隔/记忆轮数/长期记忆/点击音效/系统通知/手机传感器）、模型服务、数据。保存写入 `settings.json`，宠物窗口即时重载。
- **内置 FreeLLMAPI**：按需从 npm 下载路由器 payload；之后应用启动时用随包/系统 Node 拉起，退出时结束；7 个 keyless 提供方免服务商 Key；设置 → 模型服务 只配置 Base URL / 模型 / Key。
- **穿透**：只有宠物身体命中区和打开的菜单/面板接收鼠标，其余透明区域点击穿透到下层应用。
- **DPI**：真实 150% 缩放下会重排窗口并重新锚定右下角（见 `spike/RESULTS.md`）。

## 目录

```
src/
  main.tsx            React 入口；按窗口 label 渲染 pet / settings / history
  App.tsx             宠物窗口：启动、桥、引擎挂载、快捷键、设置作用域
  bridge.ts           DesktopBridge：Tauri 实现 + 浏览器 mock
  config.ts           pet.jsonc 解析：宠物包、换装、动画池、梦话/漫游/音色
  engine/             动画、物理、宠物状态机（命令式，React 不重渲染）
    slingshot.ts      双击弹弓的拉距/力度/初速
    collision.ts      跨窗口 AABB 互撞纯计算
    sensors.ts        倾斜重力/摇一摇/振动
    work-status.ts    工作状态档位与索引
  pipeline/           素材管线：绿幕抠像 → 归一化 → 640×360 转码（Bun + ffmpeg）
    import.ts         从任意视频文件夹跑完整导入
  settings/           独立设置页、设置类型/合并、applySettings；PetImportDialog 导入向导、PetManagePanel 宠物/动作管理
  history/            完整聊天记录窗口
  voice/              Edge TTS 朗读 hook、STT hook（Web Speech → Windows SAPI）、provider 注册表
  foreground/         前台应用轮询与本地反应
  ui/
    Bubble.tsx        头顶气泡视图
    ContextMenu.tsx   右键菜单（含动作子菜单）
    ScorePopup.tsx    接住得分信息卡 + 粒子
    click-sound.ts    点击音效（Web Audio 合成）
    chat/             消息、类型、表情包解析
    panel/            DeskPanel（聊天）、TodoFloat / WeatherFloat / SystemFloat
      TodoView.tsx    待办表单/编辑/拖动排序/两段删除
      DuePicker.tsx   自绘到期日历
      WeatherView.tsx 当前/逐小时/7 天/空气质量
      SystemFloat.tsx CPU/内存/GPU/网络
      useMutter / useDreamTalk / useTodoReminders / useEnvironment / useSystemStats
  types.ts            待办/环境/资源共享类型
  index.css           Tailwind 入口 + 字号倍率 + 舞台/视频/命中 CSS
src-tauri/
  src/lib.rs          窗口、按窗口穿透轮询、托盘、多宠物窗口同步
  src/api.rs          本地 HTTP 控制接口（127.0.0.1:17340）
  src/pet_state.rs    宠物运动快照表（互撞 / /state）
  src/memory.rs       长期记忆 JSON 存储与关键词检索
  src/pet_import.rs   宠物导入：扫描文件夹、调用素材管线、写应用数据宠物包
  src/pet_manage.rs   宠物管理：动作增删、删除导入宠物、内置宠物用户覆盖
  src/ai.rs           OpenAI 兼容 SSE、工具调用循环、用量、聊天历史
  src/settings.rs     设置读写、范围收敛、广播
  src/voice.rs        Edge TTS sidecar：启停、缓存、data URL
  src/stt.rs          Windows System.Speech 离线识别
  src/foreground.rs   前台窗口进程名/标题（Win32）
  src/tools.rs        AI 本地工具定义与执行
  src/freellmapi.rs   内置 FreeLLMAPI sidecar
  src/runtime.rs      Node/Bun/ffmpeg/素材管线的查找与状态
  src/bootstrap.rs    首次启动下载：宠物素材、FreeLLMAPI、Node、Bun、ffmpeg
  src/todos.rs        版本化 todos.json、手动排序、AI 待办工具
  src/environment.rs  UAPI / IP 定位 / Open-Meteo 预报+空气质量/提醒
  src/system.rs       sysinfo CPU/内存/磁盘/网络 + GPU 采样线程
voice/                Edge TTS Node sidecar + Windows STT PowerShell 脚本
freellmapi/           仓库只保留 NOTICE.md；运行时 payload 按需从 npm 下载到应用数据目录
public/pets/          宠物包索引（Lulu 素材首次启动从 GitHub Releases 下载，仓库不存）
public/memes/         6 张原创 SVG 表情包 + 清单
scripts/mock-ai.mjs   本地 OpenAI 兼容 mock 服务
scripts/cdp/          经 WebView2 CDP 驱动真实 UI 的联调脚本
```

## 素材说明

`public/pets/` 只保留 `index.json`；默认宠物 Lulu 的 109 段透明动画不提交仓库，首次启动从 GitHub Releases 下载到 `%APPDATA%\com.deskling.app\pets\lulu`。macOS 会在同目录生成 `anim-mac/*.mov`（HEVC-with-Alpha），不会进入素材包发布流程。素材生产流程见 [`pipeline/README.md`](pipeline/README.md)，发布素材包用 `bun scripts/publish-assets.mjs`。`public/memes/` 的 SVG 是 Deskling 自己画的简单占位表情。

## 实机验证（2026-11-27，Windows 11）

> 以下 Windows 和 Linux 记录来自当时的版本。当前操作和数据位置见下方使用说明。当前版本的检查范围见[实施清单](../../docs/implementation-2026-12-24.md)。

以下 Windows 结果来自真机；Linux 已在 WSL2 中构建并跑通首启流程（见下一节），但还不是真实桌面环境；macOS 已通过 GitHub Actions 构建并在 M5 上启动，透明动画改用 HEVC-with-Alpha，需等这次构建后再做真机确认。

在 Windows 11、100% 缩放下经 WebView2 CDP / UI 实际操作验证：

- **多宠物**：设置页添加第 2 只 → pet-2 出现在左下角并与右下角主宠物同时显示；两只可分别选择宠物包、换装和位置；移除后窗口隐藏。
- **宠物包 / 换装**：主宠物切到另一宠物包（380px、带配饰）后窗口按新尺寸重锚；配饰 DOM 正确指向贴图。
- **设置页**：780×720 独立窗口，七个分组；字号 1.2× 保存后主宠物 `--font-scale=1.2`，宠物窗口即时重载；关闭只隐藏，菜单可再次打开。
- **语音**：设置页「试听」生成 `voice-cache/*.mp3` 并播放成功；聊天回复触发 `tts-start` / `tts-end`（晓伊音色）；语音 sidecar 用随包或系统 Node 启动。
- **语音输入**：聊天 🎙 先尝试 Web Speech，当前测试机没有麦克风时回落 Windows SAPI 并显示「没有找到可用的麦克风」，不阻断文字聊天。
- **AI 聊天 / 用量**：真实 FreeLLMAPI 回复带 `↑307 · ↓72 · 379 tokens`；流式停止、复制、朗读正常。
- **工具调用**：问「现在几点」→ 轨迹 `🔧 get_time` / `✓ get_time`，回复「现在是 9点44分喔～」；说「帮我记一条待办：明天下午三点开会」→ `add_todo` 工具写入 `todos.json`，`dueAt` 为明天 15:00。
- **表情包**：问「给我发个表情包，开心一点的」→ 模型回复末尾 `[图:开心]`，聊天里显示 320×320 的 `happy.svg`；表情标记不留在文本里。
- **AI 碎碎念**：概率 100% 时模型偶尔复述提示词，已被校验拒绝并回落到配置台词；`mutter-ai-error` 留痕，不把英文提示词念给用户。
- **完整记录**：`760×720` 窗口显示 8 条 / 4 轮；单条删除后 旧版 `chat.json` 从 10 条变 9 条，按轮删除后再减 2；图片与表情包重新加载正常。
- **待办编辑 / 拖动**：编辑「买牛奶」→「买牛奶和面包」落盘；把第一条拖到第三条后，`todos.json` 写入 order 0/1/2，列表顺序变为「写周报 / 给花浇水 / 买牛奶和面包」；「按到期排序」可清除手动顺序。
- **天气**：天气浮层显示当前（晴 18°C、湿度 85%、风速 15.5 km/h、降水 0 mm、AQI 122）+「逐小时 / 7 天 / 空气」四页；7 天预报实际显示 6 天日期与高低温、降雨概率；AQI 超标时出现「空气质量不太好」提醒；Open-Meteo 预报与空气接口均返回数据。
- **系统资源**：浮层显示 CPU 15%、内存 28.8/31.7 GB、GPU Intel UHD Graphics 730 20%、网络 ↓21 KB/s / ↑18 KB/s、累计 23.7/22.8 GB、运行 2 天 22 小时。
- **动作菜单**：右键「动作」展开 click-1 / click-2 / 待机 子菜单，点 click-1 触发 `chat-anim`；菜单超高时可滚动。
- **接住计分**：真实 Tauri 窗内甩出后用 CDP 派发接住点击 → 信息卡「+35 / 速度 3525 · 大小 460」+ 20 颗粒子，无普通点击气泡；原生窗口随抛掷左移 142 px，接住后停飞，测试后位置已还原。
- **待办提醒**：逾期/到点提醒仍按 60 秒一拍，气泡 15 秒；提醒会调用语音。
- **构建 / 测试**：`bun run build` 通过；`cargo test` 8 项通过（环境码表/WMO、城市改名、设置收敛、待办排序、手动顺序、AQI/提醒）。

## Linux 验证（2026-12-03，WSL2 Ubuntu 26.04 / WSLg）

没有 Linux 真机，改用 WSL2 的完整 Linux 用户态构建和运行，能覆盖编译、打包、首启下载、桌面窗口和本地 API；WSLg 下的透明/合成窗口无法截图，穿透、托盘、Secret Service 仍需真机确认。

- **构建**：安装 Tauri 的 Linux 依赖（`libwebkit2gtk-4.1-dev`、`libgtk-3-dev`、`libayatana-appindicator3-dev`、`librsvg2-dev`、`patchelf` 等）+ Rust + Bun 1.4.2，`bun run installer` 成功产出 `.deb`（18.77 MiB）和 `.AppImage`（109.45 MiB）。
- **首次启动**：干净的 `HOME` 下约 20 秒完成下载与校验：Node v22.13.0、Bun 1.4.2、ffmpeg 7.0.2-static、宠物包 1.0.0（109 个 webm，`.deskling-version` 正确）；`/state` 返回宠物动画、位置和尺寸。
- **FreeLLMAPI 下载**：改成首次启动从 npm 下载后，只做了下载地址 / sha256 校验和解压单测，尚未在干净环境完整跑一遍首启流程。
- **`.deb`**：`dpkg -i` 后 `/usr/bin/deskling` 正常启动，`/state` 返回宠物状态。
- **AppImage**：`--appimage-extract-and-run` 正常启动；开启 `bundle.linux.appimage.bundleMediaFramework` 后运行日志里 GStreamer 警告为 0，`appsink` / `autoaudiosink` 可用（未开启时 WebKit 找不到这两个元素）。
- **修掉的两个跨平台 Bug**：
  1. 隐藏窗口尚未被 GTK realize 时调用 `set_ignore_cursor_events` 触发 Tao `Option::unwrap()` panic；现在 Linux 下等窗口可见 500ms 后再操作。
  2. PowerShell `Compress-Archive` 生成的 zip 条目带反斜杠，Linux/macOS 会解成 `anim\xxx.webm` 这样的文件名，导致宠物包校验失败；解压时统一把 `\` 归一化为 `/`，并加了单测。
- **尚不能覆盖**：WSLg 没有真实合成器/GPU/音频设备，无法验证透明窗口、点击穿透、拖拽甩抛、托盘和系统密钥环；macOS 已用 GitHub Actions 构建并在 M5 上启动，透明动画（HEVC 转换）还需要新一轮构建验证。

## 已知问题

- `show()` 启动时可能抢一次焦点；正式版应改成 `SW_SHOWNOACTIVATE`。
- 默认宠物素材为 Lulu；如需对外发布，请确认素材授权。
- 硬甩静止约 4.7s，可按需调 `restitution` 或反弹损耗。
- 聊天面板盖住头顶气泡；聊天时宠物的动作在面板下方仍然可见。
- 关闭面板不会中止请求；只有点「停止」会取消。
- Edge TTS 走非官方在线接口，可能随 Edge 服务变动失效；安装时优先用系统 Node，缺失才下载便携 Node 22.13。
- 语音输入在当前测试机没有麦克风，只验证到「优雅报错」；Web Speech 在 WebView2 里可能需要 Edge 在线服务，失败会回落 Windows SAPI。
- 说梦话/漫游/前台联动的长间隔行为没有等待完整周期实机观察，按计时器代码与手动「走两步」推演。
- 图片历史轮次需要视觉模型；当前 FreeLLMAPI keyless 模型多为纯文本，真实视觉链路没有覆盖。
- 工具调用依赖模型支持 OpenAI tools；不支持时会自动去掉 tools 再请求一次，退化为普通聊天。工具写待办是受控本地操作，没有文件/命令执行权限。
- AI 碎碎念会消耗 token；服务商慢或格式差时回落配置台词。
- 天气「预警」是按预报推算的提醒（降雨/大风/高低温/雷雨/空气），不是气象台官方预警；没有接入中国气象局预警数据。
- 天气来自第三方 UAPI / Open-Meteo；出口 IP 定位可能落在省会或邻市，可在天气浮层里填城市覆盖或点「检测」查看。UAPI 当前天气 + Open-Meteo 预报是两次网络请求，打开浮层会稍慢。
- 系统资源首次 GPU 采样可能显示「采样中…」，约 2 秒后恢复；Windows「交换」读的是页面文件。网络速率包含所有网卡，虚拟网卡可能重复计数。
- 多宠物最多 3 只（主 + 2 陪玩）；同一角落会重叠，需要手动错开；陪玩不参与碎碎念/提醒/梦话/前台感知；每只宠物的聊天记录彼此独立（按宠物包隔离），待办共享。
- 设置里的「停靠角落/边距」是启动锚点，不记住用户拖到的临时位置；「按到期排序」会清除手动顺序。
- 字号设置按 10–34px 的常用文字逐档放大，不缩放按钮/面板尺寸；极端 1.3× 时个别窄行可能拥挤。
- 设置/记录窗口是预创建窗口，关闭按钮只隐藏；强制结束应用时 sidecar 可能残留（同 FreeLLMAPI）。
- 安装包没有做 Developer ID 签名和公证；macOS 构建做 ad-hoc 签名（Apple Silicon 必需），Windows SmartScreen / macOS Gatekeeper 仍可能提示未知发布者。首次安装会按 Tauri 默认策略检查/安装 WebView2（仅 Windows）。
- macOS 首次准备会额外花几分钟把 109 段动画转成 HEVC，产物约占 150 MB；转换失败会在引导窗口显示具体错误，重试会跳过已完成的部分。
- macOS 使用 accessory 激活策略（不显示 Dock 图标）；macOS/Linux 暂无离线语音识别，Linux 暂无前台应用感知。
- Linux 原生 Wayland 不允许读取全局指针和任意定位窗口；有 XWayland 时会自动切 X11，纯 Wayland 下命中穿透和拖拽甩抛会退化。
- Linux AppImage 通过 `bundleMediaFramework` 内置 GStreamer 插件（体积约 +12 MB）；不内置时 WebKit 找不到 `appsink`，宠物视频无法解码。
- 应用被强制结束（任务管理器 / 开发时 kill）时 sidecar 可能残留；下次启动会先验证 3001 上的 FreeLLMAPI / 3002 上的 voice sidecar。
- 应用运行时执行待办提醒。可选择系统通知，休眠恢复后补查。退出后不提供系统级定时任务。
- 聊天记录按宠物包存为 `chat-<pack>.json`，待办、设置都存本地，换电脑不会同步；图片存 `images/`，单独清理一只宠物的历史时只删其他宠物不再引用的图片。设置中的分项清理可以单独选择当前聊天、图片和记忆。
- 窗口 580×600、宠物 460；浮层：待办 500×292、天气 500×330、行情 500×380（窗口矮时自动收缩）、系统资源 500×300、聊天 556×320；设置 780×720、记录 760×720。

## AI 聊天

- **打开**：右键宠物 →「对话」，或点一下宠物后按 `T`；`Esc` 关。待办用 `D` 或右键「待办事项」。 支持将聊天移至独立窗口。
- **面板**：聊天面板压在窗口上半部，宠物留在下面继续演；右上角是朗读、完整记录、设置和关闭。
- **中止**：流式期间「发送」变成「停止」，按一下保留已收到的部分并标「（已停止）」。
- **朗读**：右上角 🔊 开关；设置里可选 Edge 中文音色、语速、音量；每条回复下「朗读」可强制读一次。
- **图片**：📎、`Ctrl+V` 或拖入，最多 4 张；小图原样、大图缩到最长边 1024 转 JPEG；当前轮和历史轮（最近 N 张，设置里可控）都可交给模型；历史里显示缩略图。
- **表情包**：系统提示会列出 `public/memes/memes.json` 的名称/描述；模型在回复末尾写 `[图:开心]`，聊天里显示对应 SVG，标记不进入正文。
- **工具**：设置「允许工具调用」后，模型可调用 `get_time`、`get_weather`、`get_system_stats`、`list_todos`、`add_todo`、`complete_todo`、`play_animation`；聊天里显示 🔧/✓ 轨迹。工具失败会作为结果返回给模型；模型拒绝 tools 时自动退化。
- **用量**：助手消息下显示 `↑prompt · ↓completion · total tokens`，服务商没返回 usage 时标 ≈；聊天标题旁显示本次累计。
- **历史**：聊天页右上角 📜 打开完整记录窗口；悬停消息可删除单条或整轮，底部可清空全部。
- **AI 碎碎念**：设置 → 聊天 →「AI 碎碎念」开关与概率；只在主宠物空闲碎碎念时偶尔生成，失败/格式不对回落配置台词。
- **上下文** 发送前可检查本轮资料。确认时会核对正文、图片、工具、历史、模型和设置是否变化。选择“仅发本条”会排除历史、长期记忆、本地资料和工具，仍会在本地保存本轮会话。AI 新增或完成待办需要用户确认，回复失败也可查看已执行操作。
- **动作联动**：模型在回复末尾写 `[anim:click-1]`，宠物会演对应动作；动作名来自 `animations.clicks`，不在列表里的忽略。
- **历史文件** `%APPDATA%\com.deskling.app\chat-<pack>.json`，图片存同目录 `images/`。记忆轮数设为 0 时关闭历史消息。
- **Key**：内置 FreeLLMAPI 的统一 Key 由 sidecar 从 SQLite 自动读取；其他服务商存系统凭据管理器（Windows Credential Manager / macOS Keychain / Linux Secret Service），不写进配置文件。

## 语音

- **音色**：Edge 在线中文音色（晓晓/晓伊/云希/云健/云扬/晓辰/晓涵/云枫），设置里可试听；语速 -50%…+100%，音量 0…1。
- **按句播放**：长回复按中文标点切句，先播当前句、同时预取下一句；同一句会命中 `voice-cache`，不重复合成。
- **自动播报**：默认开启「启用语音」「对话回复」「自动碎碎念」「待办提醒」；任何一项可单独关。
- **失败回落**：Edge sidecar 不可用/网络失败时自动改用 WebView2 系统语音，并留 `tts-error` 痕迹；不会卡住聊天。
- **语音输入**：聊天里的 🎙 先尝试 WebView 的 Web Speech；Windows 权限/服务不可用时调用 `System.Speech` 中文识别，macOS/Linux 只保留 Web Speech；没有麦克风会提示检查输入设备。
- **隐私**：朗读文本会发到 Edge 在线语音服务；不需要 API Key，但不要在语音里说敏感信息。
- **sidecar**：`voice/server.mjs` 用随包或系统 Node 跑在 `127.0.0.1:3002`，Rust 启停/缓存；退出应用时结束。

## 待办 / 天气 / 行情 / 系统资源

- **待办**：正文 + 可选到期时间；自绘日历（周一起算、日期/小时/分钟网格、5 分钟一档、今天/清除/完成，过去时间拦截）。添加后可 ✎ 编辑正文/到期；拖动 ⋮⋮ 手动排序，底部「按到期排序」恢复自动排序。未完成在前、到期近的在前、无期限垫底；完成变绿划线；删除要点两次（2.5 秒内再点「确认」）。存 `%APPDATA%\com.deskling.app\todos.json`（version 1，字段含 `order`）。
- **任务管理** 支持分类、四档优先级、子任务、来源、关键词检索、日历、批量完成、恢复和删除。最多 200 条进行中待办，含完成归档总计最多 5200 条。通过[桌宠 MCP](../../servers/deskling-control-mcp/README.md) 可把核实后的禅道、飞书或邮件状态写入已关联的本地待办。同步需单独预览和确认。
- **提醒** 按每条待办的提前时间、截止时间和稍后时间安排。提前提醒不会跳过截止提醒，稍后提醒保留原截止时间。记录提醒结果，失败时会重试。
- **天气**：浮层四页；UAPI 当前天气/城市/空气质量，Open-Meteo 逐小时 + 7 天预报与空气质量；降雨/大风/高低温/雷雨/空气提醒按预报推算；浮层每 15 分钟自动刷新，城市覆盖存 `environment.json`。
- **行情**：biquote REST 批量取价（`/api/latest`），自选最多 12 个，存 `localStorage` 的 `deskling.market.watchlist`；浮层打开时 5 秒轮询，关闭即停；后台另按 20 秒刷新给提醒和 AI 用。价格用 `mid`（这个源没有真实 `last`/`volume`）；`marketState=closed` 或 `stale=true` 时只展示最后价格并降级涨跌颜色。添加自选先查本地常用目录（中文/英文别名/代码），含拉丁字母或数字才再查 biquote 远程搜索。拖拽只重排数组，不触发重新报价。
- **股票**：A股/ETF/指数走腾讯 `qt.gtimg.cn`（GBK），港股/美股走腾讯；腾讯缺失或整批失败时逐只走东财 `stock/get` 兜底，K 线同理（美股直接走东财）。每次额外带 `sh000001` 当 A 股交易日时钟；交易时段 5 秒、休市 60 秒轮询。A股 9:30–11:30 / 13:00–15:00、港股 9:30–12:00 / 13:00–16:00、美股纽约时间 9:30–16:00；午休/收盘/节假日标「休市 / 停牌」。K 线用腾讯 ifzq 前复权日/周/月线和分钟线（美股/兜底走东财），画蜡烛、成交量、MA5/MA10，按股票+周期缓存 10 分钟。搜索由 Rust `stock_search` 代理东财 suggest（A股/ETF/指数/港股/美股），腾讯 smartbox 只兜底 A股。
- **到价提醒**：规则存 `deskling.price.alerts`；后台行情每 10–20 秒检查一次，只在实时行情（开市且非 stale）下判断，命中后置 `triggered`，条件解除自动复位；触发时气泡 6 秒 + 系统通知（可关）+ 朗读（可关）。
- **持仓**：存 `deskling.positions`（数量、成本、币种）；按报价算市值/累计盈亏/当日盈亏，USD、HKD 用 biquote 的 USDCNH、USDHKD 折人民币；报价缺失的持仓不计入汇总。
- **AI 行情**：聊天 system prompt 会带自选最新价；新增本地工具 `get_market_quote`，可用 `XAUUSD`、`sh600519`、`hk00700`、`usAAPL` 或中文名查询。
- **自选管理**：设置 → 行情 可导出/导入自选、提醒、持仓 JSON，预览后合并、保留或替换。恢复默认自选不会删除持仓和提醒；支持按品种类型分组筛选、按涨幅/名称排序、最近搜索；拖拽用指针手势，不依赖 HTML5 DnD。
- **AKTools（可选）**：设置 → 行情 填地址并测试；股票 K 线页的「资料」按钮会读取 `stock_individual_info_em` 和 `stock_news_em`，未运行 AKTools 时只提示错误。Deskling 不内置 Python。
- **系统资源**：CPU/内存/GPU/网络；CPU/内存/网络 1 秒，GPU 2 秒，磁盘 15 秒；打开浮层才轮询，关闭即停。1 秒刷新的 CPU/内存/网络采样是毫秒级轻量操作；GPU 单独 2 秒，不会明显影响系统。

## 设置 / 多宠物 / 宠物包

- **打开设置**：右键宠物 →「设置」，或聊天设置页的「打开完整设置」；独立 780×720 窗口，关闭只隐藏。
- **外观**：界面字号 0.85–1.3×（只放大文字，不缩放宠物/窗口）。
- **宠物**：宠物包（Lulu 及自定义包）、换装、大小 200–620、停靠角落/边距、物理六项、动画池文本、漫游开关/间隔/速度、梦话开关/间隔、前台感知开关/轮询/是否共享标题。
- **多宠物**：最多再加 2 只；每只可选包/换装/角落，可独立漫游；主宠物负责碎碎念/提醒/梦话/前台。
- **行情**：自选/提醒/持仓的 JSON 备份与导入、恢复默认、清空；可选 AKTools 地址和连接测试。
- **快捷键**：`T` 聊天、`D` 待办、`M` 行情。
- **宠物包**：内置包首次启动下载到 `%APPDATA%\com.deskling.app\pets\<id>`；`assetPack` 可复用另一包的动画；`outfits` 里可以覆盖动画池/尺寸或加 SVG 配饰；索引在 `public/pets/index.json`。
- **行为**：人设（留空用宠物包）、碎碎念开关/间隔、记忆轮数。
- **运行诊断** 在设置的数据页按需采集本应用进程树的 CPU 和内存、可见宠物数、主窗口首次内容绘制时间和 WebView 请求次数。结果只在当前页暂存。
- **设置** 可以搜索配置、恢复分组默认值、查看改动字段。保存前核对待修改项。模型切换和数据清理等独立操作会明确报告结果。
- **隐私清理** 可分别选择本机所有宠物的聊天、图片、长期记忆及上次恢复快照中的对应三项。清理图片也会去掉引用。清理当前数据会取消在途聊天。手动导出的备份需另行保管或删除。
- **数据** 支持分项导出和恢复设置、待办、记忆、聊天和可选图片。恢复前核对范围和数量，已有文件备份在应用数据目录的 `previous-desktop.json`。备份为明文，请妥善保管。导入含图聊天前会校验图片引用，预览后目标发生变化时需要重新预览。服务密钥不随同迁移。行情数据在行情页单独备份。

## 内置 FreeLLMAPI（免服务商 Key）

Deskling 使用 [freellmapi](https://github.com/tashfeenahmed/freellmapi) 路由器（MIT）：按需从 npm 下载 `dsh-freellmapi@1.2.12` 的 tarball（校验 sha256，解出 vendor 里的 `server-dist` / `node_modules` / `client-dist`），之后启动应用时用**随包或系统 Node** 作为 sidecar 拉起，退出应用时用 `taskkill /pid /t /f` 结束整棵进程树。

- **准备就绪后**：首次运行路由器时在 `%APPDATA%\com.deskling.app\freellmapi\runtime\` 建 SQLite 库、生成 `ENCRYPTION_KEY` 和统一 Key，播种 7 个 keyless 提供方。AI 设置默认 `http://127.0.0.1:3001/v1` + `auto`；统一 Key 由 Rust 直接从 `settings.unified_api_key` 读出，**不用粘贴**。
- **界面**：设置 → 模型服务 里配置 Base URL / 模型 / Key；内置路由随应用启停，聊天只调用 `/v1`，不加载路由器自带控制台。 “测试连接”仅探测服务。点击“验证并应用”才会切换配置并更新凭据。有历史配置时，可用“恢复上一配置”回退模型和对应的本机凭据。远程服务需要凭据。
- **端口冲突**：3001 被别的程序占用时会验证对方是否是 FreeLLMAPI，不是就报错，不会把别的服务当成路由器。
- **要求**：安装时检测系统 Node（server 的 engines 要求 >= 22.13）；没有或不满足时下载便携 Node 22.13 到应用目录。
- **边界**：keyless 提供方限额低、可能记录 prompt；模型目录会滞后；图片聊天和工具调用不保证（多为纯文本模型）。别发隐私或截图。
- **外部 FreeLLMAPI**：内置路由占用 3001；要用外部实例，请在设置里把 Base URL 指向它的地址（换一个端口），统一 Key 存凭据管理器。

## 还没有

语音克隆、余额、官方气象预警、退出后的离线提醒、自动更新、安装包签名。
