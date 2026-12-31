# feishu-work-mcp

飞书开放平台的 MCP server，用 Bun + TypeScript 编写，默认走 stdio，可直接接入 Claude Code、Cursor、VS Code 等 MCP 客户端。

底层客户端在 [`packages/feishu-client`](../../packages/feishu-client/README.md)，可以被 CLI 或其他代码复用。

## 工具

### 身份与通讯录

| 工具               | 说明                                        |
| ------------------ | ------------------------------------------- |
| `feishu_whoami`    | 检查 API 连通性，返回当前身份（用户或应用） |
| `feishu_find_user` | 按姓名/邮箱/手机号查用户，返回 open_id      |

### 消息

| 工具                   | 说明                                                  |
| ---------------------- | ----------------------------------------------------- |
| `feishu_list_chats`    | 列出当前身份所在的群聊                                |
| `feishu_list_messages` | 读取群/单聊最近消息（机器人必须在群里）               |
| `feishu_send_message`  | 以机器人身份发文本或卡片；需要写权限和 `confirm=true` |
| `feishu_reply_message` | 回复指定消息，可回复到话题内；同样受写权限保护        |

### 文档与知识库

| 工具                      | 说明                                                       |
| ------------------------- | ---------------------------------------------------------- |
| `feishu_read_doc`         | 读 docx 纯文本正文和标题，支持 wiki 链接                   |
| `feishu_append_doc`       | 把 Markdown 转成文档块追加到 docx 末尾                     |
| `feishu_create_doc`       | 新建 docx 文档，可同时写入 Markdown 正文                   |
| `feishu_list_doc_blocks`  | 以结构化块读取文档，定位 blockId，支持续页                 |
| `feishu_update_doc_block` | 覆盖文本类块的文字；需要写权限和 `confirm=true`            |
| `feishu_delete_doc_block` | 删除指定块；需要写权限和 `confirm=true`                    |
| `feishu_search_docs`      | 搜索云文档（需要 user token），支持 offset 翻页            |
| `feishu_wiki_search`      | 搜索 Wiki 节点，返回 nodeToken/objToken（需要 user token） |

### 评论

| 工具                     | 说明                                                      |
| ------------------------ | --------------------------------------------------------- |
| `feishu_list_comments`   | 读取文档评论和回复，可按全文/局部、是否解决过滤，支持续页 |
| `feishu_create_comment`  | 添加全文评论（doc/docx）；需要写权限和 `confirm=true`     |
| `feishu_reply_comment`   | 回复某条评论；需要写权限和 `confirm=true`                 |
| `feishu_resolve_comment` | 解决或恢复评论；需要写权限和 `confirm=true`               |

### 任务

| 工具                   | 说明                                            |
| ---------------------- | ----------------------------------------------- |
| `feishu_list_my_tasks` | 列出“我负责的”任务（需要 user token）           |
| `feishu_create_task`   | 创建任务，可设截止时间、负责人和关注人          |
| `feishu_complete_task` | 标记任务完成，或传 `completed=false` 恢复未完成 |

### 日历

| 工具                  | 说明                                        |
| --------------------- | ------------------------------------------- |
| `feishu_list_events`  | 列出日历日程，默认当前用户主日历和未来 7 天 |
| `feishu_create_event` | 创建日程并邀请参与人（需要 user token）     |
| `feishu_freebusy`     | 查询用户主日历的忙闲时段                    |

### 电子表格

| 工具                 | 说明                                                |
| -------------------- | --------------------------------------------------- |
| `feishu_list_sheets` | 列出工作表，返回 sheetId、标题和行列数              |
| `feishu_read_sheet`  | 读取指定区域的值；默认按 500 行 / 5 万字符截断      |
| `feishu_write_sheet` | 把二维数组写入指定区域；需要写权限和 `confirm=true` |

### 多维表格

| 工具                            | 说明                   |
| ------------------------------- | ---------------------- |
| `feishu_bitable_list_tables`    | 列出多维表格里的数据表 |
| `feishu_bitable_search_records` | 按条件搜索记录         |
| `feishu_bitable_create_record`  | 新增一条记录           |
| `feishu_bitable_update_record`  | 按 record_id 更新记录  |

