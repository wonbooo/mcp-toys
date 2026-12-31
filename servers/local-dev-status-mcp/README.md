# 本地开发环境

查看开发服务、端口、Bun 版本和安装依赖。

从仓库根目录运行 `bun run --cwd servers/local-dev-status-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

设置 `DEV_ROOT` 为项目根目录。用 `DEV_SERVICES` 填写确实需要检查的本地服务。另可留空对象 `{}` 使用版本及依赖检查。

```json
{ "web": "http://127.0.0.1:3000/health", "cache": "tcp://127.0.0.1:6379" }
```

- `dev_runtime` 报告当前进程使用的系统、架构和 Bun 版本。
- `dev_services` 可用 `{"name":"web"}` 读取一个服务。HTTP 返回 2xx 视为健康，不读取正文或跟随重定向。
- `dev_ports` 检查已配置的 TCP 端口是否接受连接。不能由结果推断进程身份。
- `dev_dependencies` 对照项目 package.json 与目录内 node_modules 的直接依赖。用 `{"directory":"servers/data-check-mcp"}` 检查工作区包。未找到会标记未解析，自定义来源不会强行判断版本匹配。

最多配置 20 个本机服务。工具参数不接受主机、端口或命令，没有启动、停止或安装操作。
