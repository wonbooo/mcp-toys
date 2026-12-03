# WebView2 CDP 联调脚本

React 迁移后，聊天输入是受控组件：直接在 `Runtime.evaluate` 里改 `input.value` 不会触发 React 的 `onChange`。发送消息请用 `send.mjs`，它通过 CDP `Input.insertText` 真正打字：

```powershell
# 先带调试端口启动
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222'
bunx tauri dev
```

```powershell
node scripts/cdp/send.mjs "你好呀！请用一句话介绍你自己。"
```

其余步骤按需执行（每一步是一个 `Runtime.evaluate` 表达式）：

- `01-status.js`：读 sidecar 状态、AI 设置、key 状态和命中区矩形
- `02-open-menu.js`：在 `#hit` 上派发 contextmenu，列出菜单项（含 D/T 快捷键提示）
- `03-open-chat.js`：点菜单「对话」
- `05-wait-read.js`：等发送按钮回到「发送」，读最后几条消息
- `06-settings.js`：在**设置窗口**里打开「模型服务」页签，读 Base URL / 模型 / Key 状态和 sidecar 状态。需指定窗口：`CDP_PICK=settings bun scripts/cdp-eval.mjs --file scripts/cdp/06-settings.js`
- `07-test-connection.js`：在**设置窗口**点「测试连接」并等结果。需指定窗口：`CDP_PICK=settings bun scripts/cdp-eval.mjs --file scripts/cdp/07-test-connection.js`
- `08-toggle.js`：停止/启动 sidecar（纯 invoke `freellmapi_stop` / `freellmapi_start`，不再依赖旧版 UI）
- `11-stop.js` / `12-start.js`：分别停止/启动 sidecar（纯 invoke）
- `09-quit.js`：关面板，右键菜单里点「退出」
- `20-todo.js`：菜单打开待办浮层，添加「买牛奶」「写周报」
- `21-todo-toggle.js`：点第一行圆圈完成/取消
- `22-weather.js`：打开天气浮层，把城市覆盖设为杭州并保存（会写 `environment.json`）
- `23-mutter.js`：关面板，菜单里点「碎碎念」，读气泡
- `24-weather-query.js`：菜单点「查询天气」，等天气浮层出数据，读内容/矩形
- `25-due-todo.js`：`D` 打开待办，用自绘日历选明天 10:30，添加「交周报」

注意：

- 菜单是多层容器：第一层有 `id="menu"`，子菜单（动作、睡姿）各是独立的 `[data-desk-menu]` 容器。点第二、三层菜单项要用 `[data-desk-menu] button`，只查 `#menu button` 会找不到子菜单项。
- 待办是宠物头顶的浮层 `#todo-panel`，天气是另一个浮层 `#weather-panel`，聊天是 `#chat`（没有页签）；三者互斥。
- 待办到期用自绘日历 `#todo-due-picker`：点日期、点 `时/分` 切网格，分钟 5 分钟一档，`今天/清除/完成`。
- 待办浮层点面板外空白或 `✕` 收起，点宠物本体不收起；天气浮层同样。
- `22-weather.js` 会留下城市覆盖；要恢复自动定位，把输入框清空再保存。
- 待办提醒的 60 秒循环没法在一次 `Runtime.evaluate` 里等完；测试时可以先用
  `todos_save` 插入一条 `dueAt` 已过、`lastRemindedAt: null` 的待办，再 `location.reload()`，
  约 1.5 秒后的首拍就会弹提醒并写 `lastRemindedAt`。

```powershell
node scripts/cdp-eval.mjs --file scripts/cdp/06-settings.js
```

`cdp-eval.mjs` 也接受内联表达式，例如：

```powershell
node scripts/cdp-eval.mjs "document.getElementById('chat').hidden"
```
