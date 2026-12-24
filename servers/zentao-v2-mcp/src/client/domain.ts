import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  type ApiEnvelope,
  asArray,
  asNumber,
  asString,
  type BinaryResponse,
  type CallAllOptions,
  type CallOptions,
  clamp,
  type EndpointId,
  idOf,
  isRecord,
  mapLimit,
  type PagedResult,
  type Raw,
  sameAccount,
  type ZentaoClient,
  ZentaoError,
} from "zentao-client";
import {
  commentsOf,
  detailBug,
  detailStory,
  detailTask,
  summarizeBug,
  summarizeBuild,
  summarizeDepartment,
  summarizeDoc,
  summarizeEpic,
  summarizeExecution,
  summarizeFeedback,
  summarizeIssue,
  summarizeMeeting,
  summarizePlan,
  summarizeProduct,
  summarizeProgram,
  summarizeProject,
  summarizeRelease,
  summarizeRequirement,
  summarizeRisk,
  summarizeStory,
  summarizeSystem,
  summarizeTask,
  summarizeTestcase,
  summarizeTestsuite,
  summarizeTesttask,
  summarizeTicket,
  summarizeTodo,
  summarizeUser,
} from "../normalize.ts";

export type BrowseType = "all" | "noclosed" | "closed";
export type ExecutionStatus = "all" | "undone" | "wait" | "doing";
export type BugScope = "assigned" | "opened" | "all";
export type CommentObjectType = "task" | "bug" | "story" | "testcase" | "todo";

const CACHE_TTL_MS = 30_000;
const SCAN_PAGE_SIZE = 1000;
const SCAN_MAX_PAGES = 50;
const SCAN_MAX_ITEMS = 20_000;
const FILE_READ_LIMIT = 2 * 1024 * 1024;

export class ZentaoDomain {
  private readonly api: ZentaoClient;
  private executionsCache:
    | { at: number; status: ExecutionStatus; items: Raw[]; truncated: boolean }
    | undefined;
  private productsCache: { at: number; items: Raw[]; truncated: boolean } | undefined;

  constructor(api: ZentaoClient) {
    this.api = api;
  }

  get webUrl(): string | undefined {
    return this.api.config.webUrl;
  }

  async callEndpoint<T = unknown>(id: EndpointId, options: CallOptions = {}): Promise<T> {
    return this.api.call<T>(id, options);
  }

  async callAllEndpoint<T extends Raw>(
    id: EndpointId,
    options: CallAllOptions = {},
  ): Promise<PagedResult<T>> {
    return this.api.callAll<T>(id, options);
  }

  async callV1(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    query?: Record<string, string | number | undefined>,
  ) {
    return this.api.callV1(method, path, { body, query });
  }

  async whoami() {
    await this.api.get<ApiEnvelope>("/executions", {
      recPerPage: 1,
      pageID: 1,
      status: "all",
    });

    const profile = await this.loadProfile();
    const account = profile?.account ?? this.api.config.account ?? null;
    return {
      account,
      profile,
      baseUrl: this.api.config.baseUrl,
      authenticated: true,
      note: account ? undefined : "未设置 ZENTAO_ACCOUNT，且未能读取当前用户资料。",
    };
  }

  async listProducts(
    options: { programId?: number; browseType?: BrowseType; limit?: number; page?: number } = {},
  ) {
    if (options.programId !== undefined) {
      return this.listPaged(
        `/programs/${options.programId}/products`,
        "products",
        summarizeProduct,
        {
          browseType: options.browseType ?? "all",
          limit: options.limit,
          page: options.page,
        },
      );
    }
    return this.listPaged("/products", "products", summarizeProduct, {
      browseType: options.browseType ?? "all",
      limit: options.limit,
      page: options.page,
    });
  }

  async getProduct(id: number) {
    const body = await this.api.call<ApiEnvelope>("products.get", {
      pathParams: { productID: id },
    });
    const product = unwrap(body, "product");
    if (!product) throw missing("产品", id);
    return {
      ...summarizeProduct(product),
      desc: asString(product.desc),
      rawStatus: product.status,
    };
  }

  async listProjects(
    options: {
      programId?: number;
      productId?: number;
      browseType?: BrowseType;
      limit?: number;
      page?: number;
    } = {},
  ) {
    if (options.productId !== undefined) {
      return this.listV1Paged(
        `/products/${options.productId}/projects`,
        "projects",
        (item) => summarizeProject(item, this.webUrl),
        { status: options.browseType ?? "all", limit: options.limit, page: options.page },
      );
    }
    if (options.programId !== undefined) {
      return this.listPaged(
        `/programs/${options.programId}/projects`,
        "projects",
        (item) => summarizeProject(item, this.webUrl),
        {
          browseType: options.browseType ?? "all",
          limit: options.limit,
          page: options.page,
        },
      );
    }
    return this.listPaged("/projects", "projects", (item) => summarizeProject(item, this.webUrl), {
      browseType: options.browseType ?? "all",
      limit: options.limit,
      page: options.page,
    });
  }

  async getProject(id: number) {
    try {
      const body = await this.api.call<ApiEnvelope>("get.projects.id", {
        pathParams: { projectID: id },
      });
      const project = unwrap(body, "project") ?? (isRecord(body) ? body : undefined);
      if (project && (project.id !== undefined || project.name !== undefined)) {
        return {
          ...summarizeProject(project, this.webUrl),
          desc: asString(project.desc),
          source: "v2",
        };
      }
    } catch {
      // 当前官方 OpenAPI 有项目详情；实例不支持时继续走 v1 和列表回填。
    }
    const fromV1 = await this.tryV1Entity(`/projects/${id}`);
    if (fromV1) {
      return {
        ...summarizeProject(fromV1, this.webUrl),
        desc: asString(fromV1.desc),
        source: "v1",
      };
    }
    const listed = await this.findInList("projects.list", "projects", id);
    if (!listed) {
      return {
        id,
        found: false,
        note: "v2 / v1 项目详情都不可用，项目列表中也没有该 ID。",
      };
    }
    return {
      ...summarizeProject(listed, this.webUrl),
      source: "v2-list",
      note: "v2 项目详情不可用，结果来自项目列表字段。",
    };
  }

  async listExecutions(
    options: { projectId?: number; status?: ExecutionStatus; limit?: number; page?: number } = {},
  ) {
    if (options.projectId !== undefined) {
      return this.listPaged(
        `/projects/${options.projectId}/executions`,
        "executions",
        (item) => summarizeExecution(item, this.webUrl),
        {
          browseType: options.status ?? "undone",
          limit: options.limit,
          page: options.page,
        },
      );
    }
    return this.listPaged(
      "/executions",
      "executions",
      (item) => summarizeExecution(item, this.webUrl),
      {
        status: options.status ?? "undone",
        limit: options.limit,
        page: options.page,
      },
    );
  }

  async getExecution(id: number) {
    const body = await this.api.call<ApiEnvelope>("executions.get", {
      pathParams: { executionID: id },
    });
    const execution = unwrap(body, "execution") ?? unwrap(body, "project");
    if (!execution) throw missing("执行", id);
    return {
      ...summarizeExecution(execution, this.webUrl),
      desc: asString(execution.desc),
    };
  }

