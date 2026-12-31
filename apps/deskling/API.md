# Deskling 本地控制接口

接口默认关闭。启动 Deskling 前将 `DESKLING_CONTROL_TOKEN` 设为至少 24 字节的随机值，并在客户端进程配置同一值。移除该变量并重启即可关闭。启用后监听以下地址。

```text
http://127.0.0.1:17340
```

- **仅本机**：绑定 `127.0.0.1`，局域网访问不到。
- 所有请求都需要 `Authorization: Bearer <token>`。拒绝携带 `Origin` 的请求。请勿转发到公网或把令牌写入仓库。
- **宠物窗口**：`pet`（默认）、`pet-2`、`pet-3`；用查询参数 `?pet=pet-2` 指定。
- **UTF-8**：请求体按 UTF-8 解释；终端编码不确定时，把 JSON 存成 UTF-8 文件再用 `curl.exe --data-binary @body.json`。
- 端口被占用时接口不会启动，应用本身仍可使用；终端会打印 `HTTP API 启动失败`。

## 待办与通知

在桌面应用启动前额外设置 `DESKLING_ENABLE_TASKS=1`，才能使用下列接口。未设置时返回 403。所有请求仍需要已有的本机凭据。

| 请求                   | 说明                                                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /todos`           | 返回 `items` 和筛选后总数 `total`。支持 `id`、`done=true/false`、`offset` 和 `limit`，省略分页参数时返回所有匹配快照                                                        |
| `POST /todos`          | 接收 `{"text":"复查上线记录","dueAt":1893456000000}`。正文去空白后 1 到 200 字符。可省略时间，指定时须为未来的 Unix 毫秒时间戳。可选 `meta`。成功返回 201 和已保存的 `todo` |
| `POST /todos/sync`     | 提交 `expected`、`status` 和可选的 `done`。使用 GET 返回的单条完整快照作为 `expected`。只同步本机已关联的待办，冲突时返回 409                                               |
| `POST /todos/complete` | 提交 GET 返回的单项完整快照。快照变化或已完成时拒绝操作，返回 409。操作成功返回更新后的 `todo`                                                                              |
| `POST /notify`         | 接收 `{"text":"处理完成"}`。通知关闭时返回 403，已提交给通知系统返回 202                                                                                                    |

新增待办可传 `meta.category`（最多 32 字）、`meta.priority`（0 普通、1 低、2 中、3 高）、`meta.subtasks`（最多 32 项，每项含 `text` 和布尔值 `done`）以及 `meta.source`。来源对象含 `kind`、`id` 和 `status`。编号为 1 至 256 字，状态最多 80 字。同步支持 `feishu`、`zentao` 和 `mail`，由调用方先核查外部状态，接口不会访问外部服务。

例如先请求 `GET /todos?done=false&offset=0&limit=20`，选择其中一条已关联的待办，把原对象放入 `expected`，添加 `"status": "closed"` 再请求同步。只有同时传入 `done` 才会完成或恢复该待办。

待办变更会经过桌面应用原有的保存、事件和提醒逻辑。直接调用 HTTP 的脚本拥有该令牌授予的权限。[桌宠 MCP](../../servers/deskling-control-mcp/README.md) 另有独立的写入开关和预览确认，适合接入 AI 客户端。

## 读取状态

```powershell
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" http://127.0.0.1:17340/health
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" http://127.0.0.1:17340/state
```

`/state` 返回各宠物窗口最近 50ms 上报的快照：

```json
{
  "ok": true,
  "pets": [
    {
      "id": "pet",
      "x": 1200,
      "y": 620,
      "w": 460,
      "h": 259,
      "vx": 0,
      "vy": 0,
      "anim": "待机呼吸休闲",
      "sleeping": false,
      "updatedAt": 1764500000000
    }
  ]
}
```

- `x/y/w/h` 是宠物身体在屏幕上的 CSS 像素包围盒。
- `vx/vy` 是飞行速度，没在飞时为 0；`anim` 是当前动画名。
- 超过 5 秒没有上报的窗口会被过滤掉。

## 发命令

命令使用 `POST` 和 JSON 请求体。HTTP 202 响应 `{"ok":true,"state":"accepted","id":"…"}` 表示已接收。用返回的 ID 访问 `GET /receipt?id=…`，可以查看最近 256 条命令的状态。`handled` 表示目标窗口已处理，`unavailable` 表示目标无法执行。回执不保证动画已经播完。

### 说话

```powershell
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" -X POST http://127.0.0.1:17340/say -H "Content-Type: application/json" -d "{\"text\":\"该喝水啦\",\"duration\":4000}"
```

`duration` 可选，500–60000ms，默认 3000。

### 播动作

动作名必须是该宠物包配置里存在的动画，否则忽略。

```powershell
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" -X POST http://127.0.0.1:17340/anim -H "Content-Type: application/json" -d "{\"name\":\"点击回应-开心跃动\"}"
```

### 抛出

角度单位是度，`0` 向右、逆时针为正（向上抛写 `90`）；`power` 是力度倍率，约 `1` 对应一倍力度。

```powershell
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" -X POST http://127.0.0.1:17340/throw -H "Content-Type: application/json" -d "{\"angle\":75,\"power\":1.4}"
```

### 移动

`rx/ry` 是工作区归一化坐标（0–1），定位的是宠物身体中心。

```powershell
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" -X POST http://127.0.0.1:17340/position -H "Content-Type: application/json" -d "{\"rx\":0.5,\"ry\":0.9}"
```

### 睡觉 / 醒来

```powershell
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" -X POST http://127.0.0.1:17340/sleep
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" -X POST http://127.0.0.1:17340/wake
```

### 指定另一只宠物

```powershell
curl.exe -H "Authorization: Bearer $env:DESKLING_CONTROL_TOKEN" -X POST "http://127.0.0.1:17340/say?pet=pet-2" -H "Content-Type: application/json" -d "{\"text\":\"我在这边\"}"
```

## 与互撞的关系

每只宠物窗口每 50ms 把包围盒/速度上报到 Rust 的 `PetRegistry`，各窗口读取其它窗口的快照做 AABB 碰撞：沿最小穿透轴施加冲量并推开窗口。`/state` 读的是同一份数据。

## 实现位置

- Rust 路由：`src-tauri/src/api.rs`
- 宠物快照表：`src-tauri/src/pet_state.rs`
- 前端命令监听：`src/App.tsx`（事件 `pet-command`）
- 运动上报与碰撞：`src/engine/pet.ts` + `src/engine/collision.ts`
