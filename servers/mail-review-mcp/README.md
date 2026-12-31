# 邮件阅读与回复草稿

查邮件、提取待办、筛选可能未回复的邮件并起草回复。

从仓库根目录运行 `bun run --cwd servers/mail-review-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

默认读取本地 EML。将 `MAIL_ROOT` 指向已导出的邮件目录，`MAIL_SELF` 设为自己的发件地址，多个别名用逗号分隔。建议同时放入收件与已发邮件。每次最多 200 个文件。

使用邮箱时把 `MAIL_SOURCE` 改为 `imap`。配置 `MAIL_IMAP_HOST`、`MAIL_IMAP_USER`、`MAIL_IMAP_PASSWORD` 和 `MAIL_SENT_FOLDER`，可用 `MAIL_INBOX` 修改默认的 INBOX。通过 TLS 993 只读打开两个文件夹，每个取最近 50 封范围。两种模式均限制单封 1 MB、总计 20 MB，超限或失败会标记范围不完整。

| 工具              | 用法                                                                              |
| ----------------- | --------------------------------------------------------------------------------- |
| `mail_search`     | `{"query":"Order demo"}`，IMAP 默认搜主题及发件人，正文检索传 `includeBody: true` |
| `mail_read`       | `{"id":"搜索返回的编号"}`，每次 5000 字符，支持 offset                            |
| `mail_actions`    | 按中英文常见指令词给出待办候选，略过常见的引用行                                  |
| `mail_unanswered` | 通过已发邮件的 In-Reply-To 和 References 核对收件的 Message-ID                    |
| `mail_draft`      | `{"id":"收件编号","notes":"已核对数量，明早同步。"}`                              |

IMAP 检索和未回复判断默认只取邮件头，服务进程会缓存 20 秒。传 `refresh: true` 可刷新。读取和起草回复时按文件夹、UIDVALIDITY 和 UID 定位目标正文。提取待办或启用正文检索时会读取范围内的正文。EML 仍解析本地文件。

`mail_unanswered` 可选 `heuristic: true`。当没有引用头证据时，最多列出 3 封同主题、联系人匹配且来信后 30 天内的候选回复。候选项标为 `verified: false`，需要人工核实。未回复判断仅覆盖本次扫描。缺少引用头、旧邮件或发件副本时可能误判。草稿用主题、待办候选和答复要点拼成，需人工确认收件人及内容。没有发送、写回、打开附件或加载远程图片的工具。
