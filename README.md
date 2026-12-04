# mcp-toys

存放多个独立 MCP server、少量共享库和桌面应用的 monorepo。

需要 [Bun](https://bun.sh) 1.4.2。版本以根目录 `package.json` 的 `packageManager` 为准。

## 命令

在仓库根目录执行：

- `bun install`：安装依赖，并安装提交前钩子。
- `bun run check`：运行 Biome 检查和 TypeScript 类型检查。
- `bun run format`：用 Biome 格式化并写回文件。
- `bun run typecheck`：只做 TypeScript 类型检查。
- `bun run test`：运行测试。还没有任何测试文件时，命令成功并打印 `test: no test files`。

开发规范见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 服务

- `servers/zentao-v2-mcp`：禅道 v2 API 的 MCP server，默认只读，可开启全部写操作；工具和配置见 [`servers/zentao-v2-mcp/README.md`](servers/zentao-v2-mcp/README.md)。

## 共享库

- `packages/zentao-client`：禅道 v2 API 客户端和完整端点目录，可被 MCP、CLI 或其他代码复用。

## 应用

- `apps/deskling`：桌面宠物（Tauri 2 + React）。在 `apps/deskling` 里执行 `bunx tauri dev` 启动，需要 Rust MSVC 工具链和 WebView2。动画素材在 `public/pets/<包>/anim/*.webm`，默认宠物为 Lulu（`apps/deskling/public/pets/lulu`）。绿幕视频转透明动画的素材管线见 [`apps/deskling/pipeline/README.md`](apps/deskling/pipeline/README.md)，本机 HTTP 控制接口见 [`apps/deskling/API.md`](apps/deskling/API.md)。

## 许可证

Apache License 2.0。详见 [LICENSE](LICENSE)。
