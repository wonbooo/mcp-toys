# git-delivery-mcp

通过本机 Git 查询工单、分支和版本差异。只允许访问配置中的工作树，支持普通仓库及 Git worktree。不会提交、切换分支、推送或主动拉取远端。

## 启动

```powershell
$env:GIT_DELIVERY_ROOT = "D:\code\project"
bun run --cwd servers/git-delivery-mcp start
```

多个仓库用 `GIT_DELIVERY_REPOS` 指定 JSON 对象。它优先于 `GIT_DELIVERY_ROOT`，有多个仓库时通过 `repo` 参数选择别名。

```powershell
$env:GIT_DELIVERY_REPOS = '{"backend":"D:/code/backend","web":"D:/code/web"}'
```

## 工具

| 名称                    | 使用方式                                                                         |
| ----------------------- | -------------------------------------------------------------------------------- |
| `git_delivery_overview` | 看当前分支、上游、本地领先落后和改动数量，可不指定仓库                           |
| `git_delivery_refs`     | 按 `filter` 查分支、远端跟踪分支和标签                                           |
| `git_delivery_history`  | 按编号 `ticket` 或字面量 `keyword`、作者和时间段查提交，默认不含合并             |
| `git_delivery_issue`    | 先按完整数字编号查提交，再核对各目标分支                                         |
| `git_delivery_verify`   | 已知提交时，传 `commits` 与 `refs` 检查包含关系                                  |
| `git_delivery_compare`  | 指定 `base` 和 `head` 比较两端快照，按文件分页，额外列出最近 12 个 head 独有提交 |

例如调用 `git_delivery_issue`。分支名和工单号按本地实际情况填写。

```json
{
  "ticket": "12345",
  "ref": "dev",
  "refs": ["origin/test", "origin/prod"],
  "checkPatch": true
}
```

查询返回 `contained`、`equivalent_patch`、`not_contained` 或 `unknown`。补丁检查默认关闭，启用后只检查单父提交。浅克隆缺少历史和目标引用无效时会提示未知。压缩合并、冲突修改、后续回滚都可能影响判断，不能用分支包含关系证明已部署。

时间过滤使用提交者时间，结果 `at` 为作者时间。编号依据提交说明匹配，请核对同号事项。仅使用受信任仓库，提交说明和路径会返回给 MCP 宿主。启动配置见[联合示例](../../docs/mcp-readonly.md)。
