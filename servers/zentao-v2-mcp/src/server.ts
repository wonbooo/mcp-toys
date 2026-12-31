import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { failureResult, Previews, redact, successResult } from "mcp-toys-operations";
import {
  clamp,
  ENDPOINT_BY_ID,
  ENDPOINTS,
  type EndpointSpec,
  isEndpointId,
  resolvePath,
  ZentaoError,
} from "zentao-client";
import { z } from "zod";
import type { ZentaoDomain } from "./client/domain.ts";
import { verify } from "./verify";
import { registerWork, validateWrite } from "./work.ts";

export interface ServerOptions {
  enableWrite: boolean;
}

export function createServer(domain: ZentaoDomain, options: ServerOptions): McpServer {
  const server = new McpServer({ name: "zentao", version: "0.1.0" });
  registerCuratedTools(server, domain);
  registerGenericTools(server, domain, options);
  registerWork(server, domain, options, runTool);
  return server;
}

function registerCuratedTools(server: McpServer, domain: ZentaoDomain): void {
  server.registerTool(
    "zentao_whoami",
    {
      title: "禅道连接信息",
      description: "检查禅道 API 是否可用，并返回当前配置的账号。",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => runTool(() => domain.whoami()),
  );

  server.registerTool(
    "zentao_list_products",
    {
      title: "禅道产品列表",
      description: "分页列出禅道产品。用于先拿到 productId，再查产品下的 Bug。",
      inputSchema: {
        browseType: browseTypeSchema,
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listProducts(args)),
  );

  server.registerTool(
    "zentao_list_projects",
    {
      title: "禅道项目列表",
      description: "分页列出禅道项目。",
      inputSchema: {
        browseType: browseTypeSchema,
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listProjects(args)),
  );

  server.registerTool(
    "zentao_list_executions",
    {
      title: "禅道执行列表",
      description: "分页列出执行（迭代/阶段）。默认只列未完成（undone）。",
      inputSchema: {
        status: z
          .enum(["all", "undone", "wait", "doing"])
          .optional()
          .describe("all=全部，undone=未完成，wait=未开始，doing=进行中；默认 undone"),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listExecutions(args)),
  );

  server.registerTool(
    "zentao_list_my_tasks",
    {
      title: "我的禅道任务",
      description:
        "列出指派给当前账号的任务。默认扫描未完成执行，只返回未关闭/未取消任务；可按 executionId 缩小范围。",
      inputSchema: {
        ...scanSchema,
        view: z.enum(["actionable", "all", "completed"]).optional(),
        finishedOn: z.string().date().optional(),
        executionId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("只查这个执行；不传则扫描执行列表"),
        executionStatus: z
          .enum(["all", "undone", "wait", "doing"])
          .optional()
          .describe("扫描哪些执行，默认 undone"),
        includeClosed: z.boolean().optional().describe("是否包含已关闭/已取消任务，默认 false"),
        limit: limitSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listMyTasks(args)),
  );

  server.registerTool(
    "zentao_get_task",
    {
      title: "禅道任务详情",
      description: "按任务 ID 获取详情，包含描述和最近 5 条操作记录。",
      inputSchema: {
        id: z.number().int().positive().describe("任务 ID"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.getTask(args.id)),
  );

  server.registerTool(
    "zentao_list_my_bugs",
    {
      title: "我的禅道 Bug",
      description:
        "列出与当前账号相关的 Bug。默认 scope=assigned（指派给我）。禅道 API 的 browseType=assignedtome 不可靠，本工具会在本地过滤。",
      inputSchema: {
        ...scanSchema,
        module: z.number().int().optional(),
        severity: z.number().int().optional(),
        productId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("只查这个产品；不传则扫描所有产品"),
        scope: z
          .enum(["assigned", "opened", "all"])
          .optional()
          .describe("assigned=指派给我，opened=我创建，all=不过滤；默认 assigned"),
        account: z
          .string()
          .optional()
          .describe("用于过滤的账号，默认取 ZENTAO_ACCOUNT；scope=all 时忽略"),
        includeClosed: z.boolean().optional().describe("是否包含已关闭 Bug，默认 false"),
        limit: limitSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listMyBugs(args)),
  );

  server.registerTool(
    "zentao_get_bug",
    {
      title: "禅道 Bug 详情",
      description: "按 Bug ID 获取详情，包含重现步骤和最近 5 条操作记录。",
      inputSchema: {
        id: z.number().int().positive().describe("Bug ID"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.getBug(args.id)),
  );
}

function registerGenericTools(
  server: McpServer,
  domain: ZentaoDomain,
  options: ServerOptions,
): void {
  const previews = new Previews();
  server.registerTool(
    "zentao_list_endpoints",
    {
      title: "禅道 API 端点目录",
      description: `列出可调用的禅道 v2 API 端点（共 ${ENDPOINTS.length} 个）。用 tag/keyword 过滤；调用前先用它确认端点 ID、路径参数和请求体字段。`,
      inputSchema: {
        tag: z.string().optional().describe("按标签过滤，例如 Bug、Task、Story、Testcase"),
        keyword: z.string().optional().describe("按端点 ID、路径、说明或字段名搜索"),
        method: z
          .enum(["GET", "POST", "PUT", "DELETE", "PATCH"])
          .optional()
          .describe("按 HTTP 方法过滤"),
        includeSchema: z
          .boolean()
          .optional()
          .describe("是否返回查询参数和请求体字段的详细说明，默认只返回字段名"),
        limit: z.number().int().min(1).max(200).optional().describe("返回条数，默认 20"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(async () => {
        const tag = args.tag?.trim().toLowerCase();
        const keyword = args.keyword?.trim().toLowerCase();
        const filtered = ENDPOINTS.filter((endpoint) => {
          if (args.method && endpoint.method !== args.method) return false;
          if (tag && endpoint.tag.toLowerCase() !== tag) return false;
          if (!keyword) return true;
          const haystack = [
            endpoint.id,
            endpoint.path,
            endpoint.summary,
            endpoint.tag,
            ...endpoint.queryParams.map((param) => param.name),
            ...endpoint.bodyFields.map((field) => field.name),
          ]
            .join(" ")
            .toLowerCase();
          return haystack.includes(keyword);
        });
        const limit = clamp(args.limit ?? 20, 1, 200);
        return {
          total: filtered.length,
          truncated: filtered.length > limit,
          tags: [...new Set(ENDPOINTS.map((endpoint) => endpoint.tag))].sort(),
          items: filtered.slice(0, limit).map((endpoint) => ({
            id: endpoint.id,
            method: endpoint.method,
            path: endpoint.path,
            tag: endpoint.tag,
            summary: endpoint.summary,
            pathParams: endpoint.pathParams,
            collectionKey: endpoint.collectionKey,
            queryParams: args.includeSchema
              ? endpoint.queryParams
              : endpoint.queryParams.map((param) => param.name),
            bodyFields: args.includeSchema
              ? endpoint.bodyFields
              : endpoint.bodyFields.map((field) => field.name),
          })),
        };
      }),
  );

  server.registerTool(
    "zentao_api_read",
    {
      title: "调用禅道只读 API",
      description:
        "调用任意 GET 端点。先用 zentao_list_endpoints 查端点 ID、路径参数和查询参数；allPages=true 时自动翻页取全列表。",
      inputSchema: {
        endpoint: endpointSchema,
        pathParams: pathParamsSchema,
        query: querySchema,
        allPages: z.boolean().optional().describe("GET 列表接口是否自动翻页取全，默认 false"),
        pageSize: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe("allPages 时每页数量，默认 1000"),
        maxItems: z
          .number()
          .int()
          .min(1)
          .max(10000)
          .optional()
          .describe("allPages 时最多取多少条，默认 5000"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(async () => {
        const endpoint = endpointOf(args.endpoint);
        if (endpoint.method !== "GET") {
          throw new ZentaoError(`端点 ${endpoint.id} 不是只读 GET 接口，请用 zentao_api_write。`, {
            kind: "config",
          });
        }

        const path = resolvePath(endpoint, args.pathParams);
        if (args.allPages) {
          if (!endpoint.collectionKey) {
            throw new ZentaoError(`端点 ${endpoint.id} 没有可翻页的集合字段。`, {
              kind: "config",
            });
          }
          const result = await domain.callAllEndpoint(endpoint.id, {
            pathParams: args.pathParams,
            query: args.query,
            pageSize: args.pageSize,
            maxItems: args.maxItems,
          });
          return { endpoint: endpoint.id, method: endpoint.method, path, ...result };
        }

        const data = await domain.callEndpoint(endpoint.id, {
          pathParams: args.pathParams,
          query: args.query,
        });
        return { endpoint: endpoint.id, method: endpoint.method, path, data };
      }),
  );

  server.registerTool(
    "zentao_api_write",
    {
      title: "调用禅道写 API",
      description:
        "调用任意 POST/PUT/DELETE 端点。需要 ZENTAO_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。先用 zentao_list_endpoints 查端点 ID、路径参数和请求体字段。",
      inputSchema: {
        endpoint: endpointSchema,
        pathParams: pathParamsSchema,
        query: querySchema,
        body: bodySchema,
        previewId: z.string().optional(),
        confirm: z
          .boolean()
          .optional()
          .describe("写操作必须为 true 才执行；省略或 false 时返回 dry-run 预览"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(async () => {
        const endpoint = endpointOf(args.endpoint);
        if (endpoint.method === "GET") {
          throw new ZentaoError(`端点 ${endpoint.id} 是只读 GET 接口，请用 zentao_api_read。`, {
            kind: "config",
          });
        }
        if (!options.enableWrite) {
          throw new ZentaoError("写操作未启用：请设置 ZENTAO_ENABLE_WRITE=1 后重启 MCP server。", {
            kind: "config",
          });
        }

        const path = resolvePath(endpoint, args.pathParams);
        validateWrite(endpoint, args.body);
        const business = /^(bugs|tasks)\.(create|update|activate|resolve|start|finish|close)$/.test(
          endpoint.id,
        );
        const bug = endpoint.id.startsWith("bugs.");
        const read = (id: number) => (bug ? domain.getBug(id) : domain.getTask(id));
        const id = Number(args.pathParams?.[bug ? "bugID" : "taskID"]);
        const before = business && id ? await read(id) : undefined;
        const checked = previews.check(
          args,
          endpoint.id,
          domain.account ?? "token",
          {
            path,
            query: args.query,
            body: args.body,
          },
          before,
        );
        if (checked) {
          return {
            ...checked,
            before,
            endpoint: endpoint.id,
            method: endpoint.method,
            path,
            query: args.query ?? null,
            body: args.body ?? null,
            unchecked: ["账户来自配置，未校验实际身份、远端枚举和写入权限"],
          };
        }

        const data = await domain.callEndpoint(endpoint.id, {
          pathParams: args.pathParams,
          query: args.query,
          body: args.body,
        });
        const reply = {
          endpoint: endpoint.id,
          method: endpoint.method,
          path,
          data,
          operationId: args.previewId,
        };
        if (!business) return reply;
        const target = id || Number((data as { id?: unknown } | undefined)?.id);
        const status = (
          {
            activate: bug ? "active" : "doing",
            resolve: "resolved",
            close: "closed",
            start: "doing",
            finish: "done",
          } as Record<string, string>
        )[endpoint.id.split(".")[1] ?? ""];
        try {
          if (!target) throw new Error("未返回 ID");
          const after = await read(target);
          return { ...reply, after, ...verify(args.body ?? {}, after, status) };
        } catch {
          return {
            ...reply,
            ...verify(args.body ?? {}, {}, status),
            partial: true,
            needsReview: true,
            warning: "请求已返回，但无法核对结果，请检查详情。",
          };
        }
      }),
  );
}

const browseTypeSchema = z
  .enum(["all", "noclosed", "closed"])
  .optional()
  .describe("all=全部，noclosed=未关闭，closed=已结束；默认 all");

const limitSchema = z.number().int().min(1).max(200).optional().describe("返回条数，默认 20");
const pageSchema = z.number().int().min(1).optional().describe("页码，从 1 开始，默认 1");

const scanSchema = {
  keyword: z.string().trim().optional(),
  page: pageSchema,
  refresh: z.boolean().optional(),
  priority: z.number().int().optional(),
  status: z.string().optional(),
  maxSources: z.number().int().min(1).max(500).optional(),
};
const endpointSchema = z
  .string()
  .describe("端点 ID，例如 products.list、bugs.resolve；先用 zentao_list_endpoints 查询");
const pathParamsSchema = z
  .record(z.string(), z.union([z.string(), z.number()]))
  .optional()
  .describe("路径参数，例如 { productID: 27 }");
const querySchema = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
  .optional()
  .describe('查询参数，例如 { browseType: "all", recPerPage: 50 }');
const bodySchema = z
  .record(z.string(), z.unknown())
  .optional()
  .describe("JSON 请求体；字段见 zentao_list_endpoints 的 bodyFields");

function endpointOf(id: string): EndpointSpec {
  if (!isEndpointId(id)) {
    throw new ZentaoError(`未知端点 "${id}"；先用 zentao_list_endpoints 查询可用端点。`, {
      kind: "config",
    });
  }
  const endpoint = ENDPOINT_BY_ID[id];
  if (!endpoint) {
    throw new ZentaoError(`端点 "${id}" 不存在。`, { kind: "config" });
  }
  return endpoint;
}

async function runTool(action: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return successResult(redact(await action()));
  } catch (error) {
    return failureResult(
      formatError(error).replace(/(password|secret|token)([=:\\s]+)[^ ,]+/gi, "$1$2***"),
      error,
    );
  }
}

function formatError(error: unknown): string {
  if (error instanceof ZentaoError) return `禅道请求失败：${error.message}`;
  if (error instanceof Error) return error.message;
  return `内部错误：${String(error)}`;
}