### 云空间

| 工具                                  | 说明                                                      |
| ------------------------------------- | --------------------------------------------------------- |
| `feishu_list_drive_files`             | 列出文件夹中的文件和文件夹，默认根目录，支持续页          |
| `feishu_create_drive_folder`          | 新建文件夹；需要写权限和 `confirm=true`                   |
| `feishu_move_drive_file`              | 移动文件或文件夹；需要写权限和 `confirm=true`             |
| `feishu_delete_drive_file`            | 删除文件或文件夹（进回收站）；需要写权限和 `confirm=true` |
| `feishu_upload_drive_file`            | 上传本机文件（≤20 MB）；需要写权限和 `confirm=true`       |
| `feishu_download_drive_file`          | 下载普通文件到本机；默认不覆盖已存在文件                  |
| `feishu_subscribe_drive_events`       | 订阅云文档事件；需要写权限和 `confirm=true`               |
| `feishu_get_drive_event_subscription` | 查询云文档事件订阅状态                                    |
| `feishu_unsubscribe_drive_events`     | 取消订阅云文档事件；需要写权限和 `confirm=true`           |

### 审批

| 工具                              | 说明                                                     |
| --------------------------------- | -------------------------------------------------------- |
| `feishu_get_approval_definition`  | 查看审批定义的名称、表单和节点（应用身份）               |
| `feishu_list_approval_instances`  | 按审批定义和时间区间批量获取实例 code，支持续页          |
| `feishu_get_approval_instance`    | 获取实例详情：状态、表单、任务、评论、时间线（应用身份） |
| `feishu_query_approval_instances` | 按用户/定义/实例/状态/时间查询实例列表，支持续页         |

### 工作流工具

| 操作                 | 工具                                                                       |
| -------------------- | -------------------------------------------------------------------------- |
| 修改任务及成员       | `feishu_update_task`、`feishu_change_task_members`                         |
| 子任务、批量任务     | `feishu_create_subtask`、`feishu_batch_create_tasks`                       |
| 日程改期、取消、补邀 | `feishu_update_event`、`feishu_cancel_event`、`feishu_invite_attendees`    |
| 多维表格批量处理     | `feishu_bitable_batch_records`                                             |
| 云空间异步查询       | `feishu_drive_task_status`                                                 |
| 提交导出、查询、下载 | `feishu_export_document`、`feishu_export_status`、`feishu_download_export` |

日程创建后如邀请失败，请拿已有日程 ID 补邀。对异步任务保留服务返回的任务 ID 或导出票据，通过对应查询工具续查。批量创建如部分完成，请先核对已成功项。

> 事件订阅只是打开云文档的订阅开关。stdio MCP server 本身不能接收飞书的事件推送，要真正收到事件，还需要在飞书开发者后台配置请求地址并部署一个 HTTP 服务。

> 支持续页的列表工具会返回 `nextPageToken`，可以原样传给下一次调用的 `pageToken`；`feishu_search_docs` 用 `nextOffset` 作为下一次的 `offset`。

## 配置

| 变量                        | 必填 | 说明                                                                       |
| --------------------------- | ---- | -------------------------------------------------------------------------- |
| `FEISHU_APP_ID`             | 是*  | 自建应用 App ID                                                            |
| `FEISHU_APP_SECRET`         | 是*  | 自建应用 App Secret                                                        |
| `FEISHU_BASE_URL`           | 否   | 默认 `https://open.feishu.cn`                                              |
| `FEISHU_WEB_URL`            | 否   | 租户 Web 地址，用于生成文档链接                                            |
| `FEISHU_USER_TOKEN`         | 否   | 静态 user_access_token；不配则读本地 OAuth token 文件                      |
| `FEISHU_TOKEN_MODE`         | 否   | `auto`（默认）/ `user` / `tenant`                                          |
| `FEISHU_OAUTH_REDIRECT_URI` | 否   | OAuth 回调默认为 `http://localhost:17341/callback`，需要在飞书登记同一 URL |
| `FEISHU_DOWNLOAD_ROOT`      | 否   | 下载根目录，默认使用工作目录                                               |
| `FEISHU_DOWNLOAD_MAX_BYTES` | 否   | 每个下载文件的字节上限，默认 104857600                                     |
| `MCP_RESULT_MODE`           | 否   | 设为 `compact` 可精简列表的文本摘要，程序读取结构化结果                    |
| `FEISHU_ENABLE_WRITE`       | 否   | 设为 `1` / `true` 才允许所有写工具                                         |
| `FEISHU_TIMEOUT_MS`         | 否   | 单次请求超时，默认 `30000`                                                 |
| `FEISHU_TOKEN_FILE`         | 否   | OAuth token 文件路径                                                       |

