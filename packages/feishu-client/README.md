# feishu-client

飞书 OpenAPI 的薄客户端，用 Bun + TypeScript 编写，不依赖 MCP。MCP server 在 [`servers/feishu-work-mcp`](../../servers/feishu-work-mcp)，CLI 或其他代码也可以直接复用这个包。

## 认证模型

| 模式                  | 适合                                              | 说明                                                            |
| --------------------- | ------------------------------------------------- | --------------------------------------------------------------- |
| `user_access_token`   | 搜云文档/Wiki、读我的任务/主日历、写用户文档/表格 | 本地 OAuth 一次，access token 约 2 小时，refresh token 约 30 天 |
| `tenant_access_token` | 机器人发消息、应用自己的文档                      | 读用户文档需要把应用加为文档协作者；机器人必须在群里            |

`tokenMode=auto`（默认）会优先用 user token，没有可用的 user token 时退到 tenant token。IM 的发消息/读消息接口只支持 tenant token，客户端会在这些方法里强制使用机器人身份；任务列表、云文档/Wiki 搜索、主日历和创建日程强制使用 user token。

## 配置

| 变量                        | 必填 | 说明                                                                      |
| --------------------------- | ---- | ------------------------------------------------------------------------- |
| `FEISHU_APP_ID`             | 是*  | 自建应用 App ID                                                           |
| `FEISHU_APP_SECRET`         | 是*  | 自建应用 App Secret                                                       |
| `FEISHU_BASE_URL`           | 否   | 默认 `https://open.feishu.cn`；Lark 国际版用 `https://open.larksuite.com` |
| `FEISHU_WEB_URL`            | 否   | 租户 Web 地址，例如 `https://example.feishu.cn`，用于生成文档链接         |
| `FEISHU_USER_TOKEN`         | 否   | 静态 user_access_token，优先级高于本地 token 文件；约 2 小时过期          |
| `FEISHU_TOKEN_MODE`         | 否   | `auto`（默认）/ `user` / `tenant`                                         |
| `FEISHU_TIMEOUT_MS`         | 否   | 单次请求超时，默认 `30000`                                                |
| `FEISHU_TOKEN_FILE`         | 否   | user token 存储路径；默认 `~/.config/mcp-toys/feishu/<app_id>.json`       |
| `FEISHU_OAUTH_REDIRECT_URI` | 否   | OAuth 回调，默认 `http://localhost:17341/callback`                        |
| `FEISHU_OAUTH_SCOPE`        | 否   | 授权 scope；默认使用应用已开通的全部权限                                  |
| `FEISHU_OAUTH_TOKEN_URL`    | 否   | 默认 `<baseUrl>/open-apis/authen/v2/oauth/token`                          |
| `FEISHU_AUTH_URL`           | 否   | 默认 `https://accounts.feishu.cn/open-apis/authen/v1/authorize`           |

\* 使用本地 OAuth 登录或刷新 token 时必须配置；只做 tenant 调用也必须有。

## 登录

先在飞书开发者后台的「安全设置 - 重定向 URL」里登记回调地址（默认 `http://localhost:17341/callback`），并给应用开通 `offline_access` 以及业务权限。运行前确保当前 shell 已设置 `FEISHU_APP_ID` 和 `FEISHU_APP_SECRET`。

```powershell
cd packages/feishu-client
bun run login
```

命令会打开浏览器，授权成功后把 user token 写到本地文件；之后启动 MCP server 会自动读取并在过期时刷新。清除本地 token：

```powershell
bun run logout
```

token 文件包含 refresh token，不要提交到仓库或发到聊天里。

## 用法

```ts
import { FeishuClient, loadClientConfig } from "feishu-client";

const client = new FeishuClient(loadClientConfig());

const me = await client.identity.whoami();
const doc = await client.docs.readDocument("https://example.feishu.cn/docx/<token>");
const tables = await client.bitable.listTables("https://example.feishu.cn/base/<app_token>");
const records = await client.bitable.searchRecords({
  appToken: "<app_token>",
  tableId: "<table_id>",
  filter: {
    conjunction: "and",
    conditions: [{ field_name: "状态", operator: "is", value: ["进行中"] }],
  },
});
await client.im.sendMessage({
  receiveId: "<chat_id>",
  receiveIdType: "chat_id",
  msgType: "text",
  content: JSON.stringify({ text: "来自 MCP 的消息" }),
});

const tasks = await client.task.listMyTasks({ completed: false });
const events = await client.calendar.listEvents({
  startTime: "2026-12-05T00:00:00+08:00",
  endTime: "2026-12-06T00:00:00+08:00",
});
const sheets = await client.sheets.listSheets({
  spreadsheet: "https://example.feishu.cn/sheets/<token>",
});
const sheet = await client.sheets.readValues({
  spreadsheet: "https://example.feishu.cn/sheets/<token>?sheet=<sheet_id>",
  range: "A1:D10",
});
const found = await client.docs.searchDocuments({ query: "周报", count: 10 });
const blocks = await client.docs.listBlocks({ document: "<docx_token>", limit: 50 });
await client.docs.updateBlockText({
  document: "<docx_token>",
  blockId: "<block_id>",
  text: "更新后的文字",
});
const uploaded = await client.drive.uploadFile({ filePath: "./report.pdf" });
await client.drive.downloadFile({
  fileToken: uploaded.fileToken,
  outputPath: "./report-copy.pdf",
});
const folder = await client.drive.createFolder({ name: "周报归档" });
await client.drive.moveFile({
  fileToken: uploaded.fileToken,
  type: "file",
  folderToken: folder.folderToken,
});
const comments = await client.comments.list({ fileToken: "<docx_token>", fileType: "docx" });
await client.comments.reply({
  fileToken: "<docx_token>",
  fileType: "docx",
  commentId: "<comment_id>",
  text: "收到，今天补充",
});
const approval = await client.approval.getInstance({ instanceId: "<instance_code>" });
const created = await client.bitable.createRecord({
  appToken: "<app_token>",
  tableId: "<table_id>",
  fields: { 标题: "新记录", 状态: "待处理" },
});
```

