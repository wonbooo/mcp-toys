# zentao-v2-mcp

禅道 v2 API 的 MCP server。用 Bun + TypeScript 编写，默认走 stdio，可直接接入 Claude Code、Cursor、VS Code 等 MCP 客户端。

默认只读。开启 `ZENTAO_ENABLE_WRITE=1` 后，远端写入仍需两步确认。底层客户端在 [`packages/zentao-client`](../../packages/zentao-client/README.md)，可以被 CLI 或其他代码直接复用。

## 工具

### 业务工具

| 工具                     | 说明                                                     |
| ------------------------ | -------------------------------------------------------- |
| `zentao_whoami`          | 检查 API 连通性，返回当前配置的账号                      |
| `zentao_list_products`   | 分页列出产品                                             |
| `zentao_list_projects`   | 分页列出项目                                             |
| `zentao_list_executions` | 分页列出执行，默认只看未完成                             |
| `zentao_list_my_tasks`   | 列出指派给当前账号的任务（服务端 `status=assignedtome`） |
| `zentao_get_task`        | 任务详情，含最近 5 条操作记录                            |
| `zentao_list_my_bugs`    | 列出与当前账号相关的 Bug（本地按账号过滤）               |
| `zentao_get_bug`         | Bug 详情，含最近 5 条操作记录                            |

### 工作流工具

- `zentao_work_overview` 汇总任务和 Bug，查看待处理、全部和已完成视图时需结合范围、分页、失败提示和完成者信息判断。服务先按日期对本次已扫描的任务分组，再对各组独立分页。`groups` 返回每组当前页，`groupPages` 返回各组总数与续页信息。`refresh: true` 可更新范围缓存。
- Bug 工具有 `zentao_create_bug`、`zentao_update_bug`、`zentao_resolve_bug`、`zentao_activate_bug`、`zentao_close_bug`。解决和激活时可传 `assignedTo`。
- 任务工具有 `zentao_create_task`、`zentao_update_task`、`zentao_assign_task`、`zentao_start_task`、`zentao_finish_task`、`zentao_activate_task`、`zentao_close_task`。
- `zentao_assign_bug` 和 `zentao_update_progress` 默认拒绝执行。只有确认实例支持 `bugs.update.assignedTo` 或 `tasks.update` 的 `consumed`、`left` 后，才分别设置 `ZENTAO_EXTENDED_BUG_ASSIGN=1` 和 `ZENTAO_EXTENDED_TASK_PROGRESS=1`。标准进度操作可使用开始、完成工具。

### 通用 API 工具

| 工具                    | 说明                                                                  |
| ----------------------- | --------------------------------------------------------------------- |
| `zentao_list_endpoints` | 列出 119 个 API 端点（43 个 GET、76 个写操作），可按 tag/keyword 过滤 |
| `zentao_api_read`       | 调用任意 GET 端点；`allPages=true` 自动翻页取全列表                   |
| `zentao_api_write`      | 调用任意 POST/PUT/DELETE 端点；需开启写模式并使用预览 ID 确认         |

典型写流程：

1. `zentao_list_endpoints`，传 `keyword: "bugs.create"`、`includeSchema: true`，确认路径参数和请求体字段。
2. `zentao_api_write`，传 `endpoint`、`body`，不传 `confirm` → 返回 dry-run 预览，不写禅道。
3. 核对结果后，在同一服务实例中重发原参数，并带上 `confirm: true` 和返回的 `previewId`。预览最多保留 256 份，5 分钟内一次有效。目标信息有变化时需要重新预览。任务和 Bug 专用工具会尝试回读。通用写接口对支持的任务和 Bug 创建、更新、激活、解决、开始、完成、关闭操作也会回读。其他通用写入只校验请求并返回接口结果。写入结果未知时先核对禅道。

检查 `verifiedFields`、`mismatchedFields`、`unverifiedFields` 分别了解已核实、不一致和无法核实的字段。若字段缺失或回读失败，检查 `needsReview` 和 `operationStatus`，不要直接重发写请求。

用户、令牌、组相关敏感写入还需要用 `ZENTAO_SENSITIVE_ENDPOINTS` 逐个列出端点 ID，用逗号分隔。默认不开放。可设置 `MCP_RESULT_MODE=compact` 精简列表文本，程序仍可读取结构化结果。

## 配置