  async listStories(
    options: {
      productId?: number;
      projectId?: number;
      executionId?: number;
      browseType?: string;
      limit?: number;
      page?: number;
    } = {},
  ) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const page = Math.max(options.page ?? 1, 1);
    if (options.executionId !== undefined) {
      return this.listPaged(
        `/executions/${options.executionId}/stories`,
        "stories",
        (item) => summarizeStory(item, this.webUrl),
        { limit, page },
      );
    }
    if (options.projectId !== undefined) {
      return this.listPaged(
        `/projects/${options.projectId}/stories`,
        "stories",
        (item) => summarizeStory(item, this.webUrl),
        { limit, page },
      );
    }
    if (options.productId === undefined) {
      throw new ZentaoError("请提供 productId、projectId 或 executionId。", { kind: "config" });
    }
    return this.listPaged(
      `/products/${options.productId}/stories`,
      "stories",
      (item) => summarizeStory(item, this.webUrl),
      { browseType: options.browseType ?? "allstory", limit, page },
    );
  }

  async getStory(id: number) {
    const body = await this.api.call<ApiEnvelope>("stories.get", { pathParams: { storyID: id } });
    const story = unwrap(body, "story");
    if (!story) throw missing("需求", id);
    return detailStory(story, body.actions, this.webUrl);
  }

  async listPlans(options: { productId: number; limit?: number; page?: number }) {
    return this.listPaged(
      `/products/${options.productId}/productplans`,
      "productplans",
      (item) => summarizePlan(item, this.webUrl),
      { limit: options.limit, page: options.page },
    );
  }

  async getPlan(id: number) {
    const body = await this.api.call<ApiEnvelope>("productplans.get", {
      pathParams: { planID: id },
    });
    const plan = unwrap(body, "productplan") ?? unwrap(body, "plan");
    if (!plan) throw missing("计划", id);
    return { ...summarizePlan(plan, this.webUrl), desc: asString(plan.desc) };
  }

  async listReleases(options: { productId: number; limit?: number; page?: number }) {
    return this.listPaged(
      `/products/${options.productId}/releases`,
      "releases",
      (item) => summarizeRelease(item, this.webUrl),
      { limit: options.limit, page: options.page },
    );
  }

  async listProductBugs(options: {
    productId: number;
    browseType?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listPaged(
      `/products/${options.productId}/bugs`,
      "bugs",
      (item) => summarizeBug(item, this.webUrl),
      {
        browseType: options.browseType ?? "all",
        limit: options.limit,
        page: options.page,
      },
    );
  }

  async listProjectBugs(options: {
    projectId: number;
    browseType?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listBugsByScope("projects", options.projectId, options);
  }

  async listTasks(options: {
    executionId: number;
    status?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listPaged(
      `/executions/${options.executionId}/tasks`,
      "tasks",
      (item) => summarizeTask(item, this.webUrl),
      {
        status: options.status ?? "all",
        limit: options.limit,
        page: options.page,
      },
    );
  }

  async listExecutionBugs(options: {
    executionId: number;
    browseType?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listBugsByScope("executions", options.executionId, options);
  }

  async listProjectReleases(options: {
    projectId: number;
    executionId?: number;
    status?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listV1Paged(
      `/projects/${options.projectId}/releases`,
      "releases",
      (item) => summarizeRelease(item, this.webUrl),
      {
        execution: options.executionId,
        status: options.status ?? "all",
        limit: options.limit,
        page: options.page,
      },
    );
  }

  async createProjectRelease(options: {
    projectId: number;
    name: string;
    date: string;
    build?: string;
    productId?: number;
    desc?: string;
  }) {
    return this.callV1("POST", `/projects/${options.projectId}/releases`, {
      name: options.name,
      date: options.date,
      build: options.build,
      product: options.productId,
      desc: options.desc,
    });
  }

  async getRelease(id: number, productId?: number) {
    const fromV1 = await this.tryV1Entity(`/releases/${id}`);
    if (fromV1) {
      return { ...summarizeRelease(fromV1, this.webUrl), source: "v1" };
    }
    if (productId !== undefined) {
      const listed = await this.findInProductCollection(productId, "releases", id);
      if (listed) {
        return {
          ...summarizeRelease(listed, this.webUrl),
          source: "v2-list",
          note: "官方 v2 没有发布详情接口，结果来自产品发布列表。",
        };
      }
    }
    return {
      id,
      found: false,
      note: "官方 v2 没有 GET /releases/{id}。请提供 productId 以便从发布列表查找，或确认实例支持 v1 /releases/{id}。",
    };
  }

  async listBuilds(options: { projectId?: number; executionId?: number; limit?: number }) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    if (options.executionId !== undefined) {
      const result = await this.api.callAll<Raw>("executions.builds", {
        pathParams: { executionID: options.executionId },
        pageSize: SCAN_PAGE_SIZE,
        maxPages: SCAN_MAX_PAGES,
        maxItems: SCAN_MAX_ITEMS,
      });
      return pageSlice(
        result.items.map((item) => summarizeBuild(item, this.webUrl)),
        limit,
        result.truncated,
      );
    }
    if (options.projectId === undefined) {
      throw new ZentaoError("请提供 projectId 或 executionId。", { kind: "config" });
    }
    const result = await this.api.callAll<Raw>("projects.builds", {
      pathParams: { projectID: options.projectId },
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    return pageSlice(
      result.items.map((item) => summarizeBuild(item, this.webUrl)),
      limit,
      result.truncated,
    );
  }

  async getBuild(id: number, scope?: { projectId?: number; executionId?: number }) {
    const fromV1 = await this.tryV1Entity(`/builds/${id}`);
    if (fromV1) return { ...summarizeBuild(fromV1, this.webUrl), source: "v1" };
    if (scope?.executionId !== undefined || scope?.projectId !== undefined) {
      const listed = await this.listBuilds({ ...scope, limit: 200 });
      const found = listed.items.find((item) => Number(item.id) === id);
      if (found) {
        return {
          ...found,
          source: "v2-list",
          note: "官方 v2 没有版本详情接口，结果来自版本列表。",
        };
      }
    }
    return {
      id,
      found: false,
      note: "官方 v2 没有 GET /builds/{id}。请提供 projectId 或 executionId，或确认实例支持 v1 /builds/{id}。",
    };
  }

  async listTestcases(
    options: {
      productId?: number;
      projectId?: number;
      executionId?: number;
      browseType?: string;
      limit?: number;
      page?: number;
    } = {},
  ) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const page = Math.max(options.page ?? 1, 1);
    if (options.executionId !== undefined) {
      return this.listPaged(
        `/executions/${options.executionId}/testcases`,
        "testcases",
        (item) => summarizeTestcase(item, this.webUrl),
        { browseType: options.browseType, limit, page },
      );
    }
    if (options.projectId !== undefined) {
      return this.listPaged(
        `/projects/${options.projectId}/testcases`,
        "testcases",
        (item) => summarizeTestcase(item, this.webUrl),
        { browseType: options.browseType, limit, page },
      );
    }
    if (options.productId === undefined) {
      throw new ZentaoError("请提供 productId、projectId 或 executionId。", { kind: "config" });
    }
    return this.listPaged(
      `/products/${options.productId}/testcases`,
      "testcases",
      (item) => summarizeTestcase(item, this.webUrl),
      { browseType: options.browseType ?? "all", limit, page },
    );
  }

  async getTestcase(id: number) {
    const body = await this.api.call<ApiEnvelope>("testcases.get", { pathParams: { caseID: id } });
    const testcase = unwrap(body, "testcase") ?? unwrap(body, "case");
    if (!testcase) throw missing("用例", id);
    return {
      ...summarizeTestcase(testcase, this.webUrl),
      precondition: asString(testcase.precondition),
      steps: testcase.steps,
      files: testcase.files,
    };
  }

  async listTesttasks(options: {
    productId?: number;
    projectId?: number;
    executionId?: number;
    limit?: number;
  }) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const endpoint =
      options.executionId !== undefined
        ? ({
            id: "executions.testtasks",
            pathParams: { executionID: options.executionId },
          } as const)
        : options.projectId !== undefined
          ? ({ id: "projects.testtasks", pathParams: { projectID: options.projectId } } as const)
          : options.productId !== undefined
            ? ({ id: "products.testtasks", pathParams: { productID: options.productId } } as const)
            : undefined;
    if (!endpoint) {
      throw new ZentaoError("请提供 productId、projectId 或 executionId。", { kind: "config" });
    }
    const pathParams: Record<string, number> = {};
    if ("executionID" in endpoint.pathParams && endpoint.pathParams.executionID !== undefined) {
      pathParams.executionID = endpoint.pathParams.executionID;
    }
    if ("projectID" in endpoint.pathParams && endpoint.pathParams.projectID !== undefined) {
      pathParams.projectID = endpoint.pathParams.projectID;
    }
    if ("productID" in endpoint.pathParams && endpoint.pathParams.productID !== undefined) {
      pathParams.productID = endpoint.pathParams.productID;
    }
    const result = await this.api.callAll<Raw>(endpoint.id, {
      pathParams,
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    return pageSlice(
      result.items.map((item) => summarizeTesttask(item, this.webUrl)),
      limit,
      result.truncated,
    );
  }

  async getTesttask(
    id: number,
    scope?: { productId?: number; projectId?: number; executionId?: number },
  ) {
    const fromV1 = await this.tryV1Entity(`/testtasks/${id}`);
    if (fromV1) return { ...summarizeTesttask(fromV1, this.webUrl), source: "v1" };
    if (scope && (scope.productId || scope.projectId || scope.executionId)) {
      const listed = await this.listTesttasks({ ...scope, limit: 200 });
      const found = listed.items.find((item) => Number(item.id) === id);
      if (found) {
        return {
          ...found,
          source: "v2-list",
          note: "官方 v2 没有测试单详情接口，结果来自测试单列表。",
        };
      }
    }
    return {
      id,
      found: false,
      note: "官方 v2 没有 GET /testtasks/{id}。请提供范围 ID，或确认实例支持 v1 /testtasks/{id}。",
    };
  }

  async listUsers(options: { browseType?: string; limit?: number; page?: number } = {}) {
    try {
      return await this.listPaged("/users", "users", summarizeUser, {
        browseType: options.browseType ?? "inside",
        limit: options.limit,
        page: options.page,
      });
    } catch (error) {
      if (error instanceof ZentaoError && error.status === 403) {
        throw new ZentaoError("用户列表返回 403：当前账号没有用户浏览权限。", {
          kind: "auth",
          status: 403,
          detail: error.detail,
        });
      }
      throw error;
    }
  }

  async getUser(id: number | string) {
    const body = await this.api.call<ApiEnvelope>("users.get", { pathParams: { userID: id } });
    const user = unwrap(body, "user") ?? unwrap(body, "profile");
    if (!user) throw missing("用户", id);
    return summarizeUser(user);
  }

  async listMyTasks(
    options: {
      executionId?: number;
      executionStatus?: ExecutionStatus;
      includeClosed?: boolean;
      limit?: number;
      maxPages?: number;
      maxItems?: number;
    } = {},
  ) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const includeClosed = options.includeClosed ?? false;
    let executions: Raw[];
    let executionsTruncated = false;

    if (options.executionId !== undefined) {
      executions = [{ id: options.executionId }];
    } else {
      const entry = await this.executions(options.executionStatus ?? "undone");
      executions = entry.items;
      executionsTruncated = entry.truncated;
    }

    const pages = await mapLimit(executions, this.api.config.concurrency, async (execution) => {
      const id = idOf(execution.id);
      if (id === undefined) return { items: [] as Raw[], truncated: false };
      return this.api.getAll<Raw>(`/executions/${encodeURIComponent(String(id))}/tasks`, "tasks", {
        query: { status: "assignedtome" },
        pageSize: SCAN_PAGE_SIZE,
        maxPages: options.maxPages ?? SCAN_MAX_PAGES,
        maxItems: options.maxItems ?? SCAN_MAX_ITEMS,
      });
    });

    let tasks = pages.flatMap((page) => page.items);
    if (!includeClosed) tasks = tasks.filter((task) => !isClosedTask(task));
    tasks.sort(compareTaskDeadline);

    const total = tasks.length;
    return {
      items: tasks.slice(0, limit).map((task) => summarizeTask(task, this.webUrl)),
      total,
      truncated: total > limit || executionsTruncated || pages.some((page) => page.truncated),
      scannedExecutions: executions.length,
      scanLimit: {
        maxPages: options.maxPages ?? SCAN_MAX_PAGES,
        maxItemsPerExecution: options.maxItems ?? SCAN_MAX_ITEMS,
      },
      account: this.api.config.account ?? null,
    };
  }

  async listMyBugs(
    options: {
      productId?: number;
      scope?: BugScope;
      account?: string;
      includeClosed?: boolean;
      limit?: number;
      maxPages?: number;
      maxItems?: number;
    } = {},
  ) {
    const scope = options.scope ?? "assigned";
    const account =
      options.account ?? this.api.config.account ?? (await this.loadProfile())?.account;
    if (scope !== "all" && !account) {
      throw new ZentaoError("无法确定“我的 Bug”：请设置 ZENTAO_ACCOUNT，或在参数中传 account。", {
        kind: "config",
      });
    }

    const limit = clamp(options.limit ?? 20, 1, 200);
    const includeClosed = options.includeClosed ?? false;
    const products: Raw[] =
      options.productId !== undefined
        ? [{ id: options.productId }]
        : (await this.products("all")).items;

    const pages = await mapLimit(products, this.api.config.concurrency, async (product) => {
      const id = idOf(product.id);
      if (id === undefined) return { items: [] as Raw[], truncated: false };
      return this.api.getAll<Raw>(`/products/${encodeURIComponent(String(id))}/bugs`, "bugs", {
        query: { browseType: "all" },
        pageSize: SCAN_PAGE_SIZE,
        maxPages: options.maxPages ?? SCAN_MAX_PAGES,
        maxItems: options.maxItems ?? SCAN_MAX_ITEMS,
      });
    });

    let bugs = pages.flatMap((page) => page.items);
    if (!includeClosed) bugs = bugs.filter((bug) => asString(bug.status) !== "closed");
    if (scope === "assigned" && account) {
      bugs = bugs.filter((bug) => sameAccount(accountOf(bug.assignedTo), account));
    }
    if (scope === "opened" && account) {
      bugs = bugs.filter((bug) => sameAccount(accountOf(bug.openedBy), account));
    }
    bugs.sort(compareBugPriority);

    const total = bugs.length;
    return {
      items: bugs.slice(0, limit).map((bug) => summarizeBug(bug, this.webUrl)),
      total,
      truncated: total > limit || pages.some((page) => page.truncated),
      scannedProducts: products.length,
      scanLimit: {
        maxPages: options.maxPages ?? SCAN_MAX_PAGES,
        maxItemsPerProduct: options.maxItems ?? SCAN_MAX_ITEMS,
      },
      account: account ?? null,
    };
  }

  async listMyStories(options: { productId?: number; limit?: number } = {}) {
    const account = await this.requireAccount();
    const fromV1 = await this.tryV1List("/user", "stories", {
      fields: "story",
      type: "assignedTo",
    });
    if (fromV1) {
      return pageSlice(
        fromV1.map((item) => summarizeStory(item, this.webUrl)),
        clamp(options.limit ?? 20, 1, 200),
        false,
      );
    }
    return this.scanProducts(
      options.productId,
      async (productId) => {
        const result = await this.api.callAll<Raw>("products.stories", {
          pathParams: { productID: productId },
          query: { browseType: "assignedtome" },
          pageSize: SCAN_PAGE_SIZE,
          maxPages: SCAN_MAX_PAGES,
          maxItems: SCAN_MAX_ITEMS,
        });
        const items = result.items.filter((item) =>
          sameAccount(accountOf(item.assignedTo), account),
        );
        return { items, truncated: result.truncated };
      },
      (item) => summarizeStory(item, this.webUrl),
      options.limit,
    );
  }

  async listMyTestcases(options: { productId?: number; limit?: number } = {}) {
    const account = await this.requireAccount();
    return this.scanProducts(
      options.productId,
      async (productId) => {
        const result = await this.api.callAll<Raw>("products.testcases", {
          pathParams: { productID: productId },
          query: { browseType: "all" },
          pageSize: SCAN_PAGE_SIZE,
          maxPages: SCAN_MAX_PAGES,
          maxItems: SCAN_MAX_ITEMS,
        });
        const items = result.items.filter((item) => sameAccount(accountOf(item.openedBy), account));
        return { items, truncated: result.truncated };
      },
      (item) => summarizeTestcase(item, this.webUrl),
      options.limit,
    );
  }

  async listMyTodos(options: { limit?: number } = {}) {
    const fromV1 = await this.tryV1List("/todos", "todos");
    if (!fromV1) {
      const nested = await this.tryV1List("/user", "todos", { fields: "todo" });
      if (!nested) {
        return {
          items: [],
          total: 0,
          truncated: false,
          note: "当前实例的 v1 /todos 与 /user?fields=todo 都不可用，无法列出待办。",
        };
      }
      return pageSlice(
        nested.map((item) => summarizeTodo(item, this.webUrl)),
        clamp(options.limit ?? 20, 1, 200),
        false,
      );
    }
    return pageSlice(
      fromV1.map((item) => summarizeTodo(item, this.webUrl)),
      clamp(options.limit ?? 20, 1, 200),
      false,
    );
  }

  async listMyProjects(options: { limit?: number } = {}) {
    const account = await this.requireAccount();
    const listed = await this.api.callAll<Raw>("projects.list", {
      query: { browseType: "all" },
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    const mine = listed.items.filter(
      (item) =>
        sameAccount(accountOf(item.PM), account) || sameAccount(accountOf(item.openedBy), account),
    );
    return {
      ...pageSlice(
        mine.map((item) => summarizeProject(item, this.webUrl)),
        clamp(options.limit ?? 20, 1, 200),
        listed.truncated,
      ),
      account,
    };
  }

  async getTask(id: number) {
    const body = await this.api.get<ApiEnvelope>(`/tasks/${encodeURIComponent(String(id))}`);
    const task = isRecord(body.task) ? body.task : undefined;
    if (!task) throw missing("任务", id);
    return detailTask(task, body.actions, this.webUrl);
  }

  async getBug(id: number) {
    const body = await this.api.get<ApiEnvelope>(`/bugs/${encodeURIComponent(String(id))}`);
    const bug = isRecord(body.bug) ? body.bug : undefined;
    if (!bug) throw missing("Bug", id);
    return detailBug(bug, body.actions, this.webUrl);
  }

  async listComments(objectType: CommentObjectType, id: number) {
    const actions = await this.loadActions(objectType, id);
    return {
      objectType,
      id,
      items: commentsOf(actions),
      total: commentsOf(actions).length,
    };
  }

  async addComment(objectType: CommentObjectType, id: number, comment: string) {
    const attempts: Array<{ name: string; run: () => Promise<unknown> }> = [
      {
        name: "v1 POST /actions",
        run: () =>
          this.api.callV1("POST", "/actions", {
            body: { objectType, objectID: id, comment, action: "commented" },
          }),
      },
      {
        name: "v1 POST /comments",
        run: () =>
          this.api.callV1("POST", "/comments", {
            body: { objectType, objectID: id, comment },
          }),
      },
      {
        name: "v2 POST /actions",
        run: () =>
          this.api.request("POST", "/actions", {
            body: { objectType, objectID: id, comment, action: "commented" },
          }),
      },
    ];
    const failures: Array<{ name: string; error: string }> = [];
    for (const attempt of attempts) {
      try {
        const data = await attempt.run();
        return {
          ok: true,
          via: attempt.name,
          verified: false,
          note: "该入口未在真实禅道上验证。成功只表示这次请求没有报错。",
          data,
        };
      } catch (error) {
        failures.push({
          name: attempt.name,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    throw new ZentaoError(
      `发评论失败：已尝试 ${failures.map((item) => item.name).join("、")}，全部失败。官方 v2 没有独立评论写入接口。`,
      { kind: "api", detail: failures },
    );
  }

  async uploadFile(options: {
    filePath: string;
    objectType: string;
    objectID: number;
    filename?: string;
  }) {
    const bytes = new Uint8Array(await readFile(options.filePath));
    return this.api.uploadFile({
      bytes,
      filename: options.filename ?? basename(options.filePath),
      objectType: options.objectType,
      objectID: options.objectID,
    });
  }

  async readFile(fileID: number) {
    const meta = await this.api.getFileMeta(fileID).catch(() => undefined);
    const file = await this.api.downloadFile(fileID);
    return encodeFile(fileID, file, meta);
  }

  async listDepartments() {
    const body = await this.api.callV1<unknown>("GET", "/departments");
    const items = Array.isArray(body) ? body : isRecord(body) ? asArray(body.departments) : [];
    return { items: items.filter(isRecord), total: items.length, source: "v1" };
  }

  async getDepartment(id: number) {
    const body = await this.api.callV1<unknown>("GET", `/departments/${id}`);
    if (!isRecord(body)) throw missing("部门", id);
    return { ...summarizeDepartment(body), source: "v1" };
  }

  async listIssues(options: { projectId?: number; type?: string; limit?: number; page?: number }) {
    return this.listV1Paged(
      options.projectId === undefined ? "/issues" : `/projects/${options.projectId}/issues`,
      "issues",
      (item) => summarizeIssue(item, this.webUrl),
      {
        type: options.type ?? (options.projectId === undefined ? "assignedTo" : "all"),
        limit: options.limit,
        page: options.page,
      },
    );
  }

  async getIssue(id: number) {
    const body = await this.api.callV1<unknown>("GET", `/issues/${id}`);
    if (!isRecord(body)) throw missing("问题", id);
    const issue = isRecord(body.issue) ? body.issue : body;
    return {
      ...summarizeIssue(issue, this.webUrl),
      desc: asString(issue.desc),
      deadline: asString(issue.deadline),
      source: "v1",
    };
  }

  async listRisks(options: { projectId?: number; type?: string; limit?: number; page?: number }) {
    return this.listV1Paged(
      options.projectId === undefined ? "/risks" : `/projects/${options.projectId}/risks`,
      "risks",
      (item) => summarizeRisk(item, this.webUrl),
      {
        type: options.type ?? (options.projectId === undefined ? "assignedTo" : "all"),
        limit: options.limit,
        page: options.page,
      },
    );
  }

  async getRisk(id: number) {
    const body = await this.api.callV1<unknown>("GET", `/risks/${id}`);
    if (!isRecord(body)) throw missing("风险", id);
    const risk = isRecord(body.risk) ? body.risk : body;
    return {
      ...summarizeRisk(risk, this.webUrl),
      source: "v1",
      prevention: asString(risk.prevention),
      remedy: asString(risk.remedy),
      resolution: asString(risk.resolution),
    };
  }

  async listTestsuites(options: { productId: number; limit?: number; page?: number }) {
    return this.listV1Paged(
      `/products/${options.productId}/testsuites`,
      "testsuites",
      (item) => summarizeTestsuite(item, this.webUrl),
      { limit: options.limit, page: options.page },
    );
  }

  async getTestsuite(id: number) {
    const body = await this.api.callV1<unknown>("GET", `/testsuites/${id}`);
    if (!isRecord(body)) throw missing("套件", id);
    return {
      ...summarizeTestsuite(body, this.webUrl),
      testcases: asArray(body.testcases).filter(isRecord),
      source: "v1",
    };
  }

  async listMeetings(options: {
    projectId: number;
    status?: string;
    limit?: number;
    page?: number;
  }) {
    try {
      return await this.listPaged(
        `/projects/${options.projectId}/meetings`,
        "meetings",
        (item) => summarizeMeeting(item, this.webUrl),
        { browseType: options.status ?? "all", limit: options.limit, page: options.page },
      );
    } catch {
      return this.listV1Paged(
        `/projects/${options.projectId}/meetings`,
        "meetings",
        (item) => summarizeMeeting(item, this.webUrl),
        { status: options.status ?? "all", limit: options.limit, page: options.page },
      );
    }
  }

  async getTodo(id: number) {
    const body = await this.api.callV1<unknown>("GET", `/todos/${id}`);
    if (!isRecord(body)) throw missing("待办", id);
    const todo = isRecord(body.todo) ? body.todo : body;
    return {
      ...summarizeTodo(todo, this.webUrl),
      desc: asString(todo.desc),
      source: "v1",
    };
  }

  async listRepos(options: { limit?: number; page?: number } = {}) {
    return this.listV1Paged("/repos", "repos", (item) => item, {
      limit: options.limit,
      page: options.page,
    });
  }

  async listRepoRules() {
    const body = await this.api.callV1<unknown>("GET", "/repos/rules");
    const items = Array.isArray(body) ? body : isRecord(body) ? asArray(body.rules) : [];
    return { items, total: items.length, source: "v1" };
  }

  async listJobs(options: { limit?: number; page?: number; pipeline?: string } = {}) {
    return this.listV1Paged("/jobs", "jobs", (item) => item, {
      pipeline: options.pipeline,
      limit: options.limit,
      page: options.page,
    });
  }

  async listStakeholders(options: { programId: number; limit?: number; page?: number }) {
    return this.listV1Paged(
      `/programs/${options.programId}/stakeholders`,
      "stakeholders",
      (item) => item,
      { limit: options.limit, page: options.page },
    );
  }

  async listTestcaseResults(options: { caseId: number; version?: number; runId?: number }) {
    const body = await this.api.callV1<ApiEnvelope>("GET", `/testcases/${options.caseId}/results`, {
      query: { version: options.version, runID: options.runId },
    });
    const items = asArray(isRecord(body) ? body.results : undefined).filter(isRecord);
    return { items, total: items.length, source: "v1" };
  }

  async listProductIssues(options: {
    productId: number;
    status?: string;
    search?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listV1Paged(`/products/${options.productId}/issues`, "issues", (item) => item, {
      status: options.status,
      search: options.search,
      limit: options.limit,
      page: options.page,
    });
  }

  async getBugOptions(options: { productId?: number; executionId?: number } = {}) {
    const body = await this.api.callV1<unknown>("GET", "/options/bug", {
      query: { product: options.productId, execution: options.executionId },
    });
    return { options: isRecord(body) ? (body.options ?? body) : body, source: "v1" };
  }

  async listConfigurations() {
    const body = await this.api.callV1<unknown>("GET", "/configurations");
    const items = Array.isArray(body) ? body : [];
    return { items, total: items.length, source: "v1" };
  }

  async getConfiguration(name: string) {
    const body = await this.api.callV1<unknown>(
      "GET",
      `/configurations/${encodeURIComponent(name)}`,
    );
    return { ...(isRecord(body) ? body : { value: body }), source: "v1" };
  }

  async getRequiredFields() {
    const body = await this.api.callV1<unknown>("GET", "/requiredFields");
    return { fields: body, source: "v1" };
  }

  async listLangs(options: { modules: string; lang?: string }) {
    const body = await this.api.callV1<unknown>("GET", "/langs", {
      query: { modules: options.modules, lang: options.lang },
    });
    return { lang: body, source: "v1" };
  }

  async listStoryGrades(options: { type?: string; status?: string } = {}) {
    const body = await this.api.callV1<unknown>("GET", "/storygrades", {
      query: { type: options.type, status: options.status },
    });
    return { grades: body, source: "v1" };
  }

  async ping() {
    const body = await this.api.callV1<unknown>("GET", "/ping");
    return { ...(isRecord(body) ? body : { result: body }), source: "v1" };
  }

  async listTabs(module: string) {
    const body = await this.api.callV1<ApiEnvelope>("GET", `/tabs/${encodeURIComponent(module)}`);
    const items = asArray(isRecord(body) ? body.tabs : undefined).filter(isRecord);
    return { items, total: items.length, source: "v1" };
  }

  async storyReviewerRequired(type: string) {
    const body = await this.api.callV1<unknown>(
      "GET",
      `/storyreviewerrequired/${encodeURIComponent(type)}`,
    );
    return { ...(isRecord(body) ? body : { result: body }), source: "v1" };
  }

  async getObjectEffort(kind: "stories" | "bugs", id: number) {
    const body = await this.api.callV1<ApiEnvelope>("GET", `/${kind}/${id}/estimate`);
    return {
      source: "v1",
      effort: isRecord(body) ? body.effort : body,
      note: "开源版没有需求/Bug 工时接口，失败时会返回明确错误。",
    };
  }

  async listModules(options: { id: number; type: string }) {
    const body = await this.api.callV1<ApiEnvelope>("GET", "/modules", {
      query: { id: options.id, type: options.type },
    });
    const items = asArray(isRecord(body) ? body.modules : undefined).filter(isRecord);
    return { items, total: items.length, source: "v1" };
  }

  async listGroups() {
    const body = await this.api.callV1<unknown>("GET", "/groups");
    const items = isRecord(body) ? asArray(body.groups) : Array.isArray(body) ? body : [];
    return { items: items.filter(isRecord), total: items.length, source: "v1" };
  }

  async listPrograms(options: { status?: string; limit?: number; page?: number } = {}) {
    return this.listPaged("/programs", "programs", (item) => summarizeProgram(item, this.webUrl), {
      status: options.status ?? "all",
      limit: options.limit,
      page: options.page,
    });
  }

  async getProgram(id: number) {
    const body = await this.api.call<ApiEnvelope>("programs.get", {
      pathParams: { programID: id },
    });
    const program = unwrap(body, "program");
    if (!program) throw missing("项目集", id);
    return summarizeProgram(program, this.webUrl);
  }

  async listEpics(options: {
    productId: number;
    browseType?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listPaged(
      `/products/${options.productId}/epics`,
      "epics",
      (item) => summarizeEpic(item, this.webUrl),
      { browseType: options.browseType ?? "allstory", limit: options.limit, page: options.page },
    );
  }

  async getEpic(id: number) {
    const body = await this.api.call<ApiEnvelope>("epics.get", { pathParams: { storyID: id } });
    const epic = unwrap(body, "epic") ?? unwrap(body, "story");
    if (!epic) throw missing("业务需求", id);
    return { ...summarizeEpic(epic, this.webUrl), spec: asString(epic.spec) };
  }

  async listRequirements(options: {
    productId: number;
    browseType?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listPaged(
      `/products/${options.productId}/requirements`,
      "requirements",
      (item) => summarizeRequirement(item, this.webUrl),
      { browseType: options.browseType ?? "allstory", limit: options.limit, page: options.page },
    );
  }

  async getRequirement(id: number) {
    const body = await this.api.call<ApiEnvelope>("requirements.get", {
      pathParams: { storyID: id },
    });
    const requirement = unwrap(body, "requirement") ?? unwrap(body, "story");
    if (!requirement) throw missing("用户需求", id);
    return { ...summarizeRequirement(requirement, this.webUrl), spec: asString(requirement.spec) };
  }

  async listFeedbacks(options: {
    productId: number;
    browseType?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listPaged(
      `/products/${options.productId}/feedbacks`,
      "feedbacks",
      (item) => summarizeFeedback(item, this.webUrl),
      { browseType: options.browseType ?? "all", limit: options.limit, page: options.page },
    );
  }

  async getFeedback(id: number) {
    const body = await this.api.call<ApiEnvelope>("feedbacks.get", {
      pathParams: { feedbackID: id },
    });
    const feedback = unwrap(body, "feedback");
    if (!feedback) throw missing("反馈", id);
    return { ...summarizeFeedback(feedback, this.webUrl), desc: asString(feedback.desc) };
  }

  async listTickets(options: {
    productId: number;
    browseType?: string;
    limit?: number;
    page?: number;
  }) {
    return this.listPaged(
      `/products/${options.productId}/tickets`,
      "tickets",
      (item) => summarizeTicket(item, this.webUrl),
      { browseType: options.browseType ?? "all", limit: options.limit, page: options.page },
    );
  }

  async getTicket(id: number) {
    const body = await this.api.call<ApiEnvelope>("tickets.get", { pathParams: { ticketID: id } });
    const ticket = unwrap(body, "ticket");
    if (!ticket) throw missing("工单", id);
    return { ...summarizeTicket(ticket, this.webUrl), desc: asString(ticket.desc) };
  }

  async listSystems(options: { productId: number; limit?: number }) {
    const result = await this.api.callAll<Raw>("products.systems", {
      pathParams: { productID: options.productId },
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    return pageSlice(
      result.items.map(summarizeSystem),
      clamp(options.limit ?? 20, 1, 200),
      result.truncated,
    );
  }

  async getSystem(id: number, productId?: number) {
    if (productId !== undefined) {
      const listed = await this.listSystems({ productId, limit: 200 });
      const found = listed.items.find((item) => Number(item.id) === id);
      if (found) {
        return {
          ...found,
          note: "官方 v2 没有应用详情 GET，结果来自产品应用列表。",
        };
      }
    }
    return {
      id,
      found: false,
      note: "官方 v2 没有 GET /systems/{id}。请提供 productId 以便从应用列表查找。",
    };
  }

  async renameFile(fileID: number, fileName: string) {
    return this.api.call("files.rename", { pathParams: { fileID }, body: { fileName } });
  }

  async deleteFile(fileID: number) {
    return this.api.call("files.delete", { pathParams: { fileID } });
  }

  async downloadFileTo(fileID: number, savePath: string) {
    const file = await this.api.downloadFile(fileID);
    await writeFile(savePath, file.bytes);
    return {
      id: fileID,
      savePath,
      filename: file.filename,
      contentType: file.contentType,
      size: file.bytes.byteLength,
    };
  }

  async listDocLibs() {
    const body = await this.api.callV1<ApiEnvelope>("GET", "/doclibs");
    const items = asArray(isRecord(body) ? body.libs : undefined).filter(isRecord);
    return { items, total: items.length, source: "v1" };
  }

  async listDocs(libId?: number) {
    const body = await this.api.callV1<ApiEnvelope>("GET", "/docs", {
      query: libId === undefined ? undefined : { lib: libId },
    });
    const items = asArray(isRecord(body) ? body.docs : undefined)
      .filter(isRecord)
      .map((item) => summarizeDoc(item, this.webUrl));
    return { items, total: items.length, source: "v1" };
  }

  async getDoc(id: number) {
    const body = await this.api.callV1<unknown>("GET", `/docs/${id}`);
    if (!isRecord(body)) throw missing("文档", id);
    const doc = isRecord(body.doc) ? body.doc : body;
    return { ...summarizeDoc(doc, this.webUrl), content: asString(doc.content), source: "v1" };
  }

  async listKanbanProjects(options: { limit?: number } = {}) {
    const listed = await this.api.callAll<Raw>("projects.list", {
      query: { browseType: "all" },
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    const items = listed.items
      .filter((item) => asString(item.model) === "kanban")
      .map((item) => summarizeProject(item, this.webUrl));
    return {
      ...pageSlice(items, clamp(options.limit ?? 20, 1, 200), listed.truncated),
      note: "官方 v1/v2 没有独立看板列接口。这里只列出 model=kanban 的项目。",
    };
  }

  async search(keyword: string, options: { limit?: number } = {}) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const needle = keyword.trim().toLowerCase();
    if (!needle) throw new ZentaoError("请提供搜索关键词。", { kind: "config" });

    const products = (await this.products("all")).items;
    const executions = (await this.executions("all")).items;
    const hits: Array<Record<string, unknown>> = [];

    const productPages = await mapLimit(products, this.api.config.concurrency, async (product) => {
      const id = idOf(product.id);
      if (id === undefined) return [] as Raw[];
      const [bugs, stories] = await Promise.all([
        this.api.callAll<Raw>("products.bugs", {
          pathParams: { productID: Number(id) },
          query: { browseType: "all" },
          pageSize: SCAN_PAGE_SIZE,
          maxPages: 5,
          maxItems: 2000,
        }),
        this.api.callAll<Raw>("products.stories", {
          pathParams: { productID: Number(id) },
          query: { browseType: "allstory" },
          pageSize: SCAN_PAGE_SIZE,
          maxPages: 5,
          maxItems: 2000,
        }),
      ]);
      return [
        ...bugs.items.map((item) => ({ ...item, __kind: "bug" })),
        ...stories.items.map((item) => ({ ...item, __kind: "story" })),
      ];
    });

    const taskPages = await mapLimit(executions, this.api.config.concurrency, async (execution) => {
      const id = idOf(execution.id);
      if (id === undefined) return [] as Raw[];
      const tasks = await this.api.callAll<Raw>("executions.tasks", {
        pathParams: { executionID: Number(id) },
        query: { status: "all" },
        pageSize: SCAN_PAGE_SIZE,
        maxPages: 5,
        maxItems: 2000,
      });
      return tasks.items.map((item) => ({ ...item, __kind: "task" }));
    });

    for (const raw of [...productPages.flat(), ...taskPages.flat()]) {
      const item = raw as Raw;
      const title = `${asString(item.title) ?? ""} ${asString(item.name) ?? ""}`.toLowerCase();
      if (!title.includes(needle)) continue;
      hits.push({
        kind: asString(item.__kind),
        id: idOf(item.id),
        title: asString(item.title) ?? asString(item.name),
        status: asString(item.status),
      });
      if (hits.length >= limit) break;
    }

    return {
      keyword,
      items: hits,
      total: hits.length,
      truncated: hits.length >= limit,
      note: "官方 v1/v2 没有全局搜索接口。这里按产品扫描 Bug/需求，并按执行扫描任务，每类最多 5 页。",
    };
  }

  async effortStats(options: { taskId?: number; year?: string } = {}) {
    if (options.taskId !== undefined) {
      const body = await this.api.callV1<ApiEnvelope>("GET", `/tasks/${options.taskId}/estimate`);
      return { source: "v1", taskId: options.taskId, effort: isRecord(body) ? body.effort : body };
    }
    try {
      const body = await this.api.callV1<unknown>("GET", "/reports", {
        query: { year: options.year },
      });
      return {
        source: "v1",
        report: body,
        note: "来自 v1 GET /reports。字段取决于实例是否开放报表。",
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ZentaoError(`工时统计失败：v1 /reports 不可用。${message}`, {
        kind: "api",
        detail: error instanceof ZentaoError ? error.detail : error,
      });
    }
  }

  private async loadProfile() {
    try {
      const body = await this.api.callV1<ApiEnvelope>("GET", "/user");
      const profile =
        unwrap(body, "profile") ?? (isRecord(body) && body.account ? body : undefined);
      if (profile) return summarizeUser(profile);
    } catch {
      // Fall through to v2 user lookup.
    }

    const account = this.api.config.account;
    if (!account) return undefined;
    try {
      const listed = await this.api.callAll<Raw>("users.list", {
        query: { browseType: "inside" },
        pageSize: 1000,
        maxPages: 5,
        maxItems: 2000,
      });
      const found = listed.items.find((item) => sameAccount(item.account, account));
      if (found) return summarizeUser(found);
    } catch {
      return { account };
    }
    return { account };
  }

  private async requireAccount(): Promise<string> {
    const account = this.api.config.account ?? (await this.loadProfile())?.account;
    if (!account) {
      throw new ZentaoError("无法确定当前账号：请设置 ZENTAO_ACCOUNT。", { kind: "config" });
    }
    return account;
  }

  private async loadActions(objectType: CommentObjectType, id: number): Promise<unknown> {
    if (objectType === "task") {
      const body = await this.api.get<ApiEnvelope>(`/tasks/${id}`);
      return body.actions;
    }
    if (objectType === "bug") {
      const body = await this.api.get<ApiEnvelope>(`/bugs/${id}`);
      return body.actions;
    }
    if (objectType === "story") {
      const body = await this.api.call<ApiEnvelope>("stories.get", { pathParams: { storyID: id } });
      return body.actions;
    }
    if (objectType === "testcase") {
      const body = await this.api.call<ApiEnvelope>("testcases.get", {
        pathParams: { caseID: id },
      });
      return body.actions;
    }
    const body = await this.api.callV1<ApiEnvelope>("GET", `/todos/${id}`);
    return body.actions;
  }

  private async tryV1Entity(path: string): Promise<Raw | undefined> {
    try {
      const body = await this.api.callV1<unknown>("GET", path);
      if (
        isRecord(body) &&
        (body.id !== undefined || body.name !== undefined || body.title !== undefined)
      ) {
        return body;
      }
      if (isRecord(body)) {
        for (const value of Object.values(body)) {
          if (isRecord(value) && value.id !== undefined) return value;
        }
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  private async tryV1List(
    path: string,
    key: string,
    query?: Record<string, string | number>,
  ): Promise<Raw[] | undefined> {
    try {
      const body = await this.api.callV1<unknown>("GET", path, { query });
      if (Array.isArray(body)) return body.filter(isRecord);
      if (!isRecord(body)) return undefined;
      if (Array.isArray(body[key])) return body[key].filter(isRecord);
      const nested = body[key];
      if (isRecord(nested) && Array.isArray(nested[key])) return nested[key].filter(isRecord);
      if (isRecord(nested)) {
        const inner = Object.values(nested).find(Array.isArray);
        if (Array.isArray(inner)) return inner.filter(isRecord);
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  private async findInList(
    endpoint: EndpointId,
    key: string,
    id: number,
  ): Promise<Raw | undefined> {
    const result = await this.api.callAll<Raw>(endpoint, {
      query: { browseType: "all" },
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    return result.items.find((item) => Number(item.id) === id && key.length > 0);
  }

  private async findInProductCollection(
    productId: number,
    key: "releases",
    id: number,
  ): Promise<Raw | undefined> {
    const result = await this.api.callAll<Raw>("products.releases", {
      pathParams: { productID: productId },
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    return result.items.find((item) => Number(item.id) === id && key.length > 0);
  }

  private async scanProducts<T>(
    productId: number | undefined,
    loader: (productId: number) => Promise<{ items: Raw[]; truncated: boolean }>,
    summarize: (item: Raw) => T,
    limit?: number,
  ) {
    const products =
      productId !== undefined ? [{ id: productId }] : (await this.products("all")).items;
    const pages = await mapLimit(products, this.api.config.concurrency, async (product) => {
      const id = idOf(product.id);
      if (id === undefined) return { items: [] as Raw[], truncated: false };
      return loader(Number(id));
    });
    const items = pages.flatMap((page) => page.items);
    return {
      ...pageSlice(
        items.map(summarize),
        clamp(limit ?? 20, 1, 200),
        pages.some((page) => page.truncated),
      ),
      scannedProducts: products.length,
      scanLimit: { maxPages: SCAN_MAX_PAGES, maxItemsPerProduct: SCAN_MAX_ITEMS },
    };
  }

  private async listBugsByScope(
    scope: "projects" | "executions",
    id: number,
    options: { browseType?: string; limit?: number; page?: number },
  ) {
    const path = `/${scope}/${id}/bugs`;
    const summarize = (item: Raw) => summarizeBug(item, this.webUrl);
    try {
      return await this.listPaged(path, "bugs", summarize, {
        browseType: options.browseType ?? "all",
        limit: options.limit,
        page: options.page,
      });
    } catch {
      return this.listV1Paged(path, "bugs", summarize, {
        status: options.browseType ?? "all",
        limit: options.limit,
        page: options.page,
      });
    }
  }

  private async listV1Paged<T>(
    path: string,
    key: string,
    summarize: (item: Raw) => T,
    options: Record<string, string | number | undefined> & { limit?: number; page?: number },
  ) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const page = Math.max(options.page ?? 1, 1);
    const query: Record<string, string | number> = { limit, page };
    for (const [name, value] of Object.entries(options)) {
      if (name === "limit" || name === "page" || value === undefined) continue;
      query[name] = value;
    }
    const body = await this.api.callV1<ApiEnvelope>("GET", path, { query });
    const items = asArray(isRecord(body) ? body[key] : undefined)
      .filter(isRecord)
      .map(summarize);
    const total = asNumber(isRecord(body) ? body.total : undefined) ?? items.length;
    return {
      items,
      page,
      pageSize: limit,
      total,
      hasNext: page * limit < total,
      source: "v1",
    };
  }

  private async listPaged<T>(
    path: string,
    key: string,
    summarize: (item: Raw) => T,
    options: Record<string, string | number | undefined> & { limit?: number; page?: number },
  ) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const page = Math.max(options.page ?? 1, 1);
    const query: Record<string, string | number> = { recPerPage: limit, pageID: page };
    for (const [name, value] of Object.entries(options)) {
      if (name === "limit" || name === "page" || value === undefined) continue;
      query[name] = value;
    }
    const body = await this.api.get<ApiEnvelope>(path, query);
    const items = asArray(body[key]).filter(isRecord).map(summarize);
    const pager = isRecord(body.pager) ? body.pager : undefined;
    const pageTotal = asNumber(pager?.pageTotal);
    return {
      items,
      page,
      pageSize: limit,
      total: asNumber(pager?.recTotal) ?? items.length,
      pageTotal,
      hasNext: pageTotal !== undefined ? page < pageTotal : items.length === limit,
    };
  }

  private async executions(status: ExecutionStatus) {
    const now = Date.now();
    const cached = this.executionsCache;
    if (cached && cached.status === status && now - cached.at < CACHE_TTL_MS) return cached;

    const result = await this.api.getAll<Raw>("/executions", "executions", {
      query: { status },
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    const entry = {
      at: now,
      status,
      items: result.items,
      truncated: result.truncated,
    };
    this.executionsCache = entry;
    return entry;
  }

  private async products(browseType: BrowseType) {
    const now = Date.now();
    const cached = this.productsCache;
    if (cached && now - cached.at < CACHE_TTL_MS) return cached;

    const result = await this.api.getAll<Raw>("/products", "products", {
      query: { browseType },
      pageSize: SCAN_PAGE_SIZE,
      maxPages: SCAN_MAX_PAGES,
      maxItems: SCAN_MAX_ITEMS,
    });
    const entry = { at: now, items: result.items, truncated: result.truncated };
    this.productsCache = entry;
    return entry;
  }
}

function unwrap(body: unknown, key: string): Raw | undefined {
  if (!isRecord(body)) return undefined;
  if (isRecord(body[key])) return body[key];
  return undefined;
}

function missing(kind: string, id: number | string): ZentaoError {
  return new ZentaoError(`${kind} #${id} 不存在，或当前账号没有权限。`, { kind: "api" });
}

function pageSlice<T>(items: T[], limit: number, truncated: boolean) {
  return {
    items: items.slice(0, limit),
    total: items.length,
    truncated: truncated || items.length > limit,
  };
}

function encodeFile(fileID: number, file: BinaryResponse, meta: unknown) {
  const truncated = file.bytes.byteLength > FILE_READ_LIMIT;
  const slice = truncated ? file.bytes.subarray(0, FILE_READ_LIMIT) : file.bytes;
  return {
    id: fileID,
    filename: file.filename,
    contentType: file.contentType,
    size: file.bytes.byteLength,
    truncated,
    encoding: "base64",
    contentBase64: Buffer.from(slice).toString("base64"),
    meta,
    note: truncated ? `附件超过 ${FILE_READ_LIMIT} 字节，只返回前一段内容。` : undefined,
  };
}

function accountOf(value: unknown): string {
  if (isRecord(value)) return asString(value.account) ?? asString(value.realname) ?? "";
  return asString(value) ?? "";
}

function isClosedTask(raw: Raw): boolean {
  const status = asString(raw.status);
  return status === "closed" || status === "cancel";
}

function compareTaskDeadline(a: Raw, b: Raw): number {
  const deadlineA = asString(a.deadline) ?? "";
  const deadlineB = asString(b.deadline) ?? "";
  if (deadlineA && deadlineB && deadlineA !== deadlineB) return deadlineA.localeCompare(deadlineB);
  if (deadlineA && !deadlineB) return -1;
  if (!deadlineA && deadlineB) return 1;
  return (asNumber(b.id) ?? 0) - (asNumber(a.id) ?? 0);
}

function compareBugPriority(a: Raw, b: Raw): number {
  const byPriority = (asNumber(a.pri) ?? 99) - (asNumber(b.pri) ?? 99);
  if (byPriority !== 0) return byPriority;
  return (asNumber(b.id) ?? 0) - (asNumber(a.id) ?? 0);
}
