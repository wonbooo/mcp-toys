# mcp-toys

存放多个独立 MCP server、少量共享库和桌面应用的 monorepo。

需要 [Bun](https://bun.sh) 1.4.2。版本以根目录 `package.json` 的 `packageManager` 为准。

## 本机管理中心

安装依赖后从根目录执行 `bun run center`，在浏览器打开终端输出的本次专用链接。可以先选“工作流 → 项目接手 → 运行只读步骤”，用本地仓库和示例数据查看结果。

[管理中心使用说明](apps/mcp-toys-center/README.md)介绍项目与环境、凭据、连接诊断、试运行、工作流、调用记录和网关导出。[本轮评审实施及验收清单](docs/review-implementation-2027-01-01.md)列出行为变更和上线前检查。

## 命令

在仓库根目录执行：

- `bun install`：安装依赖，并安装提交前钩子。
- `bun run check`：运行 Biome 检查和 TypeScript 类型检查。
- `bun run format`：用 Biome 格式化并写回文件。
- `bun run typecheck`：只做 TypeScript 类型检查。
- `bun run test` 运行全仓测试，包括独立进程的 MCP 调用检查。
- `bun run center` 启动仅监听本机的 MCP 工作台。

开发规范见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 服务

16 个服务通过 MCP 协议共提供 145 个工具，93 个声明为只读。管理中心和导出网关按连接控制写入，生产环境固定只读。独立启动的服务继续使用各自的配置。

- `servers/zentao-v2-mcp`：禅道 v2 API 的 MCP server，含 26 个工具，默认只读，敏感操作还需单独授权；工具和配置见 [`servers/zentao-v2-mcp/README.md`](servers/zentao-v2-mcp/README.md)。
- `servers/feishu-work-mcp`：飞书开放平台的 MCP server，包含消息、文档、评论、任务、日历、电子表格、多维表格、云空间、审批等 56 个工具；工具和配置见 [`servers/feishu-work-mcp/README.md`](servers/feishu-work-mcp/README.md)。

### 新增的只读服务

| 用途                                       | 服务                                                                 | 工具数 |
| ------------------------------------------ | -------------------------------------------------------------------- | ------ |
| 查工单提交、核对分支、比较版本             | [git-delivery-mcp](servers/git-delivery-mcp/README.md)               | 6      |
| 核对 Excel、CSV、TSV，按明细汇总数量和金额 | [sheet-reconcile-mcp](servers/sheet-reconcile-mcp/README.md)         | 5      |
| 按请求号跨文件看日志，聚合高频异常         | [log-triage-mcp](servers/log-triage-mcp/README.md)                   | 5      |
| 飞书与禅道联合日程、任务和完成报告         | [feishu-zentao-brief-mcp](servers/feishu-zentao-brief-mcp/README.md) | 4      |

运行 `bun run mcp:config` 可生成当前机器的四项 stdio 配置。详见[接入说明及订单排查示例](docs/mcp-readonly.md)。

### 开发、文档和日常工作

以下 10 个服务提供 43 个工具。读取工具有 38 个，另外 5 个桌宠操作默认只预览。运行 `bun run mcp:config --extended` 生成各服务的 stdio 配置。详见[接入、示例和验证说明](docs/mcp-extended.md)。

| 用途               | 服务                                                               | 工具数 |
| ------------------ | ------------------------------------------------------------------ | ------ |
| 数据库只读查询     | [data-check-mcp](servers/data-check-mcp/README.md)                 | 4      |
| OpenAPI 接口联调   | [openapi-compare-mcp](servers/openapi-compare-mcp/README.md)       | 3      |
| 持续集成与发布核对 | [ci-delivery-mcp](servers/ci-delivery-mcp/README.md)               | 5      |
| Redis 缓存核对     | [redis-inspect-mcp](servers/redis-inspect-mcp/README.md)           | 4      |
| 项目知识库         | [repo-knowledge-mcp](servers/repo-knowledge-mcp/README.md)         | 3      |
| Deskling 桌宠控制  | [deskling-control-mcp](servers/deskling-control-mcp/README.md)     | 8      |
| 文件与文档对比     | [document-compare-mcp](servers/document-compare-mcp/README.md)     | 3      |
| 邮件阅读与回复草稿 | [mail-review-mcp](servers/mail-review-mcp/README.md)               | 5      |
| 项目依赖分析       | [project-dependency-mcp](servers/project-dependency-mcp/README.md) | 4      |
| 本地开发环境       | [local-dev-status-mcp](servers/local-dev-status-mcp/README.md)     | 4      |

## 共享库

- `packages/mcp-toys-kit` 提供 MCP 工具注册、受限 HTTP 读取、脱敏和差异计算。
- `packages/mcp-toys-documents` 提供文本、PDF 与 DOCX 正文提取。

- `packages/mcp-toys-local` 为本地文件服务提供目录范围、读取限额和解码检查。
- `packages/mcp-toys-operations` 处理短期写入确认、脱敏、分页和结构化结果。

- `packages/zentao-client`：禅道 v2 API 客户端和完整端点目录，可被 MCP、CLI 或其他代码复用。
- `packages/feishu-client`：飞书 OpenAPI 客户端，含 tenant/user token、OAuth 登录、分页、上传下载和 IM/docx/comments/bitable/task/calendar/sheets/wiki/drive/approval 领域封装，可被 MCP、CLI 或其他代码复用。

## 应用

- [mcp-toys-center](apps/mcp-toys-center/README.md) 是本机 MCP 管理中心，提供 8 条可编辑参数的只读工作流。

- `apps/deskling`：桌面宠物（Tauri 2 + React）。在 `apps/deskling` 里执行 `bunx tauri dev` 启动，需要 Rust MSVC 工具链和 WebView2。动画素材在 `public/pets/<包>/anim/*.webm`，默认宠物为 Lulu（`apps/deskling/public/pets/lulu`）。绿幕视频转透明动画的素材管线见 [`apps/deskling/pipeline/README.md`](apps/deskling/pipeline/README.md)，本机 HTTP 控制接口见 [`apps/deskling/API.md`](apps/deskling/API.md)。

## 升级与验证

升级前先查看[本轮评审实施与验收清单](docs/review-implementation-2027-01-01.md)。早期 MCP 写入流程、OAuth 回调和桌宠迁移说明见[首轮实施清单](docs/implementation-2026-12-24.md)。

- 在根目录运行 `bun run --cwd apps/deskling prepare:desktop` 准备桌面依赖。
- `bun run --cwd apps/deskling build` 构建前端，`bun run --cwd apps/deskling test:native` 运行原生库测试。

## 许可证

Apache License 2.0。详见 [LICENSE](LICENSE)。
