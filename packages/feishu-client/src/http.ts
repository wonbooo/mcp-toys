import type { FeishuClientConfig } from "./config.ts";
import { FeishuError } from "./errors.ts";
import { collectPages } from "./pager.ts";
import { type TokenKind, TokenStore } from "./token.ts";
import { asNumber, asString, isRecord, type Raw } from "./util.ts";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type QueryValue = string | number | boolean | null | undefined;
export type TokenType = "auto" | TokenKind;

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  form?: FormData;
  tokenType?: TokenType;
  auth?: boolean;
}

export interface GetAllOptions {
  query?: Record<string, QueryValue>;
  tokenType?: TokenType;
  pageSize?: number;
  maxItems?: number;
  pageToken?: string;
  /** 列表在 data 里的字段名，默认 items */
  key?: string;
}

export interface PagedResult<T> {
  items: T[];
  truncated: boolean;
  pages: number;
  /** 传回给下一次调用的续页 token；没有更多时为 undefined。 */
  nextPageToken?: string;
}

export interface FeishuEnvelope<T = unknown> extends Raw {
  code?: number;
  msg?: string;
  data?: T;
  log_id?: string;
}

export class FeishuHttpClient {
  readonly config: FeishuClientConfig;
  readonly tokens: TokenStore;

  constructor(config: FeishuClientConfig) {
    this.config = config;
    this.tokens = new TokenStore(config);
  }

  async get<T>(path: string, options: Omit<RequestOptions, "body"> = {}): Promise<T> {
    return this.request<T>("GET", path, options);
  }

  async post<T>(
    path: string,
    body: unknown,
    options: Omit<RequestOptions, "body" | "form"> = {},
  ): Promise<T> {
    return this.request<T>("POST", path, { ...options, body });
  }

  async postForm<T>(
    path: string,
    form: FormData,
    options: Omit<RequestOptions, "body" | "form"> = {},
  ): Promise<T> {
    return this.request<T>("POST", path, { ...options, form });
  }

  async patch<T>(
    path: string,
    body: unknown,
    options: Omit<RequestOptions, "body"> = {},
  ): Promise<T> {
    return this.request<T>("PATCH", path, { ...options, body });
  }

  async request<T>(method: HttpMethod, path: string, options: RequestOptions = {}): Promise<T> {
    const body = await this.requestRaw<FeishuEnvelope<T>>(method, path, options);
    return (body.data === undefined ? body : body.data) as T;
  }

  async requestRaw<T extends FeishuEnvelope = FeishuEnvelope>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    let retried = false;
    let requested = options.tokenType ?? "auto";
    if (requested === "auto" && method !== "GET" && options.auth !== false)
      requested = await this.tokens.principal();

