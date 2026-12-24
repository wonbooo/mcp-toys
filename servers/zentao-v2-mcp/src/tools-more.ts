import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ZentaoDomain } from "./client/domain.ts";
import { runTool } from "./mcp-helpers.ts";
import { runWrite } from "./write.ts";

const requiredId = z.number().int().positive();
const optionalId = z.number().int().positive().optional();
const limitSchema = z.number().int().min(1).max(200).optional();
const pageSchema = z.number().int().min(1).optional();
const confirmSchema = z.boolean().optional();
const read = { readOnlyHint: true, openWorldHint: true };
const write = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

export function registerMoreTools(
  server: McpServer,
  domain: ZentaoDomain,
  options: { enableWrite: boolean },
): void {
  server.registerTool(
    "zentao_list_programs",
    {
      title: "禅道项目集列表",
      description: "分页列出项目集。",
      inputSchema: { status: z.string().optional(), limit: limitSchema, page: pageSchema },
      annotations: read,
    },
    async (args) => runTool(() => domain.listPrograms(args)),
  );
  server.registerTool(
    "zentao_get_program",
    {
      title: "禅道项目集详情",
      description: "按项目集 ID 获取详情。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getProgram(args.id)),
  );

  server.registerTool(
    "zentao_list_epics",
    {
      title: "禅道业务需求列表",
      description: "列出某个产品下的业务需求。",
      inputSchema: {
        productId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listEpics(args)),
  );
  server.registerTool(
    "zentao_get_epic",
    {
      title: "禅道业务需求详情",
      description: "按业务需求 ID 获取详情。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getEpic(args.id)),
  );

  server.registerTool(
    "zentao_list_requirements",
    {
      title: "禅道用户需求列表",
      description: "列出某个产品下的用户需求。",
      inputSchema: {
        productId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listRequirements(args)),
  );
  server.registerTool(
    "zentao_get_requirement",
    {
      title: "禅道用户需求详情",
      description: "按用户需求 ID 获取详情。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getRequirement(args.id)),
  );

  server.registerTool(
    "zentao_list_feedbacks",
    {
      title: "禅道反馈列表",
      description: "列出某个产品下的反馈。",
      inputSchema: {
        productId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listFeedbacks(args)),
  );
  server.registerTool(
    "zentao_get_feedback",
    {
      title: "禅道反馈详情",
      description: "按反馈 ID 获取详情。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getFeedback(args.id)),
  );

  server.registerTool(
    "zentao_list_tickets",
    {
      title: "禅道工单列表",
      description: "列出某个产品下的工单。",
      inputSchema: {
        productId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listTickets(args)),
  );
  server.registerTool(
    "zentao_get_ticket",
    {
      title: "禅道工单详情",
      description: "按工单 ID 获取详情。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getTicket(args.id)),
  );

  server.registerTool(
    "zentao_list_systems",
    {
      title: "禅道应用列表",
      description: "列出某个产品下的应用。",
      inputSchema: { productId: requiredId, limit: limitSchema },
      annotations: read,
    },
    async (args) => runTool(() => domain.listSystems(args)),
  );
  server.registerTool(
    "zentao_get_system",
    {
      title: "禅道应用详情",
      description: "官方 v2 没有应用详情 GET，需提供 productId 从列表回填。",
      inputSchema: { id: requiredId, productId: optionalId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getSystem(args.id, args.productId)),
  );

  server.registerTool(
    "zentao_rename_file",
    {
      title: "重命名禅道附件",
      description: "修改附件名称。需要写模式和 confirm=true。",
      inputSchema: { id: requiredId, fileName: z.string(), confirm: confirmSchema },
      annotations: write,
    },
    async (args) =>
      runWrite(options.enableWrite, args.confirm, { action: "files.rename", id: args.id }, () =>
        domain.renameFile(args.id, args.fileName),
      ),
  );
  server.registerTool(
    "zentao_delete_file",
    {
      title: "删除禅道附件",
      description: "删除附件。需要写模式和 confirm=true。",
      inputSchema: { id: requiredId, confirm: confirmSchema },
      annotations: write,
    },
    async (args) =>
      runWrite(options.enableWrite, args.confirm, { action: "files.delete", id: args.id }, () =>
        domain.deleteFile(args.id),
      ),
  );
  server.registerTool(
    "zentao_download_file",
    {
      title: "下载禅道附件到本地",
      description: "把附件保存到运行 MCP 的机器路径。读取失败时返回明确错误。",
      inputSchema: { id: requiredId, savePath: z.string() },
      annotations: read,
    },
    async (args) => runTool(() => domain.downloadFileTo(args.id, args.savePath)),
  );

  server.registerTool(
    "zentao_list_doclibs",
    {
      title: "禅道文档库列表",
      description: "通过 v1 /doclibs 列出文档库。",
      annotations: read,
    },
    async () => runTool(() => domain.listDocLibs()),
  );
  server.registerTool(
    "zentao_list_docs",
    {
      title: "禅道文档列表",
      description: "通过 v1 /docs 列出文档，可按文档库过滤。",
      inputSchema: { libId: optionalId },
      annotations: read,
    },
    async (args) => runTool(() => domain.listDocs(args.libId)),
  );
  server.registerTool(
    "zentao_get_doc",
    {
      title: "禅道文档详情",
      description: "通过 v1 /docs/{id} 读取文档。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getDoc(args.id)),
  );

  server.registerTool(
    "zentao_list_kanban_projects",
    {
      title: "禅道看板项目",
      description: "列出 model=kanban 的项目。没有独立看板列接口。",
      inputSchema: { limit: limitSchema },
      annotations: read,
    },
    async (args) => runTool(() => domain.listKanbanProjects(args)),
  );
  server.registerTool(
    "zentao_search",
    {
      title: "禅道关键词搜索",
      description: "在 Bug、需求、任务标题中搜索。官方没有全局搜索接口，结果受扫描上限约束。",
      inputSchema: { keyword: z.string().min(1), limit: limitSchema },
      annotations: read,
    },
    async (args) => runTool(() => domain.search(args.keyword, args)),
  );
  server.registerTool(
    "zentao_effort_stats",
    {
      title: "禅道工时统计",
      description: "有 taskId 时读 v1 任务日志；否则尝试 v1 /reports。",
      inputSchema: { taskId: optionalId, year: z.string().optional() },
      annotations: read,
    },
    async (args) => runTool(() => domain.effortStats(args)),
  );

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_program",
    title: "创建项目集",
    schema: {
      name: z.string(),
      begin: z.string(),
      end: z.string(),
      PM: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "programs.create", name: args.name }),
    execute: (args) =>
      domain.callEndpoint("programs.create", {
        body: { name: args.name, begin: args.begin, end: args.end, PM: args.PM, desc: args.desc },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_program",
    title: "修改项目集",
    schema: {
      id: requiredId,
      name: z.string(),
      begin: z.string(),
      end: z.string(),
      PM: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "programs.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("programs.update", {
        pathParams: { programID: args.id },
        body: { name: args.name, begin: args.begin, end: args.end, PM: args.PM, desc: args.desc },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_epic",
    title: "创建业务需求",
    schema: {
      productId: requiredId,
      title: z.string(),
      spec: z.string().optional(),
      pri: z.number().int().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "epics.create", title: args.title }),
    execute: (args) =>
      domain.callEndpoint("epics.create", {
        body: { productID: args.productId, title: args.title, spec: args.spec, pri: args.pri },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_epic",
    title: "修改业务需求",
    schema: {
      id: requiredId,
      title: z.string().optional(),
      pri: z.number().int().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "epics.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("epics.update", {
        pathParams: { epicID: args.id },
        body: { title: args.title, pri: args.pri },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_change_epic",
    title: "变更业务需求",
    schema: {
      id: requiredId,
      title: z.string().optional(),
      spec: z.string().optional(),
      verify: z.string().optional(),
      reviewer: z.array(z.string()).optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "epics.change", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("epics.change", {
        pathParams: { epicID: args.id },
        body: {
          title: args.title,
          spec: args.spec,
          verify: args.verify,
          reviewer: args.reviewer ?? [],
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_close_epic",
    title: "关闭业务需求",
    schema: {
      id: requiredId,
      closedReason: z.string(),
      comment: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "epics.close", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("epics.close", {
        pathParams: { epicID: args.id },
        body: { closedReason: args.closedReason, comment: args.comment },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_activate_epic",
    title: "激活业务需求",
    schema: { id: requiredId, comment: z.string().optional(), confirm: confirmSchema },
    preview: (args) => ({ action: "epics.activate", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("epics.activate", {
        pathParams: { epicID: args.id },
        body: { comment: args.comment },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_requirement",
    title: "创建用户需求",
    schema: {
      productId: requiredId,
      title: z.string(),
      spec: z.string().optional(),
      pri: z.number().int().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "requirements.create", title: args.title }),
    execute: (args) =>
      domain.callEndpoint("requirements.create", {
        body: { productID: args.productId, title: args.title, spec: args.spec, pri: args.pri },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_requirement",
    title: "修改用户需求",
    schema: {
      id: requiredId,
      title: z.string().optional(),
      pri: z.number().int().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "requirements.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("requirements.update", {
        pathParams: { requirementID: args.id },
        body: { title: args.title, pri: args.pri },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_change_requirement",
    title: "变更用户需求",
    schema: {
      id: requiredId,
      title: z.string().optional(),
      spec: z.string().optional(),
      verify: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "requirements.change", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("requirements.change", {
        pathParams: { requirementID: args.id },
        body: { title: args.title, spec: args.spec, verify: args.verify },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_close_requirement",
    title: "关闭用户需求",
    schema: {
      id: requiredId,
      closedReason: z.string(),
      comment: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "requirements.close", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("requirements.close", {
        pathParams: { requirementID: args.id },
        body: { closedReason: args.closedReason, comment: args.comment },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_activate_requirement",
    title: "激活用户需求",
    schema: { id: requiredId, comment: z.string().optional(), confirm: confirmSchema },
    preview: (args) => ({ action: "requirements.activate", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("requirements.activate", {
        pathParams: { requirementID: args.id },
        body: { comment: args.comment },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_feedback",
    title: "创建反馈",
    schema: {
      productId: requiredId,
      title: z.string(),
      desc: z.string().optional(),
      type: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "feedbacks.create", title: args.title }),
    execute: (args) =>
      domain.callEndpoint("feedbacks.create", {
        body: { product: args.productId, title: args.title, desc: args.desc, type: args.type },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_feedback",
    title: "修改反馈",
    schema: {
      id: requiredId,
      title: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "feedbacks.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("feedbacks.update", {
        pathParams: { feedbackID: args.id },
        body: { title: args.title, desc: args.desc },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_assign_feedback",
    title: "指派反馈",
    schema: {
      id: requiredId,
      assignedTo: z.string(),
      comment: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "feedbacks.assign", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/feedbacks/${args.id}/assign`, {
        assignedTo: args.assignedTo,
        comment: args.comment,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_close_feedback",
    title: "关闭反馈",
    schema: { id: requiredId, comment: z.string().optional(), confirm: confirmSchema },
    preview: (args) => ({ action: "feedbacks.close", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("feedbacks.close", {
        pathParams: { feedbackID: args.id },
        body: { comment: args.comment },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_ticket",
    title: "创建工单",
    schema: {
      productId: requiredId,
      title: z.string(),
      desc: z.string().optional(),
      assignedTo: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "tickets.create", title: args.title }),
    execute: (args) =>
      domain.callEndpoint("tickets.create", {
        body: {
          product: args.productId,
          title: args.title,
          desc: args.desc,
          assignedTo: args.assignedTo,
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_ticket",
    title: "修改工单",
    schema: {
      id: requiredId,
      title: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "tickets.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("tickets.update", {
        pathParams: { ticketID: args.id },
        body: { title: args.title, desc: args.desc },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_close_ticket",
    title: "关闭工单",
    schema: { id: requiredId, comment: z.string().optional(), confirm: confirmSchema },
    preview: (args) => ({ action: "tickets.close", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("tickets.close", {
        pathParams: { ticketID: args.id },
        body: { comment: args.comment },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_system",
    title: "创建应用",
    schema: {
      productId: requiredId,
      name: z.string(),
      integrated: z.number().int().optional(),
      children: z.array(z.number().int()).optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "systems.create", name: args.name }),
    execute: (args) =>
      domain.callEndpoint("systems.create", {
        body: {
          productID: args.productId,
          name: args.name,
          integrated: args.integrated ?? 0,
          children: args.children ?? [],
          desc: args.desc,
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_system",
    title: "修改应用",
    schema: {
      id: requiredId,
      name: z.string(),
      children: z.array(z.number().int()).optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "systems.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("systems.update", {
        pathParams: { systemID: args.id },
        body: { name: args.name, children: args.children ?? [], desc: args.desc },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_product",
    title: "创建产品",
    schema: {
      name: z.string(),
      program: optionalId,
      type: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "products.create", name: args.name }),
    execute: (args) =>
      domain.callEndpoint("products.create", {
        body: { name: args.name, program: args.program, type: args.type, desc: args.desc },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_product",
    title: "修改产品",
    schema: {
      id: requiredId,
      name: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "products.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("products.update", {
        pathParams: { productID: args.id },
        body: { name: args.name, desc: args.desc },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_project",
    title: "创建项目",
    schema: {
      name: z.string(),
      model: z.string(),
      begin: z.string(),
      end: z.string(),
      products: z.array(z.number().int()).optional(),
      parent: optionalId,
      PM: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "projects.create", name: args.name }),
    execute: (args) =>
      domain.callEndpoint("projects.create", {
        body: {
          name: args.name,
          model: args.model,
          begin: args.begin,
          end: args.end,
          products: args.products,
          parent: args.parent,
          PM: args.PM,
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_project",
    title: "修改项目",
    schema: {
      id: requiredId,
      name: z.string(),
      model: z.string(),
      begin: z.string(),
      end: z.string(),
      PM: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "projects.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("projects.update", {
        pathParams: { projectID: args.id },
        body: {
          name: args.name,
          model: args.model,
          begin: args.begin,
          end: args.end,
          PM: args.PM,
          workflowGroup: 0,
        },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_execution",
    title: "创建执行",
    schema: {
      projectId: requiredId,
      name: z.string(),
      begin: z.string(),
      end: z.string(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "executions.create", name: args.name }),
    execute: (args) =>
      domain.callEndpoint("executions.create", {
        body: { project: args.projectId, name: args.name, begin: args.begin, end: args.end },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_execution",
    title: "修改执行",
    schema: {
      id: requiredId,
      name: z.string().optional(),
      begin: z.string().optional(),
      end: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "executions.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("executions.update", {
        pathParams: { executionID: args.id },
        body: { name: args.name, begin: args.begin, end: args.end },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_plan",
    title: "创建产品计划",
    schema: {
      productId: requiredId,
      title: z.string(),
      begin: z.string().optional(),
      end: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "productplans.create", title: args.title }),
    execute: (args) =>
      domain.callEndpoint("productplans.create", {
        body: {
          productID: args.productId,
          title: args.title,
          begin: args.begin,
          end: args.end,
          desc: args.desc,
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_plan",
    title: "修改产品计划",
    schema: {
      id: requiredId,
      title: z.string().optional(),
      begin: z.string().optional(),
      end: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "productplans.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("productplans.update", {
        pathParams: { productplanID: args.id },
        body: { title: args.title, begin: args.begin, end: args.end, desc: args.desc },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_unlink_plan_stories",
    title: "计划取消关联需求",
    schema: {
      id: requiredId,
      stories: z.array(z.number().int().positive()),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "productplans.unlinkstories", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/productplans/${args.id}/unlinkstories`, { stories: args.stories }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_link_plan_bugs",
    title: "计划关联 Bug",
    schema: { id: requiredId, bugs: z.array(z.number().int().positive()), confirm: confirmSchema },
    preview: (args) => ({ action: "productplans.linkbugs", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/productplans/${args.id}/linkbugs`, { bugs: args.bugs }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_unlink_plan_bugs",
    title: "计划取消关联 Bug",
    schema: { id: requiredId, bugs: z.array(z.number().int().positive()), confirm: confirmSchema },
    preview: (args) => ({ action: "productplans.unlinkbugs", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/productplans/${args.id}/unlinkbugs`, { bugs: args.bugs }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_release",
    title: "创建发布",
    schema: {
      productId: requiredId,
      system: requiredId,
      name: z.string(),
      build: z.array(z.union([z.string(), z.number()])),
      date: z.string(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "releases.create", name: args.name }),
    execute: (args) =>
      domain.callEndpoint("releases.create", {
        body: {
          productID: args.productId,
          system: args.system,
          name: args.name,
          build: args.build,
          date: args.date,
          desc: args.desc,
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_release",
    title: "修改发布",
    schema: {
      id: requiredId,
      system: requiredId,
      name: z.string(),
      build: z.array(z.union([z.string(), z.number()])),
      date: z.string(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "releases.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("releases.update", {
        pathParams: { releasID: args.id },
        body: {
          system: args.system,
          name: args.name,
          build: args.build,
          date: args.date,
          desc: args.desc,
        },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_testcase",
    title: "创建用例",
    schema: {
      productId: requiredId,
      title: z.string(),
      pri: z.number().int().optional(),
      precondition: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "testcases.create", title: args.title }),
    execute: (args) =>
      domain.callEndpoint("testcases.create", {
        body: {
          productID: args.productId,
          title: args.title,
          pri: args.pri,
          precondition: args.precondition,
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_testcase",
    title: "修改用例",
    schema: {
      id: requiredId,
      title: z.string(),
      pri: z.number().int().optional(),
      precondition: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "testcases.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("testcases.update", {
        pathParams: { testcasID: args.id },
        body: { title: args.title, pri: args.pri, precondition: args.precondition },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_testtask",
    title: "创建测试单",
    schema: {
      productId: requiredId,
      name: z.string(),
      build: requiredId,
      begin: z.string(),
      end: z.string(),
      executionId: optionalId,
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "testtasks.create", name: args.name }),
    execute: (args) =>
      domain.callEndpoint("testtasks.create", {
        body: {
          productID: args.productId,
          name: args.name,
          build: args.build,
          begin: args.begin,
          end: args.end,
          execution: args.executionId,
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_testtask",
    title: "修改测试单",
    schema: {
      id: requiredId,
      name: z.string(),
      build: requiredId,
      begin: z.string(),
      end: z.string(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "testtasks.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("testtasks.update", {
        pathParams: { testtaskID: args.id },
        body: { name: args.name, build: args.build, begin: args.begin, end: args.end },
      }),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_build",
    title: "创建版本",
    schema: {
      executionId: requiredId,
      productId: requiredId,
      name: z.string(),
      system: requiredId,
      builder: z.string(),
      date: z.string(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "builds.create", name: args.name }),
    execute: (args) =>
      domain.callEndpoint("builds.create", {
        body: {
          executionID: args.executionId,
          product: args.productId,
          name: args.name,
          system: args.system,
          builder: args.builder,
          date: args.date,
          desc: args.desc,
        },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_build",
    title: "修改版本",
    schema: {
      id: requiredId,
      executionId: requiredId,
      productId: requiredId,
      name: z.string(),
      system: requiredId,
      builder: z.string(),
      date: z.string(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "builds.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("builds.update", {
        pathParams: { buildID: args.id },
        body: {
          execution: args.executionId,
          product: args.productId,
          name: args.name,
          system: args.system,
          builder: args.builder,
          date: args.date,
          desc: args.desc,
        },
      }),
  });

  const deletes: Array<{
    name: string;
    title: string;
    endpoint:
      | "bugs.delete"
      | "builds.delete"
      | "epics.delete"
      | "executions.delete"
      | "feedbacks.delete"
      | "products.delete"
      | "productplans.delete"
      | "programs.delete"
      | "projects.delete"
      | "releases.delete"
      | "requirements.delete"
      | "stories.delete"
      | "tasks.delete"
      | "testcases.delete"
      | "testtasks.delete"
      | "tickets.delete"
      | "users.delete";
    pathKey: string;
  }> = [
    { name: "zentao_delete_bug", title: "删除 Bug", endpoint: "bugs.delete", pathKey: "bugID" },
    {
      name: "zentao_delete_build",
      title: "删除版本",
      endpoint: "builds.delete",
      pathKey: "buildID",
    },
    {
      name: "zentao_delete_epic",
      title: "删除业务需求",
      endpoint: "epics.delete",
      pathKey: "epicID",
    },
    {
      name: "zentao_delete_execution",
      title: "删除执行",
      endpoint: "executions.delete",
      pathKey: "executionID",
    },
    {
      name: "zentao_delete_feedback",
      title: "删除反馈",
      endpoint: "feedbacks.delete",
      pathKey: "feedbackID",
    },
    {
      name: "zentao_delete_product",
      title: "删除产品",
      endpoint: "products.delete",
      pathKey: "productID",
    },
    {
      name: "zentao_delete_plan",
      title: "删除计划",
      endpoint: "productplans.delete",
      pathKey: "productplanID",
    },
    {
      name: "zentao_delete_program",
      title: "删除项目集",
      endpoint: "programs.delete",
      pathKey: "programID",
    },
    {
      name: "zentao_delete_project",
      title: "删除项目",
      endpoint: "projects.delete",
      pathKey: "projectID",
    },
    {
      name: "zentao_delete_release",
      title: "删除发布",
      endpoint: "releases.delete",
      pathKey: "releasID",
    },
    {
      name: "zentao_delete_requirement",
      title: "删除用户需求",
      endpoint: "requirements.delete",
      pathKey: "requirementID",
    },
    {
      name: "zentao_delete_story",
      title: "删除需求",
      endpoint: "stories.delete",
      pathKey: "storyID",
    },
    { name: "zentao_delete_task", title: "删除任务", endpoint: "tasks.delete", pathKey: "taskID" },
    {
      name: "zentao_delete_testcase",
      title: "删除用例",
      endpoint: "testcases.delete",
      pathKey: "testcasID",
    },
    {
      name: "zentao_delete_testtask",
      title: "删除测试单",
      endpoint: "testtasks.delete",
      pathKey: "testtaskID",
    },
    {
      name: "zentao_delete_ticket",
      title: "删除工单",
      endpoint: "tickets.delete",
      pathKey: "ticketID",
    },
    { name: "zentao_delete_user", title: "删除用户", endpoint: "users.delete", pathKey: "userID" },
  ];

  for (const item of deletes) {
    registerNamedWrite(server, domain, options, {
      name: item.name,
      title: item.title,
      schema: { id: requiredId, confirm: confirmSchema },
      preview: (args) => ({ action: item.endpoint, id: args.id }),
      execute: (args) =>
        domain.callEndpoint(item.endpoint, {
          pathParams: { [item.pathKey]: args.id },
        }),
    });
  }

  registerNamedWrite(server, domain, options, {
    name: "zentao_delete_todo",
    title: "删除待办",
    schema: { id: requiredId, confirm: confirmSchema },
    preview: (args) => ({ action: "todos.delete", id: args.id }),
    execute: (args) => domain.callV1("DELETE", `/todos/${args.id}`),
  });

  server.registerTool(
    "zentao_list_issues",
    {
      title: "禅道问题列表",
      description: "通过 v1 列出问题。提供 projectId 时列项目问题，否则列当前账号问题。",
      inputSchema: {
        projectId: optionalId,
        type: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listIssues(args)),
  );
  server.registerTool(
    "zentao_get_issue",
    {
      title: "禅道问题详情",
      description: "通过 v1 /issues/{id} 读取问题。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getIssue(args.id)),
  );
  registerNamedWrite(server, domain, options, {
    name: "zentao_create_issue",
    title: "创建问题",
    schema: {
      projectId: requiredId,
      type: z.string(),
      title: z.string(),
      severity: z.union([z.string(), z.number()]),
      pri: z.union([z.string(), z.number()]).optional(),
      assignedTo: z.string().optional(),
      deadline: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.projects.issues.create", title: args.title }),
    execute: (args) =>
      domain.callV1("POST", `/projects/${args.projectId}/issues`, {
        type: args.type,
        title: args.title,
        severity: args.severity,
        pri: args.pri,
        assignedTo: args.assignedTo,
        deadline: args.deadline,
        desc: args.desc,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_issue",
    title: "修改问题",
    schema: {
      id: requiredId,
      type: z.string().optional(),
      title: z.string().optional(),
      severity: z.union([z.string(), z.number()]).optional(),
      pri: z.union([z.string(), z.number()]).optional(),
      assignedTo: z.string().optional(),
      deadline: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.issues.update", id: args.id }),
    execute: (args) =>
      domain.callV1("PUT", `/issues/${args.id}`, {
        type: args.type,
        title: args.title,
        severity: args.severity,
        pri: args.pri,
        assignedTo: args.assignedTo,
        deadline: args.deadline,
        desc: args.desc,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_delete_issue",
    title: "删除问题",
    schema: { id: requiredId, confirm: confirmSchema },
    preview: (args) => ({ action: "v1.issues.delete", id: args.id }),
    execute: (args) => domain.callV1("DELETE", `/issues/${args.id}`),
  });

  server.registerTool(
    "zentao_list_risks",
    {
      title: "禅道风险列表",
      description: "通过 v1 列出风险。提供 projectId 时列项目风险，否则列当前账号风险。",
      inputSchema: {
        projectId: optionalId,
        type: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listRisks(args)),
  );
  server.registerTool(
    "zentao_get_risk",
    {
      title: "禅道风险详情",
      description: "通过 v1 /risks/{id} 读取风险。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getRisk(args.id)),
  );
  registerNamedWrite(server, domain, options, {
    name: "zentao_create_risk",
    title: "创建风险",
    schema: {
      projectId: requiredId,
      name: z.string(),
      source: z.string().optional(),
      category: z.string().optional(),
      strategy: z.string().optional(),
      assignedTo: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.projects.risks.create", name: args.name }),
    execute: (args) =>
      domain.callV1("POST", `/projects/${args.projectId}/risks`, {
        name: args.name,
        source: args.source,
        category: args.category,
        strategy: args.strategy,
        assignedTo: args.assignedTo,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_risk",
    title: "修改风险",
    schema: {
      id: requiredId,
      name: z.string().optional(),
      source: z.string().optional(),
      category: z.string().optional(),
      strategy: z.string().optional(),
      status: z.string().optional(),
      assignedTo: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.risks.update", id: args.id }),
    execute: (args) =>
      domain.callV1("PUT", `/risks/${args.id}`, {
        name: args.name,
        source: args.source,
        category: args.category,
        strategy: args.strategy,
        status: args.status,
        assignedTo: args.assignedTo,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_delete_risk",
    title: "删除风险",
    schema: { id: requiredId, confirm: confirmSchema },
    preview: (args) => ({ action: "v1.risks.delete", id: args.id }),
    execute: (args) => domain.callV1("DELETE", `/risks/${args.id}`),
  });

  server.registerTool(
    "zentao_list_testsuites",
    {
      title: "禅道套件列表",
      description: "通过 v1 /products/{id}/testsuites 列出套件。官方没有套件修改接口。",
      inputSchema: { productId: requiredId, limit: limitSchema, page: pageSchema },
      annotations: read,
    },
    async (args) => runTool(() => domain.listTestsuites(args)),
  );
  server.registerTool(
    "zentao_get_testsuite",
    {
      title: "禅道套件详情",
      description: "通过 v1 /testsuites/{id} 读取套件。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getTestsuite(args.id)),
  );
  registerNamedWrite(server, domain, options, {
    name: "zentao_create_testsuite",
    title: "创建套件",
    schema: {
      productId: requiredId,
      name: z.string(),
      type: z.string().optional(),
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.products.testsuites.create", name: args.name }),
    execute: (args) =>
      domain.callV1("POST", `/products/${args.productId}/testsuites`, {
        name: args.name,
        type: args.type,
        desc: args.desc,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_delete_testsuite",
    title: "删除套件",
    schema: { id: requiredId, confirm: confirmSchema },
    preview: (args) => ({ action: "v1.testsuites.delete", id: args.id }),
    execute: (args) => domain.callV1("DELETE", `/testsuites/${args.id}`),
  });

  server.registerTool(
    "zentao_get_department",
    {
      title: "禅道部门详情",
      description: "通过 v1 /departments/{id} 读取部门。官方没有部门创建接口。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getDepartment(args.id)),
  );
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_department",
    title: "修改部门",
    schema: {
      id: requiredId,
      name: z.string(),
      parent: optionalId,
      manager: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.departments.update", id: args.id }),
    execute: (args) =>
      domain.callV1("PUT", `/departments/${args.id}`, {
        name: args.name,
        parent: args.parent,
        manager: args.manager,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_delete_department",
    title: "删除部门",
    schema: { id: requiredId, confirm: confirmSchema },
    preview: (args) => ({ action: "v1.departments.delete", id: args.id }),
    execute: (args) => domain.callV1("DELETE", `/departments/${args.id}`),
  });

  server.registerTool(
    "zentao_list_tasks",
    {
      title: "禅道执行任务列表",
      description: "列出某个执行下的全部任务。",
      inputSchema: {
        executionId: requiredId,
        status: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listTasks(args)),
  );
  server.registerTool(
    "zentao_list_project_executions",
    {
      title: "禅道项目执行列表",
      description: "列出某个项目下的执行。",
      inputSchema: {
        projectId: requiredId,
        status: z.enum(["all", "undone", "wait", "doing"]).optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listExecutions(args)),
  );
  server.registerTool(
    "zentao_list_program_products",
    {
      title: "禅道项目集产品列表",
      description: "列出某个项目集下的产品。",
      inputSchema: {
        programId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) =>
      runTool(() =>
        domain.listProducts({
          programId: args.programId,
          browseType: args.browseType as "all" | "noclosed" | "closed" | undefined,
          limit: args.limit,
          page: args.page,
        }),
      ),
  );
  server.registerTool(
    "zentao_list_program_projects",
    {
      title: "禅道项目集项目列表",
      description: "列出某个项目集下的项目。",
      inputSchema: {
        programId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) =>
      runTool(() =>
        domain.listProjects({
          programId: args.programId,
          browseType: args.browseType as "all" | "noclosed" | "closed" | undefined,
          limit: args.limit,
          page: args.page,
        }),
      ),
  );
  server.registerTool(
    "zentao_list_product_projects",
    {
      title: "禅道产品项目列表",
      description: "通过 v1 /products/{id}/projects 列出产品下的项目。",
      inputSchema: {
        productId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) =>
      runTool(() =>
        domain.listProjects({
          productId: args.productId,
          browseType: args.browseType as "all" | "noclosed" | "closed" | undefined,
          limit: args.limit,
          page: args.page,
        }),
      ),
  );
  server.registerTool(
    "zentao_list_product_bugs",
    {
      title: "禅道产品 Bug 列表",
      description: "列出某个产品下的 Bug。",
      inputSchema: {
        productId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listProductBugs(args)),
  );
  server.registerTool(
    "zentao_get_meeting",
    {
      title: "禅道会议详情",
      description: "通过 v2 GET /meetings/{id} 读取会议。v1 没有会议详情入口。未在真实禅道验证。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) =>
      runTool(() => domain.callEndpoint("get.meetings.id", { pathParams: { meetingID: args.id } })),
  );

  server.registerTool(
    "zentao_list_project_bugs",
    {
      title: "禅道项目 Bug 列表",
      description: "列出某个项目下的 Bug。优先走 v2 /projects/{id}/bugs，失败时改走 v1。",
      inputSchema: {
        projectId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listProjectBugs(args)),
  );
  server.registerTool(
    "zentao_list_execution_bugs",
    {
      title: "禅道执行 Bug 列表",
      description: "列出某个执行下的 Bug。优先走 v2 /executions/{id}/bugs，失败时改走 v1。",
      inputSchema: {
        executionId: requiredId,
        browseType: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listExecutionBugs(args)),
  );
  server.registerTool(
    "zentao_list_project_releases",
    {
      title: "禅道项目发布列表",
      description: "通过 v1 /projects/{id}/releases 列出项目下的发布。",
      inputSchema: {
        projectId: requiredId,
        executionId: optionalId,
        status: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listProjectReleases(args)),
  );
  registerNamedWrite(server, domain, options, {
    name: "zentao_create_project_release",
    title: "按项目创建发布",
    schema: {
      projectId: requiredId,
      name: z.string(),
      date: z.string(),
      build: z.string().optional(),
      productId: optionalId,
      desc: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({
      action: "v1.projects.releases.create",
      projectId: args.projectId,
      name: args.name,
    }),
    execute: (args) => domain.createProjectRelease(args),
  });

  server.registerTool(
    "zentao_list_meetings",
    {
      title: "禅道会议列表",
      description:
        "列出项目会议。优先走 v2 /projects/{id}/meetings，失败时改走 v1。v1 POST /meetings 实际调用 risk.create，会议写入请用 v2 专用工具。",
      inputSchema: {
        projectId: requiredId,
        status: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listMeetings(args)),
  );

  server.registerTool(
    "zentao_get_todo",
    {
      title: "禅道待办详情",
      description: "通过 v1 /todos/{id} 读取待办。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getTodo(args.id)),
  );
  registerNamedWrite(server, domain, options, {
    name: "zentao_create_todo",
    title: "创建待办",
    schema: {
      name: z.string(),
      desc: z.string().optional(),
      date: z.string().optional(),
      begin: z.string().optional(),
      end: z.string().optional(),
      type: z.string().optional(),
      pri: z.number().int().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.todos.create", name: args.name }),
    execute: (args) =>
      domain.callV1("POST", "/todos", {
        name: args.name,
        desc: args.desc,
        date: args.date,
        begin: args.begin,
        end: args.end,
        type: args.type,
        pri: args.pri,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_todo",
    title: "修改待办",
    schema: {
      id: requiredId,
      name: z.string().optional(),
      desc: z.string().optional(),
      date: z.string().optional(),
      begin: z.string().optional(),
      end: z.string().optional(),
      type: z.string().optional(),
      status: z.string().optional(),
      pri: z.number().int().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.todos.update", id: args.id }),
    execute: (args) =>
      domain.callV1("PUT", `/todos/${args.id}`, {
        name: args.name,
        desc: args.desc,
        date: args.date,
        begin: args.begin,
        end: args.end,
        type: args.type,
        status: args.status,
        pri: args.pri,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_finish_todo",
    title: "完成待办",
    schema: { id: requiredId, confirm: confirmSchema },
    preview: (args) => ({ action: "v1.todos.finish", id: args.id }),
    execute: (args) => domain.callV1("GET", `/todos/${args.id}/finish`),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_activate_todo",
    title: "激活待办",
    schema: { id: requiredId, confirm: confirmSchema },
    preview: (args) => ({ action: "v1.todos.activate", id: args.id }),
    execute: (args) => domain.callV1("GET", `/todos/${args.id}/activate`),
  });

  registerNamedWrite(server, domain, options, {
    name: "zentao_create_user",
    title: "创建用户",
    schema: {
      account: z.string(),
      realname: z.string(),
      password: z.string(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "users.create", account: args.account }),
    execute: (args) =>
      domain.callEndpoint("users.create", {
        body: { account: args.account, realname: args.realname, password: args.password },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_update_user",
    title: "修改用户",
    schema: {
      id: requiredId,
      realname: z.string().optional(),
      dept: optionalId,
      email: z.string().optional(),
      mobile: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "users.update", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("users.update", {
        pathParams: { userID: args.id },
        body: {
          realname: args.realname,
          dept: args.dept,
          email: args.email,
          mobile: args.mobile,
        },
      }),
  });

  server.registerTool(
    "zentao_list_repos",
    {
      title: "禅道代码库列表",
      description: "通过 v1 /repos 列出代码库。",
      inputSchema: { limit: limitSchema, page: pageSchema },
      annotations: read,
    },
    async (args) => runTool(() => domain.listRepos(args)),
  );
  server.registerTool(
    "zentao_list_repo_rules",
    {
      title: "禅道代码库规则",
      description: "通过 v1 /repos/rules 列出代码库规则。",
      annotations: read,
    },
    async () => runTool(() => domain.listRepoRules()),
  );
  server.registerTool(
    "zentao_list_jobs",
    {
      title: "禅道构建任务列表",
      description: "通过 v1 /jobs 列出构建任务。",
      inputSchema: { pipeline: z.string().optional(), limit: limitSchema, page: pageSchema },
      annotations: read,
    },
    async (args) => runTool(() => domain.listJobs(args)),
  );
  server.registerTool(
    "zentao_list_stakeholders",
    {
      title: "禅道项目集干系人",
      description:
        "通过 v1 /programs/{id}/stakeholders 列出干系人。官方 POST 该路径实际调用 project.create，因此不提供创建工具。",
      inputSchema: { programId: requiredId, limit: limitSchema, page: pageSchema },
      annotations: read,
    },
    async (args) => runTool(() => domain.listStakeholders(args)),
  );

  registerNamedWrite(server, domain, options, {
    name: "zentao_activate_feedback",
    title: "激活反馈",
    schema: {
      id: requiredId,
      assignedTo: z.string().optional(),
      comment: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "feedbacks.activate", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("feedbacks.activate", {
        pathParams: { feedbackID: args.id },
        body: { assignedTo: args.assignedTo, comment: args.comment },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_activate_ticket",
    title: "激活工单",
    schema: {
      id: requiredId,
      assignedTo: z.string().optional(),
      comment: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "tickets.activate", id: args.id }),
    execute: (args) =>
      domain.callEndpoint("tickets.activate", {
        pathParams: { ticketID: args.id },
        body: { assignedTo: args.assignedTo, comment: args.comment },
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_assign_bug",
    title: "指派 Bug",
    schema: {
      id: requiredId,
      assignedTo: z.string(),
      comment: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.bugs.assign", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/bugs/${args.id}/assign`, {
        assignedTo: args.assignedTo,
        comment: args.comment,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_assign_story",
    title: "指派需求",
    schema: {
      id: requiredId,
      assignedTo: z.string(),
      comment: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.stories.assign", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/stories/${args.id}/assign`, {
        assignedTo: args.assignedTo,
        comment: args.comment,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_assign_task",
    title: "指派任务",
    schema: {
      id: requiredId,
      assignedTo: z.string(),
      comment: z.string().optional(),
      left: z.number().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.tasks.assign", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/tasks/${args.id}/assignto`, {
        assignedTo: args.assignedTo,
        comment: args.comment,
        left: args.left,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_review_story",
    title: "评审需求",
    schema: {
      id: requiredId,
      result: z.string(),
      comment: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.stories.review", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/stories/${args.id}/review`, {
        result: args.result,
        comment: args.comment,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_submit_story_review",
    title: "提交需求评审",
    schema: {
      id: requiredId,
      reviewer: z.string().optional(),
      storyType: z.string().optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.stories.submitreview", id: args.id }),
    execute: (args) =>
      domain.callV1(
        "POST",
        `/stories/${args.id}/submitreview`,
        { reviewer: args.reviewer },
        { storyType: args.storyType },
      ),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_recall_story",
    title: "撤销需求变更",
    schema: { id: requiredId, type: z.string().optional(), confirm: confirmSchema },
    preview: (args) => ({ action: "v1.stories.recall", id: args.id }),
    execute: (args) =>
      domain.callV1("DELETE", `/stories/${args.id}/recall`, undefined, { type: args.type }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_create_mr",
    title: "创建合并请求",
    schema: {
      repoId: requiredId,
      sourceBranch: z.string(),
      targetBranch: z.string(),
      jobId: optionalId,
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.mr.create", repoId: args.repoId }),
    execute: (args) =>
      domain.callV1("POST", "/mr", {
        repoID: args.repoId,
        jobID: args.jobId,
        sourceBranch: args.sourceBranch,
        targetBranch: args.targetBranch,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_batch_create_tasks",
    title: "批量创建任务",
    schema: {
      executionId: requiredId,
      tasks: z.array(z.object({ name: z.string(), type: z.string() }).passthrough()),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.tasks.batchCreate", executionId: args.executionId }),
    execute: (args) =>
      domain.callV1("POST", `/executions/${args.executionId}/tasks/batchCreate`, {
        tasks: args.tasks,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_link_execution_stories",
    title: "执行关联需求",
    schema: {
      executionId: requiredId,
      stories: z.array(z.number().int().positive()),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.executions.linkstories", executionId: args.executionId }),
    execute: (args) =>
      domain.callV1("POST", `/executions/${args.executionId}/linkstories`, {
        stories: args.stories,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_unlink_execution_stories",
    title: "执行取消关联需求",
    schema: {
      executionId: requiredId,
      stories: z.array(z.number().int().positive()),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.executions.unlinkstories", executionId: args.executionId }),
    execute: (args) =>
      domain.callV1("POST", `/executions/${args.executionId}/unlinkstories`, {
        stories: args.stories,
      }),
  });

  server.registerTool(
    "zentao_list_testcase_results",
    {
      title: "禅道用例执行结果",
      description: "通过 v1 /testcases/{id}/results 读取用例执行结果。",
      inputSchema: { caseId: requiredId, version: optionalId, runId: optionalId },
      annotations: read,
    },
    async (args) => runTool(() => domain.listTestcaseResults(args)),
  );
  server.registerTool(
    "zentao_list_product_issues",
    {
      title: "禅道产品事项汇总",
      description: "通过 v1 /products/{id}/issues 列出产品下任务、需求和 Bug。这不是项目问题单。",
      inputSchema: {
        productId: requiredId,
        status: z.string().optional(),
        search: z.string().optional(),
        limit: limitSchema,
        page: pageSchema,
      },
      annotations: read,
    },
    async (args) => runTool(() => domain.listProductIssues(args)),
  );
  server.registerTool(
    "zentao_get_bug_options",
    {
      title: "禅道 Bug 选项",
      description: "通过 v1 /options/bug 读取 Bug 类型、优先级、严重程度等选项。",
      inputSchema: { productId: optionalId, executionId: optionalId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getBugOptions(args)),
  );
  server.registerTool(
    "zentao_list_configurations",
    {
      title: "禅道系统配置列表",
      description: "通过 v1 /configurations 列出系统配置。",
      annotations: read,
    },
    async () => runTool(() => domain.listConfigurations()),
  );
  server.registerTool(
    "zentao_get_configuration",
    {
      title: "禅道系统配置详情",
      description: "通过 v1 /configurations/{name} 读取单项配置。",
      inputSchema: { name: z.string().min(1) },
      annotations: read,
    },
    async (args) => runTool(() => domain.getConfiguration(args.name)),
  );
  server.registerTool(
    "zentao_get_required_fields",
    {
      title: "禅道必填字段",
      description: "通过 v1 /requiredFields 读取各模块必填字段。",
      annotations: read,
    },
    async () => runTool(() => domain.getRequiredFields()),
  );
  server.registerTool(
    "zentao_list_langs",
    {
      title: "禅道语言包",
      description: "通过 v1 /langs 读取模块语言包。",
      inputSchema: { modules: z.string().min(1), lang: z.string().optional() },
      annotations: read,
    },
    async (args) => runTool(() => domain.listLangs(args)),
  );
  server.registerTool(
    "zentao_list_story_grades",
    {
      title: "禅道需求层级",
      description: "通过 v1 /storygrades 列出需求层级。",
      inputSchema: { type: z.string().optional(), status: z.string().optional() },
      annotations: read,
    },
    async (args) => runTool(() => domain.listStoryGrades(args)),
  );
  server.registerTool(
    "zentao_ping",
    {
      title: "禅道 Token 探测",
      description: "通过 v1 /ping 检查当前 Token 会话。",
      annotations: read,
    },
    async () => runTool(() => domain.ping()),
  );
  server.registerTool(
    "zentao_list_tabs",
    {
      title: "禅道模块页签",
      description: "通过 v1 /tabs/{module} 读取页签。官方目前处理 work 和 product。",
      inputSchema: { module: z.string().min(1) },
      annotations: read,
    },
    async (args) => runTool(() => domain.listTabs(args.module)),
  );
  server.registerTool(
    "zentao_story_reviewer_required",
    {
      title: "禅道需求是否强制评审",
      description: "通过 v1 /storyreviewerrequired/{type} 查询。",
      inputSchema: { type: z.enum(["story", "requirement", "epic"]) },
      annotations: read,
    },
    async (args) => runTool(() => domain.storyReviewerRequired(args.type)),
  );
  server.registerTool(
    "zentao_get_story_effort",
    {
      title: "禅道需求工时",
      description: "通过 v1 GET /stories/{id}/estimate 读取需求工时。开源版会失败。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getObjectEffort("stories", args.id)),
  );
  server.registerTool(
    "zentao_get_bug_effort",
    {
      title: "禅道 Bug 工时",
      description: "通过 v1 GET /bugs/{id}/estimate 读取 Bug 工时。开源版会失败。",
      inputSchema: { id: requiredId },
      annotations: read,
    },
    async (args) => runTool(() => domain.getObjectEffort("bugs", args.id)),
  );
  registerNamedWrite(server, domain, options, {
    name: "zentao_add_story_effort",
    title: "登记需求工时",
    schema: {
      id: requiredId,
      dates: z.array(z.string()).optional(),
      consumed: z.array(z.number()).optional(),
      work: z.array(z.string()).optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.stories.estimate.create", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/stories/${args.id}/estimate`, {
        dates: args.dates,
        consumed: args.consumed,
        work: args.work,
        objectType: "story",
        objectID: args.id,
      }),
  });
  registerNamedWrite(server, domain, options, {
    name: "zentao_add_bug_effort",
    title: "登记 Bug 工时",
    schema: {
      id: requiredId,
      dates: z.array(z.string()).optional(),
      consumed: z.array(z.number()).optional(),
      work: z.array(z.string()).optional(),
      confirm: confirmSchema,
    },
    preview: (args) => ({ action: "v1.bugs.estimate.create", id: args.id }),
    execute: (args) =>
      domain.callV1("POST", `/bugs/${args.id}/estimate`, {
        dates: args.dates,
        consumed: args.consumed,
        work: args.work,
        objectType: "bug",
        objectID: args.id,
      }),
  });
}

function registerNamedWrite<T extends z.ZodRawShape>(
  server: McpServer,
  _domain: ZentaoDomain,
  options: { enableWrite: boolean },
  spec: {
    name: string;
    title: string;
    schema: T;
    preview: (args: z.infer<z.ZodObject<T>>) => Record<string, unknown>;
    execute: (args: z.infer<z.ZodObject<T>>) => Promise<unknown>;
  },
): void {
  server.registerTool(
    spec.name,
    {
      title: spec.title,
      description: `${spec.title}。需要写模式和 confirm=true。`,
      inputSchema: spec.schema,
      annotations: write,
    },
    (async (args: z.infer<z.ZodObject<T>>) =>
      runWrite(
        options.enableWrite,
        (args as { confirm?: boolean }).confirm,
        spec.preview(args),
        () => spec.execute(args),
      )) as never,
  );
}
