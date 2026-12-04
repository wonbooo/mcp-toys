import {
  type ApiEnvelope,
  asArray,
  asNumber,
  asString,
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
  detailBug,
  detailTask,
  summarizeBug,
  summarizeExecution,
  summarizeProduct,
  summarizeProject,
  summarizeTask,
} from "../normalize.ts";

export type BrowseType = "all" | "noclosed" | "closed";
export type ExecutionStatus = "all" | "undone" | "wait" | "doing";
export type BugScope = "assigned" | "opened" | "all";

const CACHE_TTL_MS = 30_000;

export class ZentaoDomain {
  private readonly api: ZentaoClient;
  private executionsCache:
    | { at: number; status: ExecutionStatus; items: Raw[]; truncated: boolean }
    | undefined;
  private productsCache: { at: number; items: Raw[]; truncated: boolean } | undefined;

  constructor(api: ZentaoClient) {
    this.api = api;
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

  async whoami() {
    await this.api.get<ApiEnvelope>("/executions", {
      recPerPage: 1,
      pageID: 1,
      status: "all",
    });
    const account = this.api.config.account;
    return {
      account: account ?? null,
      baseUrl: this.api.config.baseUrl,
      authenticated: true,
      note: account ? undefined : "未设置 ZENTAO_ACCOUNT；list_my_bugs 需要它来按账号过滤。",
    };
  }

  async listProducts(options: { browseType?: BrowseType; limit?: number; page?: number } = {}) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const page = Math.max(options.page ?? 1, 1);
    const body = await this.api.get<ApiEnvelope>("/products", {
      browseType: options.browseType ?? "all",
      recPerPage: limit,
      pageID: page,
    });
    const items = asArray(body.products).filter(isRecord).map(summarizeProduct);
    const pager = isRecord(body.pager) ? body.pager : undefined;
    const pageTotal = asNumber(pager?.pageTotal);
    return {
      items,
      page,
      pageSize: limit,
      total: asNumber(pager?.recTotal),
      pageTotal,
      hasNext: pageTotal !== undefined ? page < pageTotal : items.length === limit,
    };
  }

  async listProjects(options: { browseType?: BrowseType; limit?: number; page?: number } = {}) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const page = Math.max(options.page ?? 1, 1);
    const body = await this.api.get<ApiEnvelope>("/projects", {
      browseType: options.browseType ?? "all",
      recPerPage: limit,
      pageID: page,
    });
    const items = asArray(body.projects).filter(isRecord).map(summarizeProject);
    const pager = isRecord(body.pager) ? body.pager : undefined;
    const pageTotal = asNumber(pager?.pageTotal);
    return {
      items,
      page,
      pageSize: limit,
      total: asNumber(pager?.recTotal),
      pageTotal,
      hasNext: pageTotal !== undefined ? page < pageTotal : items.length === limit,
    };
  }

  async listExecutions(options: { status?: ExecutionStatus; limit?: number; page?: number } = {}) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const page = Math.max(options.page ?? 1, 1);
    const status = options.status ?? "undone";
    const body = await this.api.get<ApiEnvelope>("/executions", {
      status,
      recPerPage: limit,
      pageID: page,
    });
    const items = asArray(body.executions).filter(isRecord).map(summarizeExecution);
    const pager = isRecord(body.pager) ? body.pager : undefined;
    const pageTotal = asNumber(pager?.pageTotal);
    return {
      items,
      page,
      pageSize: limit,
      total: asNumber(pager?.recTotal),
      pageTotal,
      hasNext: pageTotal !== undefined ? page < pageTotal : items.length === limit,
    };
  }

  async listMyTasks(
    options: {
      executionId?: number;
      executionStatus?: ExecutionStatus;
      includeClosed?: boolean;
      limit?: number;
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
        pageSize: 1000,
        maxPages: 10,
        maxItems: 2000,
      });
    });

    let tasks = pages.flatMap((page) => page.items);
    if (!includeClosed) tasks = tasks.filter((task) => !isClosedTask(task));
    tasks.sort(compareTaskDeadline);

    const total = tasks.length;
    return {
      items: tasks.slice(0, limit).map((task) => summarizeTask(task, this.api.config.webUrl)),
      total,
      truncated: total > limit || executionsTruncated || pages.some((page) => page.truncated),
      scannedExecutions: executions.length,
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
    } = {},
  ) {
    const scope = options.scope ?? "assigned";
    const account = options.account ?? this.api.config.account;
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
        pageSize: 1000,
        maxPages: 10,
        maxItems: 5000,
      });
    });

    let bugs = pages.flatMap((page) => page.items);
    if (!includeClosed) bugs = bugs.filter((bug) => asString(bug.status) !== "closed");
    if (scope === "assigned" && account) {
      bugs = bugs.filter((bug) => sameAccount(bug.assignedTo, account));
    }
    if (scope === "opened" && account) {
      bugs = bugs.filter((bug) => sameAccount(bug.openedBy, account));
    }
    bugs.sort(compareBugPriority);

    const total = bugs.length;
    return {
      items: bugs.slice(0, limit).map((bug) => summarizeBug(bug, this.api.config.webUrl)),
      total,
      truncated: total > limit || pages.some((page) => page.truncated),
      scannedProducts: products.length,
      account: account ?? null,
    };
  }

  async getTask(id: number) {
    const body = await this.api.get<ApiEnvelope>(`/tasks/${encodeURIComponent(String(id))}`);
    const task = isRecord(body.task) ? body.task : undefined;
    if (!task) {
      throw new ZentaoError(`任务 #${id} 不存在，或当前账号没有权限。`, {
        kind: "api",
        detail: body,
      });
    }
    return detailTask(task, body.actions, this.api.config.webUrl);
  }

  async getBug(id: number) {
    const body = await this.api.get<ApiEnvelope>(`/bugs/${encodeURIComponent(String(id))}`);
    const bug = isRecord(body.bug) ? body.bug : undefined;
    if (!bug) {
      throw new ZentaoError(`Bug #${id} 不存在，或当前账号没有权限。`, {
        kind: "api",
        detail: body,
      });
    }
    return detailBug(bug, body.actions, this.api.config.webUrl);
  }

  private async executions(status: ExecutionStatus) {
    const now = Date.now();
    const cached = this.executionsCache;
    if (cached && cached.status === status && now - cached.at < CACHE_TTL_MS) return cached;

    const result = await this.api.getAll<Raw>("/executions", "executions", {
      query: { status },
      pageSize: 1000,
      maxPages: 10,
      maxItems: 5000,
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
      pageSize: 1000,
      maxPages: 10,
      maxItems: 5000,
    });
    const entry = { at: now, items: result.items, truncated: result.truncated };
    this.productsCache = entry;
    return entry;
  }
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