    while (true) {
      const auth = options.auth !== false;
      const tokenInfo = auth ? await this.tokens.getToken(requested) : undefined;
      const response = await this.send(method, path, options, tokenInfo?.token);
      const body = await this.parse(response);

      if (isRecord(body) && typeof body.code === "number" && body.code !== 0) {
        if (
          auth &&
          !retried &&
          tokenInfo &&
          isTokenErrorCode(body.code) &&
          (await this.tokens.renew(tokenInfo))
        ) {
          retried = true;
          continue;
        }
        throw apiError(body);
      }
      if (isRecord(body) && typeof body.error === "string" && body.code === undefined) {
        throw apiError(body);
      }
      if (
        !isRecord(body) ||
        typeof body.code !== "number" ||
        (body.data !== undefined && !isRecord(body.data) && !Array.isArray(body.data))
      )
        throw new FeishuError(
          method === "GET"
            ? "飞书未返回合法的 JSON 业务响应。"
            : "飞书未返回合法响应，写入结果未知，请先核对。",
          { kind: "api", status: response.status },
        );
      return body as T;
    }
  }

  async getAll<T>(path: string, options: GetAllOptions = {}): Promise<PagedResult<T>> {
    return collectPages<T>({
      limit: clamp(options.maxItems ?? 1000, 1, 10000),
      pageSize: clamp(options.pageSize ?? 50, 1, 500),
      pageToken: options.pageToken,
      key: options.key,
      maxPages: 100,
      map: (item) => item as T,
      load: async (size, token) => {
        const data = await this.get<Raw>(path, {
          query: { ...options.query, page_size: size, page_token: token },
          tokenType: options.tokenType,
        });
        return data;
      },
    });
  }

  /**
   * 下载/导出类接口：成功时返回原始 Response，失败时按 JSON 错误处理并支持 token 重试。
   */
  async getResponse(
    path: string,
    options: Omit<RequestOptions, "body" | "form"> = {},
  ): Promise<Response> {
    let retried = false;

    while (true) {
      const auth = options.auth !== false;
      const tokenInfo = auth ? await this.tokens.getToken(options.tokenType ?? "auto") : undefined;
      const response = await this.send("GET", path, options, tokenInfo?.token);
      const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";

      if (!response.ok) {
        const body = await this.parse(response);
        if (isRecord(body) && typeof body.code === "number" && body.code !== 0) {
          if (
            auth &&
            !retried &&
            tokenInfo &&
            isTokenErrorCode(body.code) &&
            (await this.tokens.renew(tokenInfo))
          ) {
            retried = true;
            continue;
          }
          throw apiError(body);
        }
        throw new FeishuError("下载失败。", { kind: "http", detail: body });
      }

      if (!contentType.includes("application/json")) {
        return response;
      }

      // 下载 JSON 文件时只探测小型错误信封，保留原始字节交给限流写入。
      if (response.headers.get("content-disposition")?.toLowerCase().includes("attachment"))
        return response;
      const reader = response.clone().body?.getReader();
      if (!reader) return response;
      const decoder = new TextDecoder();
      let text = "",
        bytes = 0;
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.length;
          if (bytes > 65536) return response;
          text += decoder.decode(chunk.value, { stream: true });
        }
        text += decoder.decode();
      } finally {
        void reader.cancel().catch(() => {});
      }
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return response;
      }
      if (!looksLikeFeishuEnvelope(body)) return response;
      await response.body?.cancel();
      if (body.code !== 0) {
        if (
          auth &&
          !retried &&
          tokenInfo &&
          isTokenErrorCode(body.code) &&
          (await this.tokens.renew(tokenInfo))
        ) {
          retried = true;
          continue;
        }
        throw apiError(body);
      }
      throw new FeishuError("接口返回了 JSON 而预期是文件内容。", {
        kind: "api",
        detail: body,
      });
    }
  }

  private async send(
    method: HttpMethod,
    path: string,
    options: RequestOptions,
    token: string | undefined,
  ): Promise<Response> {
    const url = buildUrl(this.config.baseUrl, path, options.query);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;

    let body: FormData | string | undefined;
    if (options.form) {
      // 让 fetch 自己生成 multipart boundary，不能手动设置 Content-Type。
      body = options.form;
    } else if (options.body !== undefined) {
      headers["Content-Type"] = "application/json; charset=utf-8";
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
      throw new FeishuError(
        timeout ? `请求超时（${this.config.timeoutMs}ms）` : `网络请求失败：${message}`,
        { kind: "network", cause: error },
      );
    }
  }

  private async parse(response: Response): Promise<unknown> {
    const text = await response.text();
    let body: unknown = {};
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    if (
      !response.ok &&
      isRecord(body) &&
      typeof body.code === "number" &&
      isTokenErrorCode(body.code)
    )
      return body;
    if (response.status === 401 && (!isRecord(body) || body.code === undefined))
      return { code: 99991677, msg: "认证失败（401），请刷新登录。" };
    if (response.status === 401) {
      throw new FeishuError(
        `认证失败（401）：${messageOf(body) ?? "user_access_token 或 tenant_access_token 无效/过期。"}`,
        { kind: "auth", status: 401, detail: body },
      );
    }
    if (response.status === 403) {
      throw new FeishuError(`拒绝访问（403）：${messageOf(body) ?? "当前身份没有该接口权限。"}`, {
        kind: "auth",
        status: 403,
        detail: body,
      });
    }
    if (!response.ok) {
      throw new FeishuError(
        `请求失败（HTTP ${response.status}）：${messageOf(body) ?? "无响应内容"}`,
        { kind: "http", status: response.status, detail: body },
      );
    }
    return body;
  }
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

function apiError(body: Raw): FeishuError {
  const code = asNumber(body.code);
  return new FeishuError(messageOf(body) ?? `飞书返回 code=${code ?? "unknown"}`, {
    kind: "api",
    code,
    logId: asString(body.log_id),
    detail: body,
  });
}

function messageOf(body: unknown): string | undefined {
  if (typeof body === "string") return body.trim().slice(0, 300) || undefined;
  if (!isRecord(body)) return undefined;
  for (const key of ["msg", "error_description", "error", "message"]) {
    const text = asString(body[key]);
    if (text?.trim()) return text;
  }
  return undefined;
}

function isTokenErrorCode(code: number): boolean {
  return [99991661, 99991663, 99991668, 99991677].includes(code);
}

function looksLikeFeishuEnvelope(value: unknown): value is Raw & { code: number } {
  return (
    isRecord(value) &&
    typeof value.code === "number" &&
    (typeof value.msg === "string" ||
      typeof value.log_id === "string" ||
      typeof value.error === "string")
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
