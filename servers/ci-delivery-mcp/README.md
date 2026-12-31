# 持续集成与发布核对

查 Jenkins、GitLab 构建和日志，核对部署提交与运行版本。

从仓库根目录运行 `bun run --cwd servers/ci-delivery-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

用 `CI_JOBS` 为每个环境指定任务别名。GitLab target 是项目路径或 ID。Jenkins target 是含文件夹的任务路径，为每个环境配置对应的发布任务。

```json
{
  "test": { "provider": "gitlab", "target": "demo/orders", "environment": "test" },
  "prod": { "provider": "jenkins", "target": "demo/deploy", "environment": "prod" }
}
```

按实际使用的服务配置 `GITLAB_URL` 和 `GITLAB_TOKEN`，或 `JENKINS_URL`、`JENKINS_USER` 和 `JENKINS_TOKEN`。URL 填服务根地址，包含反向代理前缀，GitLab 不再追加手写的 `/api/v4`。

| 工具            | 参数举例                              | 返回内容                       |
| --------------- | ------------------------------------- | ------------------------------ |
| `ci_targets`    | `{}`                                  | 任务别名与环境                 |
| `ci_builds`     | `{"alias":"test","limit":10}`         | 最近任务、状态、提交和链接     |
| `ci_log`        | `{"alias":"test","id":99,"lines":40}` | 日志尾部和疑似失败行，流式读取 |
| `ci_deployment` | `{"alias":"prod"}`                    | 最近记录及运行版本             |
| `ci_compare`    | `{"left":"test","right":"prod"}`      | 两环境分别对比记录与运行版本   |

`ci_log` 按流读取，最多传输 128 MB，在内存中保留最后 384000 个字符。窗口起点落在半行时舍弃行首不完整的那一行。返回 `bytes`、`total` 和 `partial`，每行最多显示 1400 个字符。超过传输限额会停止并提示缩小范围。

[GitLab Jobs](https://docs.gitlab.com/api/jobs/) 提供构建和日志，环境核对依据 [Deployments](https://docs.gitlab.com/api/deployments/) 的最近成功记录。[Jenkins Remote API](https://www.jenkins.io/doc/book/using/remote-access-api/) 读取最后成功任务及 Git 插件给出的版本。多仓库产生多个提交时保留候选列表。

若应用提供只读版本端点，设置 `CI_VERSION_URLS`，如 `{"prod":"https://app.example.invalid/version"}`。端点返回 `{"sha":"abcdef12","version":"2.1.0"}`，不转发 CI 凭据。建议使用全长提交号。没有运行证据时 `running` 为 null，不能据此断定实际运行版本。版本地址读取失败标记为部分结果。
