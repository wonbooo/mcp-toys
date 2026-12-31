# 数据库只读查询

按业务键核对 MySQL 或 PostgreSQL 两张表。

从仓库根目录运行 `bun run --cwd servers/data-check-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

先配置只读数据库账号的 `DB_URL`，可使用 MySQL 或 PostgreSQL 连接串。PostgreSQL 可用 `DB_SCHEMA` 指定模式，默认 `public`。MySQL 使用连接串指定的库。用 `DB_ALLOW` 逐表授予可读列，表名、字段名与模式名支持以字母或下划线开头的 ASCII 标识符。

```json
{ "orders": "id,sku,qty", "shipments": "id,sku,qty" }
```

| 工具           | 参数举例                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------- |
| `db_tables`    | `{}`，只显示配置中的表和字段，`checkConnection: true` 额外执行 `SELECT 1`                    |
| `db_structure` | `{"table":"orders"}`，查询列类型、注释和表索引                                               |
| `db_select`    | `{"table":"orders","columns":["id","qty"],"where":{"sku":"A001"},"orderBy":"id","limit":10}` |
| `db_compare`   | `{"table":"orders","otherTable":"shipments","key":"id","value":42,"columns":["qty"]}`        |

查询只接受等值条件，多个条件同时成立，空值使用 `IS NULL`。值交给 [Bun SQL](https://bun.sh/docs/runtime/sql) 绑定。每次最多 24 列、16 个过滤条件和 50 行。普通分页请选择唯一排序列。缺行和重复键分别标为 `missing` 和 `duplicate`。索引元数据可能涉及其他列，请按整张表是否可公开索引来授权。

- `db_select` 可设置 `cursor: true`，将唯一、非空的排序列加入 `columns`，下次把 `nextCursor` 传给 `after`，无需传 `page`。跨页调用期间数据仍可能变化。单字段大于 16384 字节或超过本次 220000 字节预算时，以 `omitted` 和字节数标记，并返回部分结果。
- `db_compare` 在同一连接的可重复读只读事务内读取两表，结束时回滚。MySQL 表需支持事务快照。适用的比较选项见[统一比较规则](../../docs/review-implementation-2027-01-01.md#比较与脱敏)。
- 每个服务进程复用最多 4 条连接，查询设置 12 秒取消信号，返回 `elapsedMs`。数据库账号仍应限制可读范围和服务端查询时间。
