# Deskling 本地控制接口

Deskling 启动时会在本机回环地址监听一个很小的 HTTP 接口：

```text
http://127.0.0.1:17340
```

- **仅本机**：绑定 `127.0.0.1`，局域网访问不到。
- **无鉴权**：任何本机进程都能调用。不要把端口转发到公网。
- **宠物窗口**：`pet`（默认）、`pet-2`、`pet-3`；用查询参数 `?pet=pet-2` 指定。
- **UTF-8**：请求体按 UTF-8 解释；终端编码不确定时，把 JSON 存成 UTF-8 文件再用 `curl.exe --data-binary @body.json`。
- 端口被占用时接口不会启动，应用本身仍可使用；终端会打印 `HTTP API 启动失败`。

## 读取状态

```powershell
curl.exe http://127.0.0.1:17340/health
curl.exe http://127.0.0.1:17340/state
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

所有命令都是 `POST`，请求体是 JSON；返回 `{"ok":true}`。失败返回 4xx/5xx 和 `{"ok":false,"error":"…"}`。

### 说话

```powershell
curl.exe -X POST http://127.0.0.1:17340/say -H "Content-Type: application/json" -d "{\"text\":\"该喝水啦\",\"duration\":4000}"
```

`duration` 可选，500–60000ms，默认 3000。

### 播动作

动作名必须是该宠物包配置里存在的动画，否则忽略。

```powershell
curl.exe -X POST http://127.0.0.1:17340/anim -H "Content-Type: application/json" -d "{\"name\":\"点击回应-开心跃动\"}"
```

### 抛出

角度单位是度，`0` 向右、逆时针为正（向上抛写 `90`）；`power` 是力度倍率，约 `1` 对应一倍力度。

```powershell
curl.exe -X POST http://127.0.0.1:17340/throw -H "Content-Type: application/json" -d "{\"angle\":75,\"power\":1.4}"
```

### 移动

`rx/ry` 是工作区归一化坐标（0–1），定位的是宠物身体中心。

```powershell
curl.exe -X POST http://127.0.0.1:17340/position -H "Content-Type: application/json" -d "{\"rx\":0.5,\"ry\":0.9}"
```

### 睡觉 / 醒来

```powershell
curl.exe -X POST http://127.0.0.1:17340/sleep
curl.exe -X POST http://127.0.0.1:17340/wake
```

### 指定另一只宠物

```powershell
curl.exe -X POST "http://127.0.0.1:17340/say?pet=pet-2" -H "Content-Type: application/json" -d "{\"text\":\"我在这边\"}"
```

## 与互撞的关系

每只宠物窗口每 50ms 把包围盒/速度上报到 Rust 的 `PetRegistry`，各窗口读取其它窗口的快照做 AABB 碰撞：沿最小穿透轴施加冲量并推开窗口。`/state` 读的是同一份数据。

## 实现位置

- Rust 路由：`src-tauri/src/api.rs`
- 宠物快照表：`src-tauri/src/pet_state.rs`
- 前端命令监听：`src/App.tsx`（事件 `pet-command`）
- 运动上报与碰撞：`src/engine/pet.ts` + `src/engine/collision.ts`
