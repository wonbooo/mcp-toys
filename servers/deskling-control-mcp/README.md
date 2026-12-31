# Deskling 桌宠控制

同步进度、维护待办与定时提醒、提交通知。

从仓库根目录运行 `bun run --cwd servers/deskling-control-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

先启动包含新版[本地控制接口](../../apps/deskling/API.md)的 Deskling。桌面应用和 MCP 分别设置相同的 `DESKLING_CONTROL_TOKEN`，使用至少 24 字节的随机值。只访问本机 17340 端口。

- 在桌面应用中设 `DESKLING_ENABLE_TASKS=1` 并重启，才会开放待办和通知接口。通知仍遵守桌面设置。
- MCP 默认只允许读和预览。要执行写入，在 MCP 进程设 `DESKLING_ENABLE_WRITE=1`。
- 写入先返回预览。在同一连接中用原参数追加 `confirm: true` 与返回的 `previewId` 执行。凭证有效期五分钟，只用一次。待办内容发生变化也需要重新预览。

| 工具                     | 参数示例或用途                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `deskling_status`        | 当前宠物窗口状态                                                                     |
| `deskling_todos`         | `{"done":false,"page":1,"limit":20}`，按完成状态分页                                 |
| `deskling_add_todo`      | `{"text":"核对部署","dueAt":"2030-01-02T10:30:00+08:00"}`，时间可省略                |
| `deskling_complete_todo` | `{"id":"待办编号"}`                                                                  |
| `deskling_sync_todo`     | `{"id":"待办编号","kind":"zentao","externalId":"123","status":"closed","done":true}` |
| `deskling_progress`      | `{"text":"已完成接口测试","percent":75,"pet":"pet"}`                                 |
| `deskling_receipt`       | `{"id":"气泡请求返回的编号"}`                                                        |
| `deskling_notify`        | `{"text":"测试结束"}`                                                                |

新增待办时可用 `meta` 保存分类、优先级、来源和子任务。下例将待办关联到禅道 123。字段限制见[控制接口](../../apps/deskling/API.md#待办与通知)。

```json
{
  "text": "复核 123",
  "meta": {
    "category": "回归",
    "priority": 3,
    "source": { "kind": "zentao", "id": "123", "status": "active" },
    "subtasks": [{ "text": "检查运行版本" }]
  }
}
```

同步前先查看对应的禅道、飞书或邮件记录。用 `deskling_sync_todo` 提交已核实的来源类型、外部编号及状态。工具核对本地绑定，确认时再次读取待办，只有显式传入 `done` 才会一起调整完成状态。此操作只更新本机，不会查询或修改外部系统。

到期提醒依赖桌宠运行及提醒设置。气泡被接收后会返回 `pending`，用回执查看是否执行。通知的 `submitted` 表示已经提交给通知系统。写请求结果未知时请先核对，避免重复提交。