## 接口限制

- `im/v1/messages` 的发送、回复、读历史消息只支持 tenant token；机器人必须在群里，发给用户时用户要在应用可用范围内。
- `suite/docs-api/search/object`（云文档搜索）和 `wiki/v1/nodes/search`（Wiki 搜索）只支持 user token。云文档搜索响应字段是 `docs_entities`，`offset + count` 必须小于 200。
- `task/v2/tasks` 的列表接口只支持 user token，且 `type` 目前只能是 `my_tasks`（我负责的）；`PATCH` 把 `completed_at` 设为 `"0"` 可恢复未完成。
- `calendar/v4/calendars/primary`（主日历）和创建日程使用 user token；带 `start_time`/`end_time` 查日程时接口不支持分页。
- `sheets/v3/spreadsheets/.../sheets/query` 列出工作表；`sheets/v2` 的 values 接口按 range 读写。range 里的 sheet 前缀可从表格链接的 `?sheet=` 参数补全，写入会覆盖目标区域。
- 文档写入先调 `docx/v1/documents/blocks/convert` 把 Markdown 转块，再用 `blocks/{document_id}/descendant` 插入；转换结果里的 `parent_id`、表格 `merge_info` 要剔除。单次最多插入 1000 个块；Markdown 里的图片需要另行上传素材，不会自动处理。
- 文档块列表走 `docx/v1/documents/{document_id}/blocks`；更新块文字用 `PATCH .../blocks/{block_id}` 的 `update_text_elements`，会覆盖原有富文本样式。删除块用 `DELETE .../blocks/{parent_block_id}/children/batch_delete`；`deleteBlock` 会先扫描块列表找到父块和索引，单次只能删一个块。
- 评论接口按 `file_type` 区分文档类型：新建全文评论只支持 doc/docx，列表/回复/解决支持 doc/docx/sheet/file/slides。评论时间是毫秒时间戳。
- 云空间 `create_folder`、`move`、`DELETE /files/{token}` 分别用于新建、移动、删除；`type` 必须和实际类型一致，删除进回收站，移动/删除文件夹可能返回异步 `task_id`。事件订阅接口中，`file_type=folder` 必须传 `event_type=file.created_in_folder_v1`，其他类型不能传 `event_type`；订阅只打开服务端开关，接收事件仍需自建 webhook。
- 审批接口只支持 tenant token：查看定义 `GET /approval/v4/approvals/{code}`，实例列表 `GET /approval/v4/instances`（返回 `instance_code_list`），实例详情 `GET /approval/v4/instances/{id}`，条件查询 `POST /approval/v4/instances/query`（`user_id`/`approval_code`/`instance_code` 至少一个，时间跨度不超过 30 天）。
- `drive/v1/files` 的下一页字段是 `next_page_token`（请求参数仍是 `page_token`），和其他列表接口不同。
- 上传文件走 `drive/v1/files/upload_all` 的 multipart 表单，单文件上限 20 MB；下载接口只支持普通文件，不支持 docx/sheet/bitable 等在线文档。`auto` 模式下 user token 对应“我的空间”，tenant token 对应应用自己的空间。
- `docx`、`bitable` 同时支持 tenant/user；`auto` 优先 user，tenant 需要文档协作者权限。
- `contact/v3/users/batch_get_id`（邮箱/手机号查人）只支持 tenant token。
- `directory/v1/employees/search` 支持两种身份，但 `required_fields` 里的字段还要单独有字段权限，否则会被静默省略。
- 业务错误码非 0 时抛出 `FeishuError`，带 `code` 和 `log_id`；token 失效会刷新并重试一次。

## Smoke test

配置好 `FEISHU_APP_ID`/`FEISHU_APP_SECRET` 并完成登录后，可以跑一遍只读检查：

```powershell
cd packages/feishu-client
bun run smoke
```

可选真实资源（都是只读）：

- `FEISHU_SMOKE_DOC`：docx token 或链接
- `FEISHU_SMOKE_SHEET`：电子表格 token 或链接
- `FEISHU_SMOKE_BASE` / `FEISHU_SMOKE_BASE_TABLE`：多维表格 token 和可选 table_id

## 测试

在仓库根目录执行 `bun test`。测试用 `Bun.serve` 起本地 mock，不访问真实飞书。