通过环境变量配置，不要把 Token 或密码写进仓库。

| 变量                  | 必填 | 说明                                                                                                                             |
| --------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| `ZENTAO_BASE_URL`     | 是   | v2 API 根地址，例如 `https://your-zentao.example.com/api.php/v2`；也可以指向本机 token-relay：`http://127.0.0.1:9099/api.php/v2` |
| `ZENTAO_TOKEN`        | 否   | 直接使用已有 Token（请求头 `token`）                                                                                             |
| `ZENTAO_ACCOUNT`      | 否   | 禅道账号。`zentao_list_my_bugs` 和 `zentao_whoami` 需要它                                                                        |
| `ZENTAO_PASSWORD`     | 否   | 和 `ZENTAO_ACCOUNT` 一起配置时，自动登录并在 401 时刷新 Token                                                                    |
| `ZENTAO_WEB_URL`      | 否   | 禅道 Web 根地址，用于生成任务/Bug 的 `url` 字段                                                                                  |
| `ZENTAO_TIMEOUT_MS`   | 否   | 单次请求超时，默认 `60000`                                                                                                       |
| `ZENTAO_CONCURRENCY`  | 否   | 并发请求数，默认 `4`，范围 1–16                                                                                                  |
| `ZENTAO_ENABLE_WRITE` | 否   | 设为 `1` / `true` 才允许 `zentao_api_write`；默认关闭                                                                            |

三种认证方式任选其一：

1. **本机 token-relay**：`ZENTAO_BASE_URL=http://127.0.0.1:9099/api.php/v2`，不需要 Token。relay 会注入并自动续期 Token。
2. **账号密码**：设置 `ZENTAO_BASE_URL`、`ZENTAO_ACCOUNT`、`ZENTAO_PASSWORD`。server 启动后首次请求时登录，401 时自动重登一次。
3. **固定 Token**：设置 `ZENTAO_BASE_URL` 和 `ZENTAO_TOKEN`。Token 过期时工具会返回明确的 401 提示。

## 接入 MCP 客户端

以 Claude Code 的 `mcpServers` 配置为例（Windows 路径）：

```json
{
  "mcpServers": {
    "zentao": {
      "command": "bun",
      "args": ["run", "C:\\WS\\mcp-toys\\servers\\zentao-v2-mcp\\src\\index.ts"],
      "env": {
        "ZENTAO_BASE_URL": "http://127.0.0.1:9099/api.php/v2",
        "ZENTAO_ACCOUNT": "your-account",
        "ZENTAO_WEB_URL": "https://your-zentao.example.com"
      }
    }
  }
}
```

需要写操作时在 `env` 里加 `"ZENTAO_ENABLE_WRITE": "1"`。

调试工具可以用 MCP Inspector：

```powershell
bunx @modelcontextprotocol/inspector bun run src/index.ts
```

## 用代码接入

客户端是独立的 workspace 包，不依赖 MCP：

```ts
import { loadClientConfig, ZentaoClient } from "zentao-client";

const client = new ZentaoClient(loadClientConfig());
const bug = await client.call("bugs.get", { pathParams: { bugID: 13859 } });
const openBugs = await client.callAll("products.bugs", {
  pathParams: { productID: 27 },
  query: { browseType: "all" },
});
```

详见 [`packages/zentao-client/README.md`](../../packages/zentao-client/README.md)。

## 已知 API 行为

- 任务列表只能按执行查（`GET /executions/{id}/tasks`），没有顶层 `GET /tasks` 列表；`status=assignedtome` 可用。
- Bug 列表只能按产品查（`GET /products/{id}/bugs`），`browseType=assignedtome/openedbyme` 会被静默忽略，所以在本地按 `assignedTo`/`openedBy` 过滤。
- v2 spec 没有 `GET /projects/{id}`（只有 PUT/DELETE），用户列表在测试账号上返回 403；`/files` 只有改名和删除，没有上传接口。
- OpenAPI 文档里的路径参数没有声明、响应里也没有 `pager`；端点目录由脚本解析 `:param` 生成，分页在实际响应里读取。
- 部分列表响应 schema 不完整（例如 `GET /products/{id}/systems`），端点目录里有少量手工 `collectionKey` 覆盖。

## 开发

```powershell
bun install
bun run check
bun test
```

测试使用 `Bun.serve` 起本地 mock API，不会访问真实禅道。