\* 使用本地 OAuth 登录或 tenant 调用时必须配置。

## 接入 MCP 客户端

以 Claude Code 的 `mcpServers` 配置为例（Windows 路径）：

```json
{
  "mcpServers": {
    "feishu": {
      "command": "bun",
      "args": ["run", "C:\\WS\\mcp-toys\\servers\\feishu-work-mcp\\src\\index.ts"],
      "env": {
        "FEISHU_APP_ID": "cli_xxx",
        "FEISHU_APP_SECRET": "xxx",
        "FEISHU_WEB_URL": "https://example.feishu.cn"
      }
    }
  }
}
```

需要写操作时在 `env` 里加 `"FEISHU_ENABLE_WRITE": "1"`。

如果要用用户身份搜文档/读数据，先在客户端包里登录（同样需要设置 `FEISHU_APP_ID` 和 `FEISHU_APP_SECRET`）：

```powershell
cd packages/feishu-client
bun run login
```

然后正常启动 MCP server；它会自动读取 `~/.config/mcp-toys/feishu/<app_id>.json`，过期时用 refresh token 刷新。

### 真机 smoke test

登录后可以在客户端包里跑一遍只读检查：

```powershell
cd packages/feishu-client
bun run smoke
```

脚本会检查身份、群列表、云空间根目录；有 user token 时再检查“我的任务”和主日历。还可以用环境变量带上真实资源：

- `FEISHU_SMOKE_DOC`：docx token 或链接
- `FEISHU_SMOKE_SHEET`：电子表格 token 或链接
- `FEISHU_SMOKE_BASE` / `FEISHU_SMOKE_BASE_TABLE`：多维表格 token 和可选 table_id

脚本只读，不会写入或上传。

调试工具可以用 MCP Inspector：

```powershell
bunx @modelcontextprotocol/inspector bun run src/index.ts
```

## 权限清单

在飞书开发者后台「权限管理」里按需开通：同一个权限分「应用身份」和「用户身份」两种，OAuth 用户登录还要单独开通「用户身份权限」，并把 scope 写进 `FEISHU_OAUTH_SCOPE`。正式企业改完权限要**发版审核**才生效，测试企业即时生效。常见权限（以后台实际文案为准）：

- 消息：发送消息、回复消息、读取群消息、获取群列表/群成员。
- 云文档：读取/编辑 docx、新建 docx、读取/删除文档块、搜索云文档、搜索 Wiki（搜索需要 user token）。
- 评论：读取、添加、回复、解决云文档评论。
- 电子表格：列出工作表、读取/写入单元格。
- 多维表格：读取/编辑 Base 记录。
- 任务：查看“我负责的”任务、创建/更新任务（需要 user token）。
- 日历：读取主日历和日程、创建日程、查询忙闲（主日历和写日程需要 user token）。
- 云空间：读取文件夹清单、新建/移动/删除文件或文件夹、上传/下载文件、订阅云文档事件。
- 审批：查看审批定义、批量获取/查询/查看审批实例（应用身份）。
- 通讯录：通过邮箱/手机号获取用户 ID、搜索员工；姓名/邮箱/手机号字段可能还需要单独的字段权限。
- 知识库：读取 wiki 节点（读 wiki 文档时用）。
- `offline_access`：本地 OAuth 刷新 token 必需。

应用身份读用户文档时，需要把应用加为文档/Base 的协作者；机器人发消息前要进群，或用户要在应用可用范围内。OAuth 的回调地址必须在「安全设置 - 重定向 URL」登记。

## 写操作

默认只读。远程写入需要设置 `FEISHU_ENABLE_WRITE=1`。下表及上文提到的确认均需要同时携带 `previewId`。

