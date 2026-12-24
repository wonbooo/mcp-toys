import type { ZentaoClientConfig } from "./config.ts";
import { asNumber, isRecord, type Raw } from "./util.ts";

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
export type QueryValue = string | number | boolean | null | undefined;

export interface Pager {
  recTotal?: number;
  recPerPage?: number;
  pageTotal?: number;
  pageID?: number;
  [key: string]: unknown;
}

export interface ApiEnvelope extends Raw {
  status?: string;
  message?: string;
  pager?: Pager;
}

export type ZentaoErrorKind = "config" | "network" | "auth" | "http" | "api";

export class ZentaoError extends Error {
  readonly kind: ZentaoErrorKind;
  readonly status?: number;
  readonly detail?: unknown;

  constructor(
    message: string,
    options: { kind: ZentaoErrorKind; status?: number; detail?: unknown; cause?: unknown } = {
      kind: "api",
    },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ZentaoError";
    this.kind = options.kind;
    this.status = options.status;
    this.detail = options.detail;
  }
}

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  auth?: boolean;
  apiVersion?: "v1" | "v2";
  responseType?: "json" | "binary";
}

export interface BinaryResponse {
  bytes: Uint8Array;
  contentType: string;
  filename?: string;
}

export interface GetAllOptions {
  query?: Record<string, QueryValue>;
  pageSize?: number;
  maxPages?: number;
  maxItems?: number;
}

export interface PagedResult<T> {
  items: T[];
  total: number;
  truncated: boolean;
  pages: number;
}

export class HttpApi {
  readonly config: ZentaoClientConfig;
  private tokenValue: string | undefined;
  private loginPromise: Promise<string> | undefined;

  constructor(config: ZentaoClientConfig) {
    this.config = config;
    this.tokenValue = config.token;
  }

  async get<T>(path: string, query?: Record<string, QueryValue>): Promise<T> {
    return this.request<T>("GET", path, { query });
  }

  async getAll<T extends Raw>(
    path: string,
    key: string,
    options: GetAllOptions = {},
  ): Promise<PagedResult<T>> {
    const pageSize = Math.min(Math.max(options.pageSize ?? 1000, 1), 1000);
    const maxPages = Math.max(options.maxPages ?? 50, 1);
    const maxItems = Math.max(options.maxItems ?? 5000, 1);
    const items: T[] = [];
    const seen = new Set<string>();
    let total: number | undefined;
    let truncated = false;
    let pages = 0;

    for (let pageID = 1; pageID <= maxPages; pageID += 1) {
      const body = await this.request<ApiEnvelope>("GET", path, {
        query: { ...options.query, recPerPage: pageSize, pageID },
      });
      pages = pageID;
      const batch = body[key];
      if (!Array.isArray(batch)) {
        throw new ZentaoError(`接口响应缺少数组字段 "${key}"`, { kind: "api", detail: body });
      }

      for (const item of batch) {
        if (isRecord(item)) {
          const id = item.id;
          if (id !== undefined && id !== null) {
            const idString = String(id);
            if (seen.has(idString)) continue;
            seen.add(idString);
          }
        }
        items.push(item as T);
        if (items.length >= maxItems) {
          truncated = true;
          break;
        }
      }

      const pager = isRecord(body.pager) ? body.pager : undefined;
      const recTotal = asNumber(pager?.recTotal);
      if (recTotal !== undefined) total = recTotal;
      if (truncated) break;
      if (total !== undefined && items.length >= total) break;

      const pageTotal = asNumber(pager?.pageTotal);
      if (pageTotal !== undefined && pageID >= pageTotal) break;
      if (batch.length < pageSize) break;
    }

    if (total !== undefined && items.length >= total) {
      truncated = false;
    } else if (pages >= maxPages && (total === undefined || items.length < total)) {
      truncated = true;
    }

    return { items, total: total ?? items.length, truncated, pages };
  }

  v1BaseUrl(): string {
    return toApiVersion(this.config.baseUrl, "v1");
  }

  async request<T>(method: HttpMethod, path: string, options: RequestOptions = {}): Promise<T> {
    const useAuth = options.auth ?? true;
    const token = useAuth ? await this.currentToken() : undefined;
    let response = await this.send(method, path, options, token);

    if (response.status === 401 && useAuth) {
      const refreshed = await this.reauthenticate();
      if (refreshed !== undefined) {
        response = await this.send(method, path, options, refreshed);
      }
    }

    if (options.responseType === "binary") {
      return (await this.parseBinary(response)) as T;
    }
    return this.parse<T>(response);
  }

  private async currentToken(): Promise<string | undefined> {
    if (this.tokenValue) return this.tokenValue;
    if (this.config.account && this.config.password) return this.login();
    return undefined;
  }

  private async reauthenticate(): Promise<string | undefined> {
    if (!this.config.account || !this.config.password) return undefined;
    this.tokenValue = undefined;
    return this.login();
  }

