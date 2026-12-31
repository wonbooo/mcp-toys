# OpenAPI 接口联调

导入接口说明、生成参数、比较两个环境的响应。

从仓库根目录运行 `bun run --cwd servers/openapi-compare-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

设置 `OPENAPI_ROOT` 为文档目录绝对路径，`OPENAPI_FILE` 为目录内相对文件名。支持 3 MB 以内的 OpenAPI 3 和 Swagger 2 JSON 或 YAML。每次重新读取文件，只跟随文档内的引用。

- `api_catalog` 用 `{"query":"订单"}` 检索路径、操作名、标签或说明。
- `api_template` 用 `{"method":"POST","path":"/orders"}` 生成请求示例。模板取示例、默认值或第一个枚举值，复杂组合约束仍应核对原文档。不会提交模板。
- `api_compare` 用 `{"left":"test","right":"qa","path":"/orders/{id}","values":{"id":"123","detail":"yes"}}` 先对比状态和原始响应值，再脱敏输出。只发送 GET，仅接受文档声明的路径和查询参数。

联调前把下列值作为环境变量字符串传入。基地址需要包含部署前缀。请仅允许确定没有写入副作用的 GET 路径。

```text
API_BASES={"test":"https://test.example.invalid/api","qa":"https://qa.example.invalid/api"}
API_GET_ALLOW=["/orders/{id}"]
```

可选的 `API_TOKENS` 是环境名到 Bearer 令牌的 JSON 对象，通过宿主的私密配置注入。请求不跟随跳转。响应上限 2 MB，对比最多返回 80 项，位置使用 JSON Pointer。若任一请求未返回 2xx，查看 `bothSuccessful` 和 `partial`。两端给出相同错误也可能产生相同内容。`ignoreFields`、`arrayKey`、`tolerance` 的用法见[统一比较规则](../../docs/review-implementation-2027-01-01.md#比较与脱敏)。