1. 先用完整业务参数调用，省略 `confirm`。核对预览的身份类型、目标、影响和未验证条件。部分预览会发起只读查询。
2. 在同一服务实例中，使用相同业务参数追加 `confirm: true` 和返回的 `previewId`。预览最多保存 256 份，有效期 5 分钟，只能使用一次。删除文档块时会重新核对版本和位置。变更后请重新预览。
3. 写入超时或响应无效时先查看远程结果，避免重复执行。预览 ID 仅绑定本次参数和服务端校验的状态，客户端仍须让操作者审阅。

电子表格区域写入、多维表格单条及批量更新会读取原值。检查预览中的 `before.checked`、`before.overwritten`、`before.changes` 和 `before.truncated`。变更示例最多 100 项。确认时服务会重读，原值或已绑定的版本变化时需要重新预览。写入后再次核对，遇到 `partial` 或 `needsReview` 先查目标。重读和远端写入之间仍可能出现并发修改。

创建或更新日程时，无偏移的本地时间按指定 IANA 时区解释，默认 `Asia/Shanghai`。夏令时跳跃或重复的本地时间请显式给出偏移。在预览中核对 `times.startUtc` 与 `times.endUtc`。

`feishu_download_drive_file` 和 `feishu_download_export` 写入本机。直连时不依赖远程写入开关。默认禁止覆盖，开启覆盖时需要先预览、再确认。直连新建文件时省略 `confirm` 会立即下载，传 `confirm: false` 可先预览。经过管理中心或导出网关时，新建与覆盖都需要启用写工具并预览确认。请配置专门的 `FEISHU_DOWNLOAD_ROOT`。

## 已知限制

- 读群消息、发消息、回复消息只支持机器人身份，机器人必须在群里；读不到用户所有群的历史消息。
- 云文档搜索和 Wiki 搜索只支持 user token；云文档搜索的 `offset + count` 必须小于 200。
- 任务列表目前只支持“我负责的”，不支持任务清单和子任务的完整管理。
- 日历带 `startTime`/`endTime` 查日程时接口不分页，结果可能被 `limit` 截断。
- 文档写入只支持 docx；块编辑只能覆盖文本类块的文字，会丢失块内原有富文本样式。块删除一次删一个块，客户端会扫描块列表定位父块和位置（最多约 1 万个块），不能删除文档根块。
- 评论新建只支持 doc/docx 的全文评论；读取/回复/解决支持 doc/docx/sheet/file/slides。飞书不允许回复全文评论（错误码 1069302），`feishu_reply_comment` 只对局部评论有效。
- 云文档事件订阅只负责打开/关闭订阅开关；stdio MCP server 收不到事件推送，需要另配 HTTP 回调服务。
- 云空间上传单文件不超过 20 MB，且只上传到我的空间文件夹；普通文件直接下载，在线文档先提交导出并查询结果。用 user token 时是用户“我的空间”，用 tenant token 时是应用自己的空间。删除文件或文件夹后进入回收站；移动/删除文件夹可能返回异步 task_id。
- 审批工具目前只读（定义、实例列表、实例详情、条件查询），不包含发起、同意、拒绝、转交等写操作；审批接口只支持 tenant token。
- Markdown 转文档块由飞书完成，复杂块可能转换不完整，图片需要另行上传素材。
- 电子表格按 range 读写值，不处理单元格样式、批注和公式重算；读取结果默认按 500 行 / 5 万字符截断。飞书写入接口不接受布尔值，客户端会把 `true`/`false` 写成字符串。
- 列表接口可以靠 `nextPageToken` 续页，但单次仍受 `limit` 上限约束；文档搜索用 `nextOffset`。
- 多维表格的字段值格式按飞书类型填写：日期用毫秒时间戳，人员用 open_id，多选/附件用数组。
- 飞书 ID 体系较绕：用户用 `open_id`，群用 `chat_id`，文档用 `document_id`，Base 用 `app_token + table_id`。工具返回值里都带了对应字段。

## 开发

在仓库根目录执行：

```powershell
bun install
bun run check
bun test
```

测试使用 `Bun.serve` 起本地 mock API，不会访问真实飞书。
