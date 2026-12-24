# zentao-client

禅道 v2 API 的 TypeScript 客户端和端点目录，供 [`servers/zentao-v2-mcp`](../../servers/zentao-v2-mcp/README.md)、CLI 或其他代码复用。

## 能力

- `ZentaoClient`：请求封装、Token / 账号密码登录、401 自动重登、分页、错误归一。
- multipart 上传 `uploadFile`，二进制下载 `downloadFile` / `getFileMeta`。
- `callV1`：在同一 Token 下访问 `/api.php/v1`，用于 v2 缺失的详情和动作。
- `ENDPOINTS`：OpenAPI 生成的 v2 端点，加上附件上传/读取，并补齐列表分页参数、修正错误字段说明。
- `resolvePath`：路径参数校验和替换。
- 无运行时依赖。

## 用法

```ts
import { loadClientConfig, ZentaoClient } from "zentao-client";

const client = new ZentaoClient(loadClientConfig());

const bug = await client.call("bugs.get", { pathParams: { bugID: 13859 } });
const openBugs = await client.callAll("products.bugs", {
  pathParams: { productID: 27 },
  query: { browseType: "all" },
});

await client.uploadFile({
  bytes: new Uint8Array([1, 2, 3]),
  filename: "a.txt",
  objectType: "bug",
  objectID: 13859,
});
```

## 端点目录

端点 ID 形如 `<资源>.<动作>`。目录包含生成的 v2 操作，以及：

- `files.upload`：`POST /files`，multipart
- `files.get`：附件元数据
- `files.read`：附件内容
- `v1.*`：已确认可用的 REST v1 接口，例如问题、风险、套件、部门、会议列表、项目/执行 Bug、项目发布、产品项目。调用时走 `/api.php/v1`。

`files.rename` 走当前 OpenAPI 的 `PUT /files/{fileID}`。`zentao_api_write` 不会发送 multipart。

## 配置

| 变量                 | 必填 | 说明               |
| -------------------- | ---- | ------------------ |
| `ZENTAO_BASE_URL`    | 是   | v2 API 根地址      |
| `ZENTAO_TOKEN`       | 否   | 已有 Token         |
| `ZENTAO_ACCOUNT`     | 否   | 账号               |
| `ZENTAO_PASSWORD`    | 否   | 密码               |
| `ZENTAO_TIMEOUT_MS`  | 否   | 默认 `60000`       |
| `ZENTAO_CONCURRENCY` | 否   | 默认 `4`           |
| `ZENTAO_WEB_URL`     | 否   | 仅保存在 config 里 |

认证优先用账号密码自动登录，或直接提供 Token。可选 relay 见 MCP README。

## 重新生成端点目录

```powershell
bun run scripts/generate-endpoints.ts "<path-to-zentao-openapi.json>"
```

生成结果在 `src/endpoints.generated.ts`。运行时目录由 `src/endpoints.ts` 叠加修正和附件端点。

已知 spec 缺口：

- 路径参数没有在 `parameters` 里声明，生成器从路径本身解析。
- 响应 schema 没有 `pager`，分页字段在实际响应里读取。
- 没有 `GET /projects/{id}`。
- 官方 v2 上传是 multipart，生成器只解析 JSON body，所以上传端点由 overlay 补上。

## 测试

```powershell
bun test
```

测试使用 `Bun.serve` 起本地 mock API，不会访问真实禅道。
