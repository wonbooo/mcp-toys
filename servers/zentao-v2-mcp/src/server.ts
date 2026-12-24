import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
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
import type { CommentObjectType, ZentaoDomain } from "./client/domain.ts";
import { runTool } from "./mcp-helpers.ts";
import { registerMoreTools } from "./tools-more.ts";
import { registerOpenApiTools } from "./tools-openapi.ts";
import { assertWriteEnabled, dryRunOrExecute } from "./write.ts";

export interface ServerOptions {
  enableWrite: boolean;
}

export function createServer(domain: ZentaoDomain, options: ServerOptions): McpServer {
  const server = new McpServer({ name: "zentao", version: "0.2.0" });
  registerCuratedTools(server, domain);
  registerGenericTools(server, domain, options);
  registerWriteTools(server, domain, options);
  registerMoreTools(server, domain, options);
  registerOpenApiTools(server, domain, options);
  registerResources(server, domain);
  registerPrompts(server);
  return server;
}

function registerCuratedTools(server: McpServer, domain: ZentaoDomain): void {
  server.registerTool(
    "zentao_whoami",
    {
      title: "禅道连接信息",
      description:
        "检查禅道 API 是否可用，并返回当前用户资料。优先读 v1 /user，失败时回退到用户列表。",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => runTool(() => domain.whoami()),
  );

  registerPagedList(server, "zentao_list_products", "禅道产品列表", "分页列出禅道产品。", (args) =>
    domain.listProducts(args),
  );
  registerPagedList(server, "zentao_list_projects", "禅道项目列表", "分页列出禅道项目。", (args) =>
    domain.listProjects(args),
  );

  server.registerTool(
    "zentao_list_executions",
    {
      title: "禅道执行列表",
      description:
        "分页列出执行（迭代/阶段）。提供 projectId 时列该项目下的执行。默认只列未完成（undone）。",
      inputSchema: {
        projectId: optionalId,
        status: z.enum(["all", "undone", "wait", "doing"]).optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listExecutions(args)),
  );

  server.registerTool(
    "zentao_get_product",
    idTool("禅道产品详情", "按产品 ID 获取详情。"),
    async (args) => runTool(() => domain.getProduct(args.id)),
  );
  server.registerTool(
    "zentao_get_project",
    idTool(
      "禅道项目详情",
      "按项目 ID 获取详情。优先走 v2 GET /projects/{id}，失败时改走 v1，再不行就从列表回填并注明。",
    ),
    async (args) => runTool(() => domain.getProject(args.id)),
  );
  server.registerTool(
    "zentao_get_execution",
    idTool("禅道执行详情", "按执行 ID 获取详情。"),
    async (args) => runTool(() => domain.getExecution(args.id)),
  );

  server.registerTool(
    "zentao_list_stories",
    {
      title: "禅道需求列表",
      description: "按产品、项目或执行列出研发需求。至少提供其中一个范围 ID。",
      inputSchema: {
        productId: optionalId,
        projectId: optionalId,
        executionId: optionalId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listStories(args)),
  );
  server.registerTool(
    "zentao_get_story",
    idTool("禅道需求详情", "按需求 ID 获取详情。"),
    async (args) => runTool(() => domain.getStory(args.id)),
  );

  server.registerTool(
    "zentao_list_plans",
    {
      title: "禅道计划列表",
      description: "列出某个产品下的产品计划。",
      inputSchema: { productId: requiredId, limit: limitSchema, page: pageSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listPlans(args)),
  );
  server.registerTool(
    "zentao_get_plan",
    idTool("禅道计划详情", "按计划 ID 获取详情。"),
    async (args) => runTool(() => domain.getPlan(args.id)),
  );

  server.registerTool(
    "zentao_list_releases",
    {
      title: "禅道发布列表",
      description: "列出某个产品下的发布。",
      inputSchema: { productId: requiredId, limit: limitSchema, page: pageSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listReleases(args)),
  );
  server.registerTool(
    "zentao_get_release",
    {
      title: "禅道发布详情",
      description: "获取发布详情。v2 无此接口时改走 v1，再不行就从产品发布列表回填并注明。",
      inputSchema: { id: requiredId, productId: optionalId },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.getRelease(args.id, args.productId)),
  );

  server.registerTool(
    "zentao_list_builds",
    {
      title: "禅道版本列表",
      description: "按项目或执行列出版本/构建。",
      inputSchema: { projectId: optionalId, executionId: optionalId, limit: limitSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listBuilds(args)),
  );
  server.registerTool(
    "zentao_get_build",
    {
      title: "禅道版本详情",
      description: "获取版本详情。v2 无此接口时改走 v1，再不行就从列表回填并注明。",
      inputSchema: { id: requiredId, projectId: optionalId, executionId: optionalId },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.getBuild(args.id, args)),
  );

  server.registerTool(
    "zentao_list_testcases",
    {
      title: "禅道用例列表",
      description: "按产品、项目或执行列出测试用例。",
      inputSchema: {
        productId: optionalId,
        projectId: optionalId,
        executionId: optionalId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listTestcases(args)),
  );
  server.registerTool(
    "zentao_get_testcase",
    idTool("禅道用例详情", "按用例 ID 获取详情。"),
    async (args) => runTool(() => domain.getTestcase(args.id)),
  );

  server.registerTool(
    "zentao_list_testtasks",
    {
      title: "禅道测试单列表",
      description: "按产品、项目或执行列出测试单。",
      inputSchema: {
        productId: optionalId,
        projectId: optionalId,
        executionId: optionalId,
        limit: limitSchema,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listTesttasks(args)),
  );
  server.registerTool(
    "zentao_get_testtask",
    {
      title: "禅道测试单详情",
      description: "获取测试单详情。v2 无此接口时改走 v1，再不行就从列表回填并注明。",
      inputSchema: {
        id: requiredId,
        productId: optionalId,
        projectId: optionalId,
        executionId: optionalId,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.getTesttask(args.id, args)),
  );

  server.registerTool(
    "zentao_list_users",
    {
      title: "禅道用户列表",
      description: "分页列出用户。部分账号可能返回 403。",
      inputSchema: { browseType: z.string().optional(), limit: limitSchema, page: pageSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listUsers(args)),
  );
  server.registerTool(
    "zentao_get_user",
    {
      title: "禅道用户详情",
      description: "按用户 ID 或账号获取详情。",
      inputSchema: { id: z.union([z.number().int().positive(), z.string().min(1)]) },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.getUser(args.id)),
  );

  server.registerTool(
    "zentao_list_my_tasks",
    {
      title: "我的禅道任务",
      description:
        "列出指派给当前账号的任务。默认扫描未完成执行。扫描上限为每执行 50 页 / 20000 条，可用 maxPages、maxItems 调整。",
      inputSchema: {
        executionId: optionalId,
        executionStatus: z.enum(["all", "undone", "wait", "doing"]).optional(),
        includeClosed: z.boolean().optional(),
        limit: limitSchema,
        maxPages: z.number().int().min(1).max(100).optional(),
        maxItems: z.number().int().min(1).max(50000).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listMyTasks(args)),
  );
  server.registerTool(
    "zentao_get_task",
    idTool("禅道任务详情", "按任务 ID 获取详情，包含描述和最近操作记录。"),
    async (args) => runTool(() => domain.getTask(args.id)),
  );
  server.registerTool(
    "zentao_list_my_bugs",
    {
      title: "我的禅道 Bug",
      description:
        "列出与当前账号相关的 Bug。默认 scope=assigned。扫描上限为每产品 50 页 / 20000 条，可用 maxPages、maxItems 调整。",
      inputSchema: {
        productId: optionalId,
        scope: z.enum(["assigned", "opened", "all"]).optional(),
        account: z.string().optional(),
        includeClosed: z.boolean().optional(),
        limit: limitSchema,
        maxPages: z.number().int().min(1).max(100).optional(),
        maxItems: z.number().int().min(1).max(50000).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listMyBugs(args)),
  );
  server.registerTool(
    "zentao_get_bug",
    idTool("禅道 Bug 详情", "按 Bug ID 获取详情，包含重现步骤和最近操作记录。"),
    async (args) => runTool(() => domain.getBug(args.id)),
  );

  server.registerTool(
    "zentao_list_my_stories",
    {
      title: "我的禅道需求",
      description: "列出指派给当前账号的需求。优先走 v1 /user?fields=story，否则扫描产品需求。",
      inputSchema: { productId: optionalId, limit: limitSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listMyStories(args)),
  );
  server.registerTool(
    "zentao_list_my_testcases",
    {
      title: "我的禅道用例",
      description: "列出当前账号创建的用例。未指定产品时扫描全部产品。",
      inputSchema: { productId: optionalId, limit: limitSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listMyTestcases(args)),
  );
  server.registerTool(
    "zentao_list_my_todos",
    {
      title: "我的禅道待办",
      description: "列出当前账号待办。依赖 v1 /todos 或 /user?fields=todo。",
      inputSchema: { limit: limitSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listMyTodos(args)),
  );
  server.registerTool(
    "zentao_list_my_projects",
    {
      title: "我的禅道项目",
      description: "列出当前账号作为负责人或创建人的项目。",
      inputSchema: { limit: limitSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listMyProjects(args)),
  );

  server.registerTool(
    "zentao_list_comments",
    {
      title: "禅道评论列表",
      description: "读取任务、Bug、需求、用例或待办的评论/备注，来源是详情接口返回的 actions。",
      inputSchema: {
        objectType: commentTypeSchema,
        id: requiredId,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listComments(args.objectType, args.id)),
  );

  server.registerTool(
    "zentao_read_file",
    {
      title: "读取禅道附件",
      description:
        "按附件 ID 读取元数据和内容。优先 v2 /files/{id}/read，失败时回退下载接口。超过 2MB 只返回前一段。",
      inputSchema: { id: requiredId },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.readFile(args.id)),
  );

  server.registerTool(
    "zentao_list_departments",
    {
      title: "禅道部门列表",
      description: "通过 v1 /departments 列出部门。实例未开放 v1 时会失败。",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => runTool(() => domain.listDepartments()),
  );
  server.registerTool(
    "zentao_list_modules",
    {
      title: "禅道模块树",
      description: "通过 v1 /modules 列出模块。type 例如 story、bug、testcase、task。",
      inputSchema: { id: requiredId.describe("产品或执行 ID"), type: z.string() },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => domain.listModules(args)),
  );
  server.registerTool(
    "zentao_list_groups",
    {
      title: "禅道权限组",
      description: "通过 v1 /groups 列出权限组。",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => runTool(() => domain.listGroups()),
  );
}

function registerGenericTools(
  server: McpServer,
  domain: ZentaoDomain,
  options: ServerOptions,
): void {
  server.registerTool(
    "zentao_list_endpoints",
    {
      title: "禅道 API 端点目录",
      description: `列出可调用的禅道 API 端点（共 ${ENDPOINTS.length} 个，含已确认可用的 v1 接口）。用 tag/keyword 过滤；调用前先用它确认端点 ID、路径参数和请求体字段。`,
      inputSchema: {
        tag: z.string().optional(),
        keyword: z.string().optional(),
        method: z.enum(["GET", "POST", "PUT", "DELETE", "PATCH"]).optional(),
        includeSchema: z.boolean().optional(),
        limit: z.number().int().min(1).max(200).optional(),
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
            apiVersion: endpoint.apiVersion ?? "v2",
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
        "调用任意 GET 端点，包括目录中的 v1 接口。先用 zentao_list_endpoints 查端点 ID、路径参数和查询参数；allPages=true 时自动翻页取全列表。",
      inputSchema: {
        endpoint: endpointSchema,
        pathParams: pathParamsSchema,
        query: querySchema,
        allPages: z.boolean().optional(),
        pageSize: z.number().int().min(1).max(1000).optional(),
        maxItems: z.number().int().min(1).max(10000).optional(),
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
            throw new ZentaoError(`端点 ${endpoint.id} 没有可翻页的集合字段。`, { kind: "config" });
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
        "调用任意 POST/PUT/DELETE 端点，包括目录中的 v1 接口。需要 ZENTAO_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        endpoint: endpointSchema,
        pathParams: pathParamsSchema,
        query: querySchema,
        body: bodySchema,
        confirm: confirmSchema,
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
        if (endpoint.multipart) {
          throw new ZentaoError("附件上传请用 zentao_upload_file。", { kind: "config" });
        }
        assertWriteEnabled(options.enableWrite);
        const path = resolvePath(endpoint, args.pathParams);
        return dryRunOrExecute(
          args.confirm,
          {
            endpoint: endpoint.id,
            method: endpoint.method,
            path,
            query: args.query ?? null,
            body: args.body ?? null,
          },
          async () => {
            const data = await domain.callEndpoint(endpoint.id, {
              pathParams: args.pathParams,
              query: args.query,
              body: args.body,
            });
            return { endpoint: endpoint.id, method: endpoint.method, path, data };
          },
        );
      }),
  );
}

function registerWriteTools(server: McpServer, domain: ZentaoDomain, options: ServerOptions): void {
  const write = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

  server.registerTool(
    "zentao_create_task",
    {
      title: "创建禅道任务",
      description: "创建任务。需要写模式和 confirm=true。",
      inputSchema: {
        name: z.string(),
        executionId: requiredId,
        type: z.string().optional(),
        assignedTo: z.string().optional(),
        pri: z.number().int().optional(),
        estimate: z.number().optional(),
        deadline: z.string().optional(),
        desc: z.string().optional(),
        story: optionalId,
        module: optionalId,
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "tasks.create", body: args }, () =>
        domain.callEndpoint("tasks.create", {
          body: {
            name: args.name,
            executionID: args.executionId,
            type: args.type,
            assignedTo: args.assignedTo,
            pri: args.pri,
            estimate: args.estimate,
            deadline: args.deadline,
            desc: args.desc,
            story: args.story,
            module: args.module,
          },
        }),
      ),
  );

  server.registerTool(
    "zentao_update_task",
    {
      title: "修改禅道任务",
      description: "修改任务。需要写模式和 confirm=true。",
      inputSchema: {
        id: requiredId,
        name: z.string().optional(),
        assignedTo: z.string().optional(),
        pri: z.number().int().optional(),
        estimate: z.number().optional(),
        deadline: z.string().optional(),
        desc: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "tasks.update", id: args.id }, () =>
        domain.callEndpoint("tasks.update", {
          pathParams: { taskID: args.id },
          body: {
            name: args.name,
            assignedTo: args.assignedTo,
            pri: args.pri,
            estimate: args.estimate,
            deadline: args.deadline,
            desc: args.desc,
          },
        }),
      ),
  );

  registerTaskAction(server, domain, options, "zentao_start_task", "tasks.start", "启动任务");
  registerTaskAction(server, domain, options, "zentao_finish_task", "tasks.finish", "完成任务");
  registerTaskAction(server, domain, options, "zentao_close_task", "tasks.close", "关闭任务");
  registerTaskAction(server, domain, options, "zentao_activate_task", "tasks.activate", "激活任务");

  server.registerTool(
    "zentao_pause_task",
    {
      title: "暂停禅道任务",
      description: "通过 v1 POST /tasks/{id}/pause 暂停任务。",
      inputSchema: { id: requiredId, comment: z.string().optional(), confirm: confirmSchema },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "tasks.pause", id: args.id }, () =>
        domainCallV1(domain, "POST", `/tasks/${args.id}/pause`, { comment: args.comment }),
      ),
  );
  server.registerTool(
    "zentao_restart_task",
    {
      title: "继续禅道任务",
      description: "通过 v1 POST /tasks/{id}/restart 继续任务。",
      inputSchema: {
        id: requiredId,
        assignedTo: z.string().optional(),
        consumed: z.number().optional(),
        left: z.number().optional(),
        comment: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "tasks.restart", id: args.id }, () =>
        domainCallV1(domain, "POST", `/tasks/${args.id}/restart`, {
          assignedTo: args.assignedTo,
          consumed: args.consumed,
          left: args.left,
          comment: args.comment,
        }),
      ),
  );

  server.registerTool(
    "zentao_create_bug",
    {
      title: "创建禅道 Bug",
      description: "创建 Bug。需要写模式和 confirm=true。",
      inputSchema: {
        productId: requiredId,
        title: z.string(),
        openedBuild: z.array(z.union([z.string(), z.number()])).optional(),
        severity: z.number().int().optional(),
        pri: z.number().int().optional(),
        type: z.string().optional(),
        steps: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "bugs.create", title: args.title }, () =>
        domain.callEndpoint("bugs.create", {
          body: {
            productID: args.productId,
            title: args.title,
            openedBuild: args.openedBuild ?? ["trunk"],
            severity: args.severity,
            pri: args.pri,
            type: args.type,
            steps: args.steps,
          },
        }),
      ),
  );
  server.registerTool(
    "zentao_update_bug",
    {
      title: "修改禅道 Bug",
      description: "修改 Bug。需要写模式和 confirm=true。",
      inputSchema: {
        id: requiredId,
        title: z.string().optional(),
        severity: z.number().int().optional(),
        pri: z.number().int().optional(),
        steps: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "bugs.update", id: args.id }, () =>
        domain.callEndpoint("bugs.update", {
          pathParams: { bugID: args.id },
          body: { title: args.title, severity: args.severity, pri: args.pri, steps: args.steps },
        }),
      ),
  );
  server.registerTool(
    "zentao_resolve_bug",
    {
      title: "解决禅道 Bug",
      description: "解决 Bug。需要写模式和 confirm=true。",
      inputSchema: {
        id: requiredId,
        resolution: z.string(),
        comment: z.string().optional(),
        assignedTo: z.string().optional(),
        resolvedBuild: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "bugs.resolve", id: args.id }, () =>
        domain.callEndpoint("bugs.resolve", {
          pathParams: { bugID: args.id },
          body: {
            resolution: args.resolution,
            comment: args.comment,
            assignedTo: args.assignedTo,
            resolvedBuild: args.resolvedBuild,
          },
        }),
      ),
  );
  registerBugAction(server, domain, options, "zentao_close_bug", "bugs.close", "关闭 Bug");
  registerBugAction(server, domain, options, "zentao_activate_bug", "bugs.activate", "激活 Bug");
  server.registerTool(
    "zentao_confirm_bug",
    {
      title: "确认禅道 Bug",
      description: "通过 v1 POST /bugs/{id}/confirm 确认 Bug。",
      inputSchema: {
        id: requiredId,
        assignedTo: z.string().optional(),
        pri: z.number().int().optional(),
        type: z.string().optional(),
        comment: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "bugs.confirm", id: args.id }, () =>
        domainCallV1(domain, "POST", `/bugs/${args.id}/confirm`, {
          assignedTo: args.assignedTo,
          pri: args.pri,
          type: args.type,
          comment: args.comment,
        }),
      ),
  );

  server.registerTool(
    "zentao_create_story",
    {
      title: "创建禅道需求",
      description: "创建研发需求。需要写模式和 confirm=true。",
      inputSchema: {
        productId: requiredId,
        title: z.string(),
        spec: z.string().optional(),
        pri: z.number().int().optional(),
        category: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "stories.create", title: args.title }, () =>
        domain.callEndpoint("stories.create", {
          body: {
            productID: args.productId,
            title: args.title,
            spec: args.spec,
            pri: args.pri,
            category: args.category,
          },
        }),
      ),
  );
  server.registerTool(
    "zentao_update_story",
    {
      title: "修改禅道需求",
      description: "修改需求其他字段。需要写模式和 confirm=true。",
      inputSchema: {
        id: requiredId,
        title: z.string().optional(),
        pri: z.number().int().optional(),
        assignedTo: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "stories.update", id: args.id }, () =>
        domain.callEndpoint("stories.update", {
          pathParams: { storyID: args.id },
          body: { title: args.title, pri: args.pri, assignedTo: args.assignedTo },
        }),
      ),
  );
  server.registerTool(
    "zentao_change_story",
    {
      title: "变更禅道需求",
      description: "变更需求标题或描述。需要写模式和 confirm=true。",
      inputSchema: {
        id: requiredId,
        title: z.string().optional(),
        spec: z.string().optional(),
        verify: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "stories.change", id: args.id }, () =>
        domain.callEndpoint("stories.change", {
          pathParams: { storyID: args.id },
          body: { title: args.title, spec: args.spec, verify: args.verify },
        }),
      ),
  );
  server.registerTool(
    "zentao_close_story",
    {
      title: "关闭禅道需求",
      description: "关闭需求。需要写模式和 confirm=true。",
      inputSchema: {
        id: requiredId,
        closedReason: z.string().optional(),
        comment: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "stories.close", id: args.id }, () =>
        domain.callEndpoint("stories.close", {
          pathParams: { storyID: args.id },
          body: { closedReason: args.closedReason, comment: args.comment },
        }),
      ),
  );
  server.registerTool(
    "zentao_activate_story",
    {
      title: "激活禅道需求",
      description: "激活需求。需要写模式和 confirm=true。",
      inputSchema: { id: requiredId, comment: z.string().optional(), confirm: confirmSchema },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "stories.activate", id: args.id }, () =>
        domain.callEndpoint("stories.activate", {
          pathParams: { storyID: args.id },
          body: { comment: args.comment },
        }),
      ),
  );

  server.registerTool(
    "zentao_upload_file",
    {
      title: "上传禅道附件",
      description:
        "用 multipart 上传本地文件并关联到 bug/story/task/testcase。需要写模式和 confirm=true。",
      inputSchema: {
        filePath: z.string().describe("运行 MCP 的机器上的绝对路径"),
        objectType: z.enum(["bug", "story", "task", "testcase"]),
        objectID: requiredId,
        filename: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "files.upload", filePath: args.filePath }, () =>
        domain.uploadFile(args),
      ),
  );

  server.registerTool(
    "zentao_add_comment",
    {
      title: "发表禅道评论",
      description:
        "给任务、Bug、需求、用例或待办追加评论。会依次尝试 v1 POST /actions、v1 POST /comments、v2 POST /actions。这些入口都未在真实禅道验证；全部失败时返回明确错误，不会伪造成功。",
      inputSchema: {
        objectType: commentTypeSchema,
        id: requiredId,
        comment: z.string().min(1),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(
        options,
        args.confirm,
        { action: "comment", objectType: args.objectType, id: args.id },
        () => domain.addComment(args.objectType, args.id, args.comment),
      ),
  );

  server.registerTool(
    "zentao_run_testcase",
    {
      title: "执行禅道用例",
      description: "通过 v1 POST /testcases/{id}/results 提交用例执行结果。",
      inputSchema: {
        id: requiredId,
        steps: z.array(z.object({ result: z.string(), real: z.string().optional() })),
        testtask: optionalId,
        version: optionalId,
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "testcases.run", id: args.id }, () =>
        domainCallV1(
          domain,
          "POST",
          `/testcases/${args.id}/results`,
          { steps: args.steps },
          { testtask: args.testtask, version: args.version },
        ),
      ),
  );

  server.registerTool(
    "zentao_add_task_effort",
    {
      title: "添加任务日志",
      description: "通过 v1 POST /tasks/{id}/estimate 登记工时。",
      inputSchema: {
        id: requiredId,
        date: z.array(z.string()),
        work: z.array(z.string()),
        consumed: z.array(z.number()),
        left: z.array(z.number()),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "tasks.estimate", id: args.id }, () =>
        domainCallV1(domain, "POST", `/tasks/${args.id}/estimate`, {
          date: args.date,
          work: args.work,
          consumed: args.consumed,
          left: args.left,
        }),
      ),
  );

  server.registerTool(
    "zentao_link_plan_stories",
    {
      title: "计划关联需求",
      description: "通过 v1 POST /productplans/{id}/linkstories 关联需求。",
      inputSchema: {
        id: requiredId,
        stories: z.array(z.number().int().positive()),
        confirm: confirmSchema,
      },
      annotations: write,
    },
    async (args) =>
      runWrite(options, args.confirm, { action: "productplans.linkstories", id: args.id }, () =>
        domainCallV1(domain, "POST", `/productplans/${args.id}/linkstories`, {
          stories: args.stories,
        }),
      ),
  );
}

function registerResources(server: McpServer, domain: ZentaoDomain): void {
  const staticResources: Array<{
    name: string;
    uri: string;
    title: string;
    read: () => Promise<unknown>;
  }> = [
    { name: "whoami", uri: "zentao://whoami", title: "当前用户", read: () => domain.whoami() },
    {
      name: "products",
      uri: "zentao://products",
      title: "产品列表",
      read: () => domain.listProducts({ limit: 50 }),
    },
    {
      name: "projects",
      uri: "zentao://projects",
      title: "项目列表",
      read: () => domain.listProjects({ limit: 50 }),
    },
    {
      name: "my-tasks",
      uri: "zentao://my/tasks",
      title: "我的任务",
      read: () => domain.listMyTasks({ limit: 50 }),
    },
    {
      name: "my-bugs",
      uri: "zentao://my/bugs",
      title: "我的 Bug",
      read: () => domain.listMyBugs({ limit: 50 }),
    },
  ];

  for (const item of staticResources) {
    server.registerResource(
      item.name,
      item.uri,
      { title: item.title, mimeType: "application/json" },
      async (uri) => {
        try {
          const data = await item.read();
          return {
            contents: [
              { uri: uri.href, mimeType: "application/json", text: JSON.stringify(data, null, 2) },
            ],
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return {
            contents: [
              {
                uri: uri.href,
                mimeType: "application/json",
                text: JSON.stringify({ error: message }, null, 2),
              },
            ],
          };
        }
      },
    );
  }

  const templates: Array<{
    name: string;
    template: string;
    title: string;
    read: (id: number) => Promise<unknown>;
  }> = [
    {
      name: "task",
      template: "zentao://task/{id}",
      title: "禅道任务",
      read: (id) => domain.getTask(id),
    },
    {
      name: "bug",
      template: "zentao://bug/{id}",
      title: "禅道 Bug",
      read: (id) => domain.getBug(id),
    },
    {
      name: "story",
      template: "zentao://story/{id}",
      title: "禅道需求",
      read: (id) => domain.getStory(id),
    },
    {
      name: "product",
      template: "zentao://product/{id}",
      title: "禅道产品",
      read: (id) => domain.getProduct(id),
    },
    {
      name: "project",
      template: "zentao://project/{id}",
      title: "禅道项目",
      read: (id) => domain.getProject(id),
    },
    {
      name: "testcase",
      template: "zentao://testcase/{id}",
      title: "禅道用例",
      read: (id) => domain.getTestcase(id),
    },
  ];

  for (const item of templates) {
    server.registerResource(
      item.name,
      new ResourceTemplate(item.template, {
        list: async () => {
          try {
            if (item.name === "product") {
              const listed = await domain.listProducts({ limit: 50 });
              return {
                resources: listed.items.map((entry) => ({
                  uri: `zentao://product/${entry.id}`,
                  name: String(entry.name ?? entry.id),
                })),
              };
            }
            if (item.name === "project") {
              const listed = await domain.listProjects({ limit: 50 });
              return {
                resources: listed.items.map((entry) => ({
                  uri: `zentao://project/${entry.id}`,
                  name: String(entry.name ?? entry.id),
                })),
              };
            }
            if (item.name === "task") {
              const listed = await domain.listMyTasks({ limit: 50 });
              return {
                resources: listed.items.map((entry) => ({
                  uri: `zentao://task/${entry.id}`,
                  name: String(entry.title ?? entry.id),
                })),
              };
            }
            if (item.name === "bug") {
              const listed = await domain.listMyBugs({ limit: 50 });
              return {
                resources: listed.items.map((entry) => ({
                  uri: `zentao://bug/${entry.id}`,
                  name: String(entry.title ?? entry.id),
                })),
              };
            }
          } catch {
            return { resources: [] };
          }
          return { resources: [] };
        },
      }),
      { title: item.title, mimeType: "application/json" },
      async (uri, variables) => {
        const id = Number(variables.id);
        const data = await item.read(id);
        return {
          contents: [
            { uri: uri.href, mimeType: "application/json", text: JSON.stringify(data, null, 2) },
          ],
        };
      },
    );
  }
}

function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "zentao_my_bugs",
    {
      title: "处理我的 Bug",
      description: "列出并分析当前账号的未关闭 Bug。",
    },
    async () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: "请调用 zentao_list_my_bugs，总结我名下未关闭 Bug 的优先级、状态和建议处理顺序。需要详情时再调用 zentao_get_bug。",
          },
        },
      ],
    }),
  );
  server.registerPrompt(
    "zentao_daily_report",
    {
      title: "禅道日报",
      description: "根据我的任务、Bug 和需求起草日报。",
    },
    async () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: "请分别调用 zentao_list_my_tasks、zentao_list_my_bugs、zentao_list_my_stories，起草今日进展、阻塞和明日计划。",
          },
        },
      ],
    }),
  );
  server.registerPrompt(
    "zentao_triage_bug",
    {
      title: "分诊 Bug",
      description: "读取指定 Bug 并给出分诊建议。",
      argsSchema: { id: z.string().describe("Bug ID") },
    },
    async ({ id }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `请调用 zentao_get_bug 读取 Bug #${id}，总结重现步骤、严重程度，并给出是否确认、解决或继续追踪的建议。`,
          },
        },
      ],
    }),
  );
}

function registerPagedList(
  server: McpServer,
  name: string,
  title: string,
  description: string,
  loader: (args: {
    browseType?: "all" | "noclosed" | "closed";
    limit?: number;
    page?: number;
  }) => Promise<unknown>,
): void {
  server.registerTool(
    name,
    {
      title,
      description,
      inputSchema: { browseType: browseTypeSchema, limit: limitSchema, page: pageSchema },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => loader(args)),
  );
}

function registerTaskAction(
  server: McpServer,
  domain: ZentaoDomain,
  options: ServerOptions,
  name: string,
  endpoint: "tasks.start" | "tasks.finish" | "tasks.close" | "tasks.activate",
  title: string,
): void {
  server.registerTool(
    name,
    {
      title,
      description: `${title}。需要写模式和 confirm=true。`,
      inputSchema: {
        id: requiredId,
        assignedTo: z.string().optional(),
        comment: z.string().optional(),
        currentConsumed: z.number().optional(),
        realStarted: z.string().optional(),
        finishedDate: z.string().optional(),
        confirm: confirmSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) =>
      runWrite(options, args.confirm, { action: endpoint, id: args.id }, () =>
        domain.callEndpoint(endpoint, {
          pathParams: { taskID: args.id },
          body: {
            assignedTo: args.assignedTo,
            comment: args.comment,
            currentConsumed: args.currentConsumed,
            realStarted: args.realStarted,
            finishedDate: args.finishedDate,
          },
        }),
      ),
  );
}

function registerBugAction(
  server: McpServer,
  domain: ZentaoDomain,
  options: ServerOptions,
  name: string,
  endpoint: "bugs.close" | "bugs.activate",
  title: string,
): void {
  server.registerTool(
    name,
    {
      title,
      description: `${title}。需要写模式和 confirm=true。`,
      inputSchema: { id: requiredId, comment: z.string().optional(), confirm: confirmSchema },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) =>
      runWrite(options, args.confirm, { action: endpoint, id: args.id }, () =>
        domain.callEndpoint(endpoint, {
          pathParams: { bugID: args.id },
          body: { comment: args.comment },
        }),
      ),
  );
}

async function runWrite(
  options: ServerOptions,
  confirm: boolean | undefined,
  preview: Record<string, unknown>,
  execute: () => Promise<unknown>,
) {
  return runTool(async () => {
    assertWriteEnabled(options.enableWrite);
    return dryRunOrExecute(confirm, preview, execute);
  });
}

async function domainCallV1(
  domain: ZentaoDomain,
  method: "POST" | "PUT",
  path: string,
  body?: unknown,
  query?: Record<string, string | number | undefined>,
) {
  return domain.callV1(method, path, body, query);
}

function idTool(title: string, description: string) {
  return {
    title,
    description,
    inputSchema: { id: requiredId },
    annotations: { readOnlyHint: true, openWorldHint: true },
  };
}

const browseTypeSchema = z.enum(["all", "noclosed", "closed"]).optional();
const limitSchema = z.number().int().min(1).max(200).optional();
const pageSchema = z.number().int().min(1).optional();
const requiredId = z.number().int().positive();
const optionalId = z.number().int().positive().optional();
const confirmSchema = z.boolean().optional();
const commentTypeSchema = z.enum(["task", "bug", "story", "testcase", "todo"]);
const endpointSchema = z.string();
const pathParamsSchema = z.record(z.string(), z.union([z.string(), z.number()])).optional();
const querySchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional();
const bodySchema = z.record(z.string(), z.unknown()).optional();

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

export type { CommentObjectType };
