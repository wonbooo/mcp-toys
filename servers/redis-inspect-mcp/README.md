# Redis 缓存核对

按业务前缀查类型、TTL、指定内容和两键差异。

从仓库根目录运行 `bun run --cwd servers/redis-inspect-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

用 `REDIS_URL` 指向授权实例，支持 `redis://` 和 `rediss://`。用 `REDIS_PREFIXES` 指定允许的前缀，例如 `demo:order:,demo:stock:`。建议另在 Redis 端限制账号可用的键和指令。

- `redis_scope` 查看允许的前缀，不枚举键。传 `checkConnection: true` 才会向实例发出 PING。
- `redis_meta` 用 `{"key":"demo:order:1"}` 查类型和毫秒 TTL，-1 为永久，-2 为缺失。
- `redis_read` 支持不超过 32 KiB 的 string。读 hash 需给出 `fields`，例如 `{"key":"demo:order:1","fields":["status","qty"]}`。list 和 zset 返回前 20 个成员，zset 默认不含分数，传 `withScores: true` 会同时返回成员和分数。
- `redis_compare` 用 `{"key":"demo:order:1","other":"demo:order:2"}` 对比类型和可见内容。hash 只比指定字段。zset 默认比较分数，传 `withScores: false` 只比成员。支持[统一比较选项](../../docs/review-implementation-2027-01-01.md#比较与脱敏)。TTL 分开列出。键缺失或采样不完整会返回 `equal: null`。

内容会尝试按 JSON 解码。敏感键被拒绝，常见凭据字段会遮盖。读操作分步进行，不提供事务快照。请避免向此工具开放含大型元素的 hash 或集合。
