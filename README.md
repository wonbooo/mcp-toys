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

- `servers/zentao-v2-mcp`：禅道 MCP server，覆盖官方 v2 主要模块的专用工具、附件、评论、文档读取和工作台查询；默认只读，可开启写操作。全部工具名见 [`servers/zentao-v2-mcp/README.md`](servers/zentao-v2-mcp/README.md)。
- `servers/feishu-work-mcp`：飞书开放平台的 MCP server，包含消息、文档、评论、任务、日历、电子表格、多维表格、云空间、审批等 44 个工具；工具和配置见 [`servers/feishu-work-mcp/README.md`](servers/feishu-work-mcp/README.md)。

## 共享库

- `packages/zentao-client`：禅道 API 客户端，含 v2 端点目录、multipart 上传、附件读取和 v1 回退，可被 MCP、CLI 或其他代码复用。
- `packages/feishu-client`：飞书 OpenAPI 客户端，含 tenant/user token、OAuth 登录、分页、上传下载和 IM/docx/comments/bitable/task/calendar/sheets/wiki/drive/approval 领域封装，可被 MCP、CLI 或其他代码复用。

## 应用

- `apps/deskling`：桌面宠物（Tauri 2 + React）。在 `apps/deskling` 里执行 `bunx tauri dev` 启动，需要 Rust MSVC 工具链和 WebView2。动画素材在 `public/pets/<包>/anim/*.webm`，默认宠物为 Lulu（`apps/deskling/public/pets/lulu`）。绿幕视频转透明动画的素材管线见 [`apps/deskling/pipeline/README.md`](apps/deskling/pipeline/README.md)，本机 HTTP 控制接口见 [`apps/deskling/API.md`](apps/deskling/API.md)。

## 许可证

Apache License 2.0。详见 [LICENSE](LICENSE)。
