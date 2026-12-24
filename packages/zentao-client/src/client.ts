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
    if (endpoint.binary) {
      return this.request<T>(endpoint.method, path, {
        query: options.query,
        responseType: "binary",
      });
    }
    return this.request<T>(endpoint.method, path, {
      query: options.query,
      body: options.body,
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
    return this.getAll<T>(path, endpoint.collectionKey, {
      query: options.query,
      pageSize: options.pageSize,
      maxPages: options.maxPages,
      maxItems: options.maxItems,
    });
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
