# zentao-client

禅道 v2 API 的 TypeScript 客户端和完整端点目录，供 [`servers/zentao-v2-mcp`](../../servers/zentao-v2-mcp/README.md)、CLI 或其他代码复用。

## 能力

- `ZentaoDomain` 提供统一的产品、执行、任务、Bug 和个人工作查询。`listMyTasks({ view: "completed", finishedFrom, finishedTo })` 可以在分页前按实际完成者及日期区间筛选。日期取实例记录的自然日，范围包括首尾日期。

- `ZentaoClient`：请求封装、Token / 账号密码登录、401 自动重登、分页、错误归一。
- `ENDPOINTS`：从 OpenAPI 生成的 119 个端点（43 个 GET、76 个写操作），含路径参数、查询参数、请求体字段和可翻页集合键。
- `resolvePath`：路径参数校验和替换。
- 无运行时依赖。

## 用法

```ts
import { loadClientConfig, ZentaoClient } from "zentao-client";

const client = new ZentaoClient(loadClientConfig());

// 单次调用
const bug = await client.call("bugs.get", { pathParams: { bugID: 13859 } });

// 列表自动翻页
const bugs = await client.callAll("products.bugs", {
  pathParams: { productID: 27 },
  query: { browseType: "all" },
});

// 写操作
await client.call("bugs.resolve", {
  pathParams: { bugID: 13859 },
  body: { resolution: "fixed", comment: "已修复" },
});
```

`client.call` 返回原始 JSON；需要强类型时可以传泛型：

```ts
const result = await client.call<{ task: { id: string; name: string } }>("tasks.get", {
  pathParams: { taskID: 17200 },
});
```

## 端点目录

```ts
import {
  ENDPOINT_BY_ID,
  ENDPOINTS,
  isEndpointId,
  READ_ENDPOINT_IDS,
  WRITE_ENDPOINT_IDS,
} from "zentao-client";

ENDPOINTS.length; // 119
ENDPOINT_BY_ID["products.bugs"].collectionKey; // "bugs"
isEndpointId("bugs.resolve"); // true
```

端点 ID 形如 `<资源>.<动作>`，例如 `products.list`、`products.bugs`、`bugs.resolve`、`tasks.start`。

每个端点包含：

- `method`、`path`（路径参数写成 `{name}`）
- `pathParams`
- `queryParams`（名称、是否必填、类型、说明）
- `bodyFields`（名称、是否必填、类型、说明）
- `collectionKey`（GET 列表接口的数组字段，用于 `callAll`）

## 配置

| 变量                 | 必填 | 说明                                                                                |
| -------------------- | ---- | ----------------------------------------------------------------------------------- |
| `ZENTAO_BASE_URL`    | 是   | v2 API 根地址，例如 `https://your-zentao.example.com/api.php/v2`，或本机 relay 地址 |
| `ZENTAO_TOKEN`       | 否   | 直接使用已有 Token                                                                  |
| `ZENTAO_ACCOUNT`     | 否   | 账号；和 `ZENTAO_PASSWORD` 一起配置时自动登录，401 时重登一次                       |
| `ZENTAO_PASSWORD`    | 否   | 账号密码认证                                                                        |
| `ZENTAO_TIMEOUT_MS`  | 否   | 单次请求超时，默认 `60000`                                                          |
| `ZENTAO_CONCURRENCY` | 否   | 并发数，默认 `4`，范围 1–16                                                         |
| `ZENTAO_WEB_URL`     | 否   | 禅道 Web 根地址，仅保存在 config 里供调用方生成链接；客户端本身不访问它             |

三种认证方式：

1. 把 `ZENTAO_BASE_URL` 指向本机 token-relay（如 `http://127.0.0.1:9099/api.php/v2`），不配 Token。
2. 配 `ZENTAO_ACCOUNT` + `ZENTAO_PASSWORD`，自动登录。
3. 配 `ZENTAO_TOKEN`。

## 重新生成端点目录

```powershell
bun run scripts/generate-endpoints.ts "<path-to-zentao-openapi.json>"
```

或：

```powershell
bun run generate -- "<path-to-zentao-openapi.json>"
```

生成结果在 `src/endpoints.generated.ts`，提交到仓库。生成器会从 `:param` 解析路径参数，并检测端点 ID 冲突。

已知 spec 缺口：

- 路径参数没有在 `parameters` 里声明，生成器从路径本身解析。
- 响应 schema 没有 `pager`，分页字段在实际响应里读取。
- 没有 `GET /projects/{id}`、没有附件上传；`/files` 只有改名和删除。
- 个别列表响应 schema 不完整，生成器里有少量 `collectionKey` 手工覆盖。

## 测试

```powershell
bun test
```

测试使用 `Bun.serve` 起本地 mock API，不会访问真实禅道。
