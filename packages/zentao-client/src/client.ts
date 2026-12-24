import { ENDPOINT_BY_ID, type EndpointId, type EndpointSpec } from "./endpoints.ts";
import {
  type BinaryResponse,
  HttpApi,
  type PagedResult,
  type QueryValue,
  ZentaoError,
} from "./http.ts";
import type { Raw } from "./util.ts";

export interface CallOptions {
  pathParams?: Record<string, string | number>;
  query?: Record<string, QueryValue>;
  body?: unknown;
}

export interface CallAllOptions extends CallOptions {
  pageSize?: number;
  maxPages?: number;
  maxItems?: number;
}

export interface UploadFileInput {
  bytes: Uint8Array | Blob;
  filename: string;
  objectType: string;
  objectID: number;
  contentType?: string;
}

export class ZentaoClient extends HttpApi {
  async call<T = unknown>(id: EndpointId, options: CallOptions = {}): Promise<T> {
    const endpoint = endpointOf(id);
    if (endpoint.method === "GET" && options.body !== undefined) {
      throw new ZentaoError(`GET 端点 ${id} 不接受 body`, { kind: "config" });
    }
    if (endpoint.multipart) {
      throw new ZentaoError(`端点 ${id} 需要 multipart 上传，请用 uploadFile。`, {
        kind: "config",
      });
    }
    const path = resolvePath(endpoint, options.pathParams);
    const apiVersion = endpoint.apiVersion === "v1" ? "v1" : undefined;
    if (endpoint.binary) {
      return this.request<T>(endpoint.method, path, {
        query: options.query,
        responseType: "binary",
        apiVersion,
      });
    }
    return this.request<T>(endpoint.method, path, {
      query: options.query,
      body: options.body,
      apiVersion,
    });
  }

  async callAll<T extends Raw>(
    id: EndpointId,
    options: CallAllOptions = {},
  ): Promise<PagedResult<T>> {
    const endpoint = endpointOf(id);
    if (endpoint.method !== "GET") {
      throw new ZentaoError(`端点 ${id} 不是 GET 列表接口`, { kind: "config" });
    }
    if (!endpoint.collectionKey) {
      throw new ZentaoError(`端点 ${id} 没有可翻页的集合字段`, { kind: "config" });
    }
    const path = resolvePath(endpoint, options.pathParams);
    if (endpoint.apiVersion === "v1") {
      return this.getAllV1<T>(path, endpoint.collectionKey, options);
    }
    return this.getAll<T>(path, endpoint.collectionKey, {
      query: options.query,
      pageSize: options.pageSize,
      maxPages: options.maxPages,
      maxItems: options.maxItems,
    });
  }

  private async getAllV1<T extends Raw>(
    path: string,
    key: string,
    options: CallAllOptions,
  ): Promise<PagedResult<T>> {
    const pageSize = Math.min(Math.max(options.pageSize ?? 100, 1), 1000);
    const maxPages = Math.max(options.maxPages ?? 50, 1);
    const maxItems = Math.max(options.maxItems ?? 5000, 1);
    const items: T[] = [];
    let total: number | undefined;
    let truncated = false;
    let pages = 0;

    for (let page = 1; page <= maxPages; page += 1) {
      const body = await this.callV1<Record<string, unknown>>("GET", path, {
        query: { ...options.query, page, limit: pageSize } as Record<string, QueryValue>,
      });
      pages = page;
      const batch = body[key];
      if (!Array.isArray(batch)) {
        throw new ZentaoError(`接口响应缺少数组字段 "${key}"`, { kind: "api", detail: body });
      }
      for (const item of batch) {
        items.push(item as T);
        if (items.length >= maxItems) {
          truncated = true;
          break;
        }
      }
      const recTotal = typeof body.total === "number" ? body.total : undefined;
      if (recTotal !== undefined) total = recTotal;
      if (truncated) break;
      if (total !== undefined && items.length >= total) break;
      if (batch.length < pageSize) break;
    }

    if (total !== undefined && items.length < total && pages >= maxPages) truncated = true;
    return { items, total: total ?? items.length, truncated, pages };
  }

  async callV1<T = unknown>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    options: { query?: Record<string, QueryValue>; body?: unknown } = {},
  ): Promise<T> {
    return this.request<T>(method, path, { ...options, apiVersion: "v1" });
  }

  async uploadFile(input: UploadFileInput): Promise<unknown> {
    const form = new FormData();
    const blob =
      input.bytes instanceof Blob
        ? input.bytes
        : new Blob([input.bytes], { type: input.contentType ?? "application/octet-stream" });
    form.set("file", blob, input.filename);
    form.set("objectType", input.objectType);
    form.set("objectID", String(input.objectID));
    return this.request("POST", "/files", { body: form });
  }

  async downloadFile(fileID: number | string): Promise<BinaryResponse> {
    const id = encodeURIComponent(String(fileID));
    const attempts: Array<{ path: string; apiVersion?: "v1" | "v2" }> = [
      { path: `/files/${id}/read` },
      { path: `/files/${id}` },
      { path: `/files/${id}`, apiVersion: "v1" },
    ];
    let lastError: unknown;
    for (const attempt of attempts) {
      try {
        return await this.request<BinaryResponse>("GET", attempt.path, {
          apiVersion: attempt.apiVersion,
          responseType: "binary",
        });
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError instanceof ZentaoError) throw lastError;
    throw new ZentaoError(`无法下载附件 ${fileID}`, { kind: "api", detail: lastError });
  }

  async getFileMeta(fileID: number | string): Promise<unknown> {
    const id = encodeURIComponent(String(fileID));
    try {
      return await this.request("GET", `/files/${id}`);
    } catch (error) {
      if (error instanceof ZentaoError && (error.status === 404 || error.kind === "http")) {
        return this.callV1("GET", `/files/${id}`);
      }
      throw error;
    }
  }
}

function endpointOf(id: string): EndpointSpec {
  const endpoint = ENDPOINT_BY_ID[id];
  if (!endpoint) {
    throw new ZentaoError(`未知端点：${id}`, { kind: "config" });
  }
  return endpoint;
}

export function resolvePath(
  endpoint: EndpointSpec,
  pathParams: Record<string, string | number> = {},
): string {
  let path = endpoint.path;
  for (const name of endpoint.pathParams) {
    const value = pathParams[name];
    if (value === undefined || value === "") {
      throw new ZentaoError(
        `缺少路径参数 "${name}"；端点 ${endpoint.id} 需要：${endpoint.pathParams.join(", ")}`,
        { kind: "config" },
      );
    }
    path = path.split(`{${name}}`).join(encodeURIComponent(String(value)));
  }

  const extra = Object.keys(pathParams).filter((name) => !endpoint.pathParams.includes(name));
  if (extra.length > 0) {
    throw new ZentaoError(`未知路径参数：${extra.join(", ")}（端点 ${endpoint.id}）`, {
      kind: "config",
    });
  }

  return path;
}