  private async login(): Promise<string> {
    if (!this.loginPromise) {
      this.loginPromise = this.performLogin().finally(() => {
        this.loginPromise = undefined;
      });
    }
    return this.loginPromise;
  }

  private async performLogin(): Promise<string> {
    const { account, password } = this.config;
    if (!account || !password) {
      throw new ZentaoError("未配置 ZENTAO_ACCOUNT/ZENTAO_PASSWORD", { kind: "config" });
    }

    const response = await this.send(
      "POST",
      "/users/login",
      { body: { account, password }, auth: false },
      undefined,
    );
    const body = await this.parse<ApiEnvelope>(response);
    const token = typeof body.token === "string" ? body.token : undefined;
    if (!token) {
      throw new ZentaoError("登录成功，但响应中没有 token", { kind: "auth", detail: body });
    }
    this.tokenValue = token;
    return token;
  }

  private async send(
    method: HttpMethod,
    path: string,
    options: RequestOptions,
    token: string | undefined,
  ): Promise<Response> {
    const baseUrl =
      options.apiVersion === "v1" ? this.v1BaseUrl() : toApiVersion(this.config.baseUrl, "v2");
    const url = buildUrl(baseUrl, path, options.query);
    const headers: Record<string, string> = {
      Accept: options.responseType === "binary" ? "*/*" : "application/json",
    };
    if (token) headers.token = token;

    let body: string | FormData | undefined;
    if (options.body instanceof FormData) {
      body = options.body;
    } else if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    try {
      return await fetch(url, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      const message = error instanceof Error ? error.message : String(error);
      const timeout = name === "TimeoutError" || name === "AbortError";
      throw new ZentaoError(
        timeout ? `请求超时（${this.config.timeoutMs}ms）` : `网络请求失败：${message}`,
        { kind: "network", cause: error },
      );
    }
  }

  private async parse<T>(response: Response): Promise<T> {
    const text = await response.text();
    let body: unknown = {};
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    this.throwIfFailed(response, body);
    return body as T;
  }

  private async parseBinary(response: Response): Promise<BinaryResponse> {
    const contentType = response.headers.get("content-type") ?? "application/octet-stream";
    if (contentType.includes("application/json")) {
      const text = await response.text();
      let body: unknown = {};
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
      }
      this.throwIfFailed(response, body);
      throw new ZentaoError("附件接口返回了 JSON，而不是文件内容。", {
        kind: "api",
        status: response.status,
        detail: body,
      });
    }

    this.throwIfFailed(response, undefined);
    const buffer = new Uint8Array(await response.arrayBuffer());
    return {
      bytes: buffer,
      contentType,
      filename: filenameFromDisposition(response.headers.get("content-disposition")),
    };
  }

  private throwIfFailed(response: Response, body: unknown): void {
    if (response.status === 401) {
      throw new ZentaoError(
        "认证失败（401）：Token 可能已过期。请设置有效的 ZENTAO_TOKEN，或配置 ZENTAO_ACCOUNT/ZENTAO_PASSWORD 自动登录；也可以把 ZENTAO_BASE_URL 指向本机 token-relay。",
        { kind: "auth", status: 401, detail: body },
      );
    }
    if (response.status === 403) {
      throw new ZentaoError(
        `拒绝访问（403）：当前账号没有该接口权限。${messageOf(body) ?? ""}`.trim(),
        { kind: "auth", status: 403, detail: body },
      );
    }
    if (!response.ok) {
      throw new ZentaoError(
        `请求失败（HTTP ${response.status}）：${messageOf(body) ?? "无响应内容"}`,
        { kind: "http", status: response.status, detail: body },
      );
    }
    if (isRecord(body) && body.status === "fail") {
      throw new ZentaoError(messageOf(body) ?? "禅道返回 status=fail", {
        kind: "api",
        detail: body,
      });
    }
  }
}

export function toApiVersion(baseUrl: string, version: "v1" | "v2"): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (/\/api\.php\/v[12]$/i.test(trimmed)) {
    return trimmed.replace(/\/api\.php\/v[12]$/i, `/api.php/${version}`);
  }
  return trimmed;
}

function buildUrl(
  baseUrl: string,
  path: string,
  query: Record<string, QueryValue> | undefined,
): URL {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(baseUrl.replace(/\/+$/, "") + normalizedPath);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

function messageOf(body: unknown): string | undefined {
  if (isRecord(body)) {
    const message = body.message;
    if (typeof message === "string" && message.trim()) return message;
  }
  if (typeof body === "string" && body.trim()) return body.slice(0, 200);
  return undefined;
}

function filenameFromDisposition(value: string | null): string | undefined {
  if (!value) return undefined;
  const utf = /filename\*=UTF-8''([^;]+)/i.exec(value);
  if (utf?.[1]) return decodeURIComponent(utf[1]);
  const plain = /filename="?([^"]+)"?/i.exec(value);
  return plain?.[1];
}
