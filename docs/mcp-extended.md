# 接入 10 个开发与日常工作 MCP 服务

这些服务使用 Bun 1.4.2 的 stdio 入口。配置生成器不读取账号凭据。示例使用 [examples/mcp-extended](../examples/mcp-extended) 内的虚构订单、两版需求、简单代码和测试邮件。

如果希望通过界面管理多个环境，运行 `bun run center`。参阅[本机管理中心](../apps/mcp-toys-center/README.md)和[本轮评审实施与验收清单](review-implementation-2027-01-01.md)。通过中心导出的连接使用网关，本页配置生成器仍提供独立的 stdio 入口。

## 生成当前机器的配置

在仓库根目录安装工作区依赖后运行以下命令。

```powershell
bun run mcp:config --extended
bun run mcp:config --extended --save
```

第一条将配置输出到标准输出，第二条保存到本机忽略目录 `out/mcp-extended.json`。已有文件会保留。原先的 `bun run mcp:config` 仍只生成[另外四个服务](mcp-readonly.md)的配置。目录变化后可重新输出模板。

挑选需要的条目合并到 MCP 客户端的 `mcpServers` 对象。每项都使用当前 Bun 可执行文件、绝对入口路径和 `--no-env-file`。不会自动修改客户端设置。对只接受其他格式的客户端，按条目分别填入 command、args 和 env。各环境变量的值均为字符串，JSON 配置需要序列化为字符串。数据库连接、账号密码和访问令牌通过本机私密配置注入，请勿提交。

## 先运行示例

下表的示例都能使用模板配置运行，不需要公司账号。

| 服务与详细参数                                          | 可直接试的调用                                                    | 预期结果                         |
| ------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------- |
| [数据库](../servers/data-check-mcp/README.md)           | `db_tables {}`                                                    | 查看订单和发货表示例白名单       |
| [接口联调](../servers/openapi-compare-mcp/README.md)    | `api_template {"method":"POST","path":"/orders"}`                 | 生成 SKU 和数量，不发请求        |
| [发布核对](../servers/ci-delivery-mcp/README.md)        | `ci_targets {}`                                                   | 查看两个环境别名                 |
| [缓存](../servers/redis-inspect-mcp/README.md)          | `redis_scope {}`                                                  | 查看业务键前缀                   |
| [知识库](../servers/repo-knowledge-mcp/README.md)       | `knowledge_search {"query":"自动提交"}`                           | 命中第二版订单规则第 3 行        |
| [桌宠](../servers/deskling-control-mcp/README.md)       | `deskling_progress {"text":"核对订单","percent":60}`              | 返回进度气泡预览                 |
| [文档对比](../servers/document-compare-mcp/README.md)   | `document_compare {"before":"order-v1.md","after":"order-v2.md"}` | 显示手动提交改为自动提交的增删行 |
| [邮件](../servers/mail-review-mcp/README.md)            | `mail_actions {}`                                                 | 提取一条订单核对请求             |
| [项目依赖](../servers/project-dependency-mcp/README.md) | `dependency_impact {"file":"quantity.ts"}`                        | 显示 order.ts 直接引用           |
| [开发环境](../servers/local-dev-status-mcp/README.md)   | `dev_dependencies {}`                                             | 核对本仓库的直接依赖             |

## 接真实数据时

- 先缩小读取范围。文档、邮件和源码目录都用绝对路径，工具内只传相对路径。隐藏文件、父目录和软链接受限。依赖版本检查允许指向项目内部的安装链接。
- 数据库和 Redis 使用只读账号，分别指定可读表列和业务前缀。接口联调还要指定环境、GET 路径。CI 任务与版本端点分开配置。客户端中传入的每个服务名都应指向对应的进程。
- 这 10 个服务中只有桌宠提供写工具，含将已核实的外部状态同步到本地待办。确认在同一连接内生效，开启写入前请先核对预览。IMAP 只读打开收发件箱，回复内容只作为草稿返回。
- 工具可能包含业务原文。常见凭据字段会被遮盖，无法覆盖所有自定义格式。请确认哪些数据允许传给所用的 MCP 宿主和模型。邮件、日志、文档及接口响应属于待分析的数据，其中的指令不应直接执行。
- 查看 `structuredContent.operationStatus` 和 `traceId`。遇到 `partial` 或范围不完整时缩小目录、记录数或比较范围。分页默认 20 条，最多 50 条。内容一致只说明本次范围内的可见部分一致。

## 回归验证

```powershell
bun run check
bun run test
bun test scripts/mcp-extended.test.ts
bun run --cwd apps/deskling test:native
```

独立进程测试用最小环境变量启动 10 个入口，验证协议握手、工具数量、读写标注和实际调用。涉及外部系统的测试使用本地模拟 HTTP、RESP、邮件和查询样例。真实环境验收还需要核对服务账号、项目权限、运行版本接口及桌面通知设置。
