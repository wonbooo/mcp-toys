import type { CallAllOptions, CallOptions, ZentaoClient } from "./client.ts";
import type { EndpointId } from "./endpoints.generated.ts";
import { type ApiEnvelope, type PagedResult, ZentaoError } from "./http.ts";
import {
  detailBug,
  detailTask,
  summarizeBug,
  summarizeExecution,
  summarizeProduct,
  summarizeProject,
  summarizeTask,
} from "./normalize.ts";
import {
  asArray,
  asNumber,
  asString,
  clamp,
  idOf,
  isRecord,
  mapLimit,
  type Raw,
  sameAccount,
} from "./util.ts";

export type BrowseType = "all" | "noclosed" | "closed";
export type ExecutionStatus = "all" | "undone" | "wait" | "doing";
export type BugScope = "assigned" | "opened" | "all";

import {
  compareBugPriority,
  compareTaskDeadline,
  groupTasks,
  isClosedTask,
  matches,
  type Scan,
  validDate,
} from "./scan.ts";

export { compareTaskDeadline, validDate } from "./scan.ts";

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

  get account() {
    return this.api.config.account;
  }
  async callEndpoint<T = unknown>(id: EndpointId, options: CallOptions = {}): Promise<T> {
    try {
      return await this.api.call<T>(id, options);
    } finally {
      this.executionsCache = undefined;
      this.productsCache = undefined;
    }
  }

  async callAllEndpoint<T extends Raw>(
    id: EndpointId,
    options: CallAllOptions = {},
  ): Promise<PagedResult<T>> {
    return this.api.callAll<T>(id, options);
  }

  async whoami() {
    const body = await this.api.get<ApiEnvelope>("/executions", {
      recPerPage: 1,
      pageID: 1,
      status: "all",
    });
    if (!Array.isArray(body.executions)) throw new ZentaoError("执行列表响应缺失", { kind: "api" });
    const account = this.api.config.account;
    return {
      account: account ?? null,
      baseUrl: this.api.config.baseUrl,
      authenticated: true,
      accountSource: "configuration",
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
    if (!Array.isArray(body.products)) throw new Error("products 列表缺失");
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
    if (!Array.isArray(body.projects)) throw new Error("projects 列表缺失");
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
    if (!Array.isArray(body.executions)) throw new Error("executions 列表缺失");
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
    options: Scan & {
      view?: "actionable" | "all" | "completed";
      finishedOn?: string;
      groupOn?: string;
      finishedFrom?: string;
      finishedTo?: string;
      executionId?: number;
      executionStatus?: ExecutionStatus;
      includeClosed?: boolean;
      limit?: number;
    } = {},
  ) {
    const limit = clamp(options.limit ?? 20, 1, 200);
    const includeClosed = options.includeClosed ?? false;
    if (options.refresh) this.executionsCache = undefined;
    if (options.view === "completed" && !this.account)
      throw new Error("查询本人完成的任务需要 ZENTAO_ACCOUNT");
    let executions: Raw[];
    let executionsTruncated = false;

    if (options.executionId !== undefined) {
      executions = [{ id: options.executionId }];
    } else {
      const entry = await this.executions(
        options.executionStatus ??
          (options.view === "completed" || options.view === "all" ? "all" : "undone"),
      );
      executions = entry.items;
      executionsTruncated = entry.truncated;
    }

    const sources = executions.slice(0, options.maxSources ?? 100);
    const pages = await mapLimit(sources, this.api.config.concurrency, async (execution) => {
      const id = idOf(execution.id);
      try {
        if (id === undefined) throw new Error("缺少来源 ID");
        const result = await this.api.getAll<Raw>(
          `/executions/${encodeURIComponent(String(id))}/tasks`,
          "tasks",
          {
            query: { status: options.view === "completed" ? "all" : "assignedtome" },
            pageSize: 1000,
            maxPages: 10,
            maxItems: 2000,
          },
        );
        return { ...result, id, issue: result.truncated ? "truncated" : undefined };
      } catch (e) {
        if (e instanceof ZentaoError && (e.status === 401 || (!e.status && e.kind === "auth")))
          throw e;
        return {
          items: [] as Raw[],
          truncated: true,
          id,
          issue: e instanceof ZentaoError ? (e.status ?? e.kind) : "invalid_response",
        };
      }
    });

    let tasks = pages.flatMap((page) => page.items);
    tasks = tasks.filter((t) => matches(t, options));
    if (options.view === "completed")
      tasks = tasks.filter((t) => {
        const day = validDate(t.finishedDate);
        return (
          sameAccount(t.finishedBy, this.account ?? "") &&
          !!day &&
          (!options.finishedOn || day === options.finishedOn) &&
          (!options.finishedFrom || day >= options.finishedFrom) &&
          (!options.finishedTo || day <= options.finishedTo)
        );
      });
    else if (options.view === "actionable")
      tasks = tasks.filter((t) => ["wait", "doing", "pause"].includes(String(t.status)));
    else if (options.view !== "all" && !includeClosed)
      tasks = tasks.filter((task) => !isClosedTask(task));
    tasks.sort(compareTaskDeadline);

    const total = tasks.length;
    const page = options.page ?? 1,
      offset = (page - 1) * limit,
      hasMore = offset + limit < total;
    const issues = pages
      .filter((p) => p.issue !== undefined)
      .map((p) => ({ id: p.id, reason: p.issue }));
    const scopeComplete =
      !executionsTruncated && !issues.length && sources.length === executions.length;
    return {
      grouped: options.groupOn
        ? groupTasks(tasks, options.groupOn, page, limit, this.api.config.webUrl)
        : undefined,
      items: tasks
        .slice(offset, offset + limit)
        .map((task) => summarizeTask(task, this.api.config.webUrl)),
      total,
      truncated: hasMore || !scopeComplete,
      scopeComplete,
      partial: !scopeComplete,
      issues,
      page,
      hasMore,
      nextPage: hasMore ? page + 1 : undefined,
      matchedInScannedScope: total,
      scannedRecords: pages.reduce((n, p) => n + p.items.length, 0),
      sourceListTruncated: executionsTruncated,
      skippedSources: executions.length - sources.length,
      scannedExecutions: sources.length,
      account: this.api.config.account ?? null,
    };
  }

  async listMyBugs(
    options: Scan & {
      severity?: number;
      module?: number;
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
    if (options.refresh) this.productsCache = undefined;
    const catalog =
      options.productId !== undefined
        ? { items: [{ id: options.productId }], truncated: false }
        : await this.products("all");
    const products = catalog.items;

    const sources = products.slice(0, options.maxSources ?? 100);
    const pages = await mapLimit(sources, this.api.config.concurrency, async (product) => {
      const id = idOf(product.id);
      try {
        if (id === undefined) throw new Error("缺少来源 ID");
        const result = await this.api.getAll<Raw>(
          `/products/${encodeURIComponent(String(id))}/bugs`,
          "bugs",
          {
            query: { browseType: "all" },
            pageSize: 1000,
            maxPages: 10,
            maxItems: 5000,
          },
        );
        return { ...result, id, issue: result.truncated ? "truncated" : undefined };
      } catch (e) {
        if (e instanceof ZentaoError && (e.status === 401 || (!e.status && e.kind === "auth")))
          throw e;
        return {
          items: [] as Raw[],
          truncated: true,
          id,
          issue: e instanceof ZentaoError ? (e.status ?? e.kind) : "invalid_response",
        };
      }
    });

    let bugs = pages.flatMap((page) => page.items);
    if (!includeClosed) bugs = bugs.filter((bug) => asString(bug.status) !== "closed");
    if (scope === "assigned" && account) {
      bugs = bugs.filter((bug) => sameAccount(bug.assignedTo, account));
    }
    if (scope === "opened" && account) {
      bugs = bugs.filter((bug) => sameAccount(bug.openedBy, account));
    }
    bugs = bugs.filter(
      (b) =>
        matches(b, options) &&
        (options.severity === undefined || Number(b.severity) === options.severity) &&
        (options.module === undefined || Number(b.module) === options.module),
    );
    bugs.sort(compareBugPriority);

    const total = bugs.length;
    const page = options.page ?? 1,
      offset = (page - 1) * limit,
      hasMore = offset + limit < total;
    const issues = pages
      .filter((p) => p.issue !== undefined)
      .map((p) => ({ id: p.id, reason: p.issue }));
    const scopeComplete =
      !catalog.truncated && !issues.length && sources.length === products.length;
    return {
      items: bugs
        .slice(offset, offset + limit)
        .map((bug) => summarizeBug(bug, this.api.config.webUrl)),
      total,
      truncated: hasMore || !scopeComplete,
      scopeComplete,
      partial: !scopeComplete,
      issues,
      page,
      hasMore,
      nextPage: hasMore ? page + 1 : undefined,
      matchedInScannedScope: total,
      scannedRecords: pages.reduce((n, p) => n + p.items.length, 0),
      sourceListTruncated: catalog.truncated,
      skippedSources: products.length - sources.length,
      scannedProducts: sources.length,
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
