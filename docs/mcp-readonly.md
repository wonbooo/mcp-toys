# 四个只读 MCP 的接入与试用

这四个服务通过标准输入输出运行。可以只配置其中一项。前三个访问本机，联合简报访问已配置的飞书和禅道。工具返回值会进入 MCP 宿主，请仅开放允许模型读取的目录、仓库和工作账号。

## 生成配置

在仓库根目录使用 Bun 1.4.2。普通安装会执行项目的 Git 钩子准备脚本。已有自定义钩子的工作区可以像下面这样保留原设置。

```powershell
bun install --frozen-lockfile --ignore-scripts
bun run mcp:config
bun run mcp:config --save
```

第二条打印 JSON，第三条将同一模板保存为 `out/mcp-readonly.json`，已有文件会保留。将其中需要的服务合并到宿主的 `mcpServers` 对象。该脚本不修改宿主设置，不读取或输出令牌。换电脑或移动目录后重新生成绝对路径。

| 服务                                                        | 初始范围                                    | 换成业务数据                                     |
| ----------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------ |
| [git-delivery](../servers/git-delivery-mcp/README.md)       | 当前 mcp-toys 仓库                          | 编辑 `GIT_DELIVERY_REPOS` 的别名与仓库绝对路径   |
| [sheet-reconcile](../servers/sheet-reconcile-mcp/README.md) | [两份模拟订单表](../examples/mcp-reconcile) | 将 `SHEET_RECONCILE_ROOT` 改为单独的导出目录     |
| [log-triage](../servers/log-triage-mcp/README.md)           | [两份模拟日志](../examples/mcp-triage)      | 将 `LOG_TRIAGE_ROOT` 改为允许查询的日志目录      |
| [work-brief](../servers/feishu-zentao-brief-mcp/README.md)  | 无内置凭据，未授权时提示缺少的来源          | 给这个进程单独提供飞书、禅道环境变量，可只接一端 |

生成的启动命令使用 `--no-env-file`。请通过宿主凭据配置或进程环境注入所需凭据。其他 MCP 服务的独立环境配置不会自动传给联合简报。

## 试用一笔模拟订单

**第一步，核对出库。** 让模型使用 `sheet_reconcile`。下面是工具参数。

```json
{
  "left": { "file": "orders.csv" },
  "right": { "file": "shipments.csv" },
  "keys": [{ "left": "订单号", "right": "来源单号" }, { "left": "SKU", "right": "商品编码" }],
  "fields": [
    { "left": "应发数量", "right": "实发数", "mode": "decimal" },
    { "left": "应收金额", "right": "实收", "mode": "decimal" }
  ],
  "duplicates": "sum"
}
```

预期有 2 组一致，1 组数量与金额不同，另有左右各 1 组独有。订单 `00017` 的 SKU-A 有两次出库，合计后与订单一致。订单 `00018` 的 SKU-A 少 1 件，少 10 元，分别在左表第 4 行、右表第 5 行。

**第二步，查同一请求。** 用 `log_search` 在 `api.jsonl` 里搜索 `00018`，得到请求号 `demo-18`。再调用 `log_trace`。

```json
{ "files": ["api.jsonl", "stock.txt"], "traceId": "demo-18" }
```

应取到 4 条记录，首末间隔 800 毫秒。库存服务第 2 行记录了申请 2 件、可用 1 件。这里的单据和日志全部为演示数据。

**第三步，核对代码。** 让模型先用 `git_delivery_refs` 查看实际分支，再用 `git_delivery_issue` 核对某个工单编号的提交。若要判断线上是否运行该版本，还需要部署记录。

## 验证

```powershell
bun test ./scripts/mcp-readonly.test.ts
bun run check
bun run test
```

第一条使用独立临时目录启动四个真实 stdio 进程，检查握手、工具发现、只读标记和调用。飞书和禅道的业务联查在模拟 HTTP 服务中验证，不需要在自动化测试里提供真实凭据。
