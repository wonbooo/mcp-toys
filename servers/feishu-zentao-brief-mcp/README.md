# feishu-zentao-brief-mcp

将飞书任务和日程与禅道个人工作放在同一份简报中。独立复用两个客户端，无需先启动其他 MCP。所有工具只读取业务数据，报告以草稿返回，不会发送消息或修改任务。登录和令牌续期沿用现有客户端行为。

```powershell
bun run --cwd servers/feishu-zentao-brief-mcp start
```

## 连接

- 飞书使用 `FEISHU_USER_TOKEN`，或通过 `FEISHU_APP_ID`、`FEISHU_APP_SECRET` 与已完成 OAuth 的本地用户令牌文件接入。需用户任务和日历读取权限。参考[飞书客户端](../../packages/feishu-client/README.md)。
- 禅道使用 `ZENTAO_BASE_URL` 和 `ZENTAO_TOKEN`，或账号密码登录。查询指派给本人的 Bug 和本人完成的任务需要 `ZENTAO_ACCOUNT`。它应与登录身份一致。
- 可只配置一个平台。调用时用 `sources` 选取已接入的来源。缺少配置、部分执行无权限或超出范围时查看 `coverage`、`partial` 和 `agenda`。请勿把未查到的范围视为零条。

## 工具

| 工具               | 用途                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `work_sources`     | 本地检查配置是否齐全，无需联网，不显示凭据                                                                |
| `work_daily_brief` | 合并飞书日程和任务、禅道待处理任务和激活 Bug。按逾期、指定日期到期、未来、未排期分组                      |
| `work_focus_slots` | 合并选定日历中的重叠忙碌时段，排除取消和空闲事件，寻找连续的可用时间。列表不完整时返回 `focusSlots: null` |
| `work_report`      | 按实际完成记录生成 Markdown 草稿，支持 1 至 31 天，含首尾日期                                             |

例如，调用 `work_daily_brief` 只查日程和禅道任务。省略日期时使用所选时区的今天。

```json
{
  "sources": ["feishu_calendar", "zentao_tasks"],
  "timezone": "Asia/Shanghai",
  "workStart": "09:30",
  "workEnd": "18:00",
  "minMinutes": 60
}
```

调用 `work_report` 整理一周的完成记录。

```json
{ "start": "2026-12-21", "end": "2026-12-27", "sources": ["feishu_tasks", "zentao_tasks"] }
```

日程按指定日期查询，待处理项使用当前状态。飞书完成记录表示自己负责的任务已完成，无法证明由本人操作。禅道按 `finishedBy` 与实例记录的完成日期筛选，建议使用与实例一致的时区。不会按同名标题合并两个平台的事项。

单次查询最多取 1000 条飞书任务、300 个日程。禅道默认扫描最多 25 个产品及 25 个执行，每类最多取 200 个匹配项，可用 `maxSources` 提高扫描范围。简报中每组的 `omitted` 为展示省略数。可用原有飞书和禅道工具继续查看细节。
