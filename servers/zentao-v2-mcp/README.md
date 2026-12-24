# zentao-v2-mcp

禅道 v2 API 的 MCP server。用 Bun + TypeScript 编写，默认走 stdio，可直接接入 Claude Code、Cursor、VS Code 等 MCP 客户端。

默认只读；设置 `ZENTAO_ENABLE_WRITE=1` 后开放写操作，且每次写调用都要显式传 `confirm=true`。底层客户端在 [`packages/zentao-client`](../../packages/zentao-client/README.md)。

官方 v2 没有的详情或动作，会在实例支持时改走 REST v1（把 `ZENTAO_BASE_URL` 里的 `/api.php/v2` 换成 `/api.php/v1`）。v1 也失败时，结果里会写明原因，不会编造数据。

## 工具

### 连接与工作台

| 工具                       | 说明                                                                      |
| -------------------------- | ------------------------------------------------------------------------- |
| `zentao_whoami`            | 探活并返回当前用户资料                                                    |
| `zentao_list_my_tasks`     | 我的任务。每执行最多扫 50 页 / 20000 条，可用 `maxPages`、`maxItems` 调整 |
| `zentao_list_my_bugs`      | 我的 Bug。每产品最多扫 50 页 / 20000 条                                   |
| `zentao_list_my_stories`   | 我的需求                                                                  |
| `zentao_list_my_testcases` | 我创建的用例                                                              |
| `zentao_list_my_todos`     | 我的待办，依赖 v1                                                         |
| `zentao_list_my_projects`  | 我负责或创建的项目                                                        |

### 列表与详情

产品、项目、执行、需求、计划、发布、版本、用例、测试单、用户都有列表/详情工具，例如 `zentao_list_stories`、`zentao_get_story`、`zentao_get_project`。项目、版本、发布、测试单在 v2 没有详情 GET 时，会尝试 v1，再不行就从列表回填并在结果里注明。

### 评论、附件与组织

| 工具                                                                     | 说明                                                     |
| ------------------------------------------------------------------------ | -------------------------------------------------------- |
| `zentao_list_comments`                                                   | 从对象详情的 `actions` 读取评论                          |
| `zentao_add_comment`                                                     | 尝试 v1 `POST /actions` 发评论；接口不存在时返回明确失败 |
| `zentao_read_file`                                                       | 读取附件，超过 2MB 只返回前一段                          |
| `zentao_upload_file`                                                     | multipart 上传并关联 bug/story/task/testcase             |
| `zentao_list_departments` / `zentao_list_modules` / `zentao_list_groups` | 走 v1                                                    |

### 写操作

开启写模式后可用：`zentao_create_task`、`zentao_update_task`、`zentao_start_task`、`zentao_finish_task`、`zentao_close_task`、`zentao_activate_task`、`zentao_pause_task`、`zentao_restart_task`、`zentao_create_bug`、`zentao_update_bug`、`zentao_resolve_bug`、`zentao_close_bug`、`zentao_activate_bug`、`zentao_confirm_bug`、`zentao_create_story`、`zentao_update_story`、`zentao_change_story`、`zentao_close_story`、`zentao_activate_story`、`zentao_run_testcase`、`zentao_add_task_effort`、`zentao_link_plan_stories`。

### 通用 API

| 工具                    | 说明                                                |
| ----------------------- | --------------------------------------------------- |
| `zentao_list_endpoints` | 列出端点目录（含附件上传/读取）                     |
| `zentao_api_read`       | 调用任意 GET 端点                                   |
| `zentao_api_write`      | 调用任意 JSON 写端点；上传请用 `zentao_upload_file` |

## Resources 与 prompts

- Resources：`zentao://task/{id}`、`zentao://bug/{id}`、`zentao://story/{id}`、`zentao://product/{id}`、`zentao://project/{id}`、`zentao://testcase/{id}`
- Prompts：`zentao_my_bugs`、`zentao_daily_report`、`zentao_triage_bug`

## 配置

通过环境变量配置，不要把 Token 或密码写进仓库。

| 变量                  | 必填 | 说明                                                             |
| --------------------- | ---- | ---------------------------------------------------------------- |
| `ZENTAO_BASE_URL`     | 是   | v2 API 根地址，例如 `https://your-zentao.example.com/api.php/v2` |
| `ZENTAO_TOKEN`        | 否   | 直接使用已有 Token                                               |
| `ZENTAO_ACCOUNT`      | 否   | 禅道账号                                                         |
| `ZENTAO_PASSWORD`     | 否   | 和账号一起配置时自动登录                                         |
| `ZENTAO_WEB_URL`      | 否   | 用于生成对象链接                                                 |
| `ZENTAO_TIMEOUT_MS`   | 否   | 默认 `60000`                                                     |
| `ZENTAO_CONCURRENCY`  | 否   | 默认 `4`                                                         |
| `ZENTAO_ENABLE_WRITE` | 否   | 设为 `1` / `true` 才允许写操作                                   |

## 接入 MCP 客户端

```json
{
  "mcpServers": {
    "zentao": {
      "command": "bun",
      "args": ["run", "C:\\WS\\mcp-toys\\servers\\zentao-v2-mcp\\src\\index.ts"],
      "env": {
        "ZENTAO_BASE_URL": "https://your-zentao.example.com/api.php/v2",
        "ZENTAO_ACCOUNT": "your-account",
        "ZENTAO_WEB_URL": "https://your-zentao.example.com"
      }
    }
  }
}
```

需要写操作时在 `env` 里加 `"ZENTAO_ENABLE_WRITE": "1"`。

## 已知限制

- 任务列表只能按执行查；Bug 列表只能按产品查，`browseType=assignedtome` 不可靠，所以在本地过滤。
- 官方 v2 没有项目/版本/发布/测试单详情 GET。
- 独立发评论没有稳定的 Token REST 入口；`zentao_add_comment` 只尝试 v1 `/actions`。
- 用户列表在部分账号上会 403。
- 文档/Wiki 写入、看板、全局搜索没有接到稳定接口，未做成工具。
- 仓库不包含 token-relay 实现。

## 开发

```powershell
bun install
bun run check
bun test
```

测试使用 `Bun.serve` 起本地 mock API，不会访问真实禅道。
