import { ENDPOINT_BY_ID, type EndpointId, type EndpointSpec } from "./endpoints.generated.ts";
import { HttpApi, type PagedResult, type QueryValue, ZentaoError } from "./http.ts";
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

export class ZentaoClient extends HttpApi {
  async call<T = unknown>(id: EndpointId, options: CallOptions = {}): Promise<T> {
    const endpoint = ENDPOINT_BY_ID[id];
    if (!endpoint) {
      throw new ZentaoError(`未知端点：${id}`, { kind: "config" });
    }
    if (endpoint.method === "GET" && options.body !== undefined) {
      throw new ZentaoError(`GET 端点 ${id} 不接受 body`, { kind: "config" });
    }
    const path = resolvePath(endpoint, options.pathParams);
    return this.request<T>(endpoint.method, path, {
      query: options.query,
      body: options.body,
    });
  }

  async callAll<T extends Raw>(
    id: EndpointId,
    options: CallAllOptions = {},
  ): Promise<PagedResult<T>> {
    const endpoint = ENDPOINT_BY_ID[id];
    if (!endpoint) {
      throw new ZentaoError(`未知端点：${id}`, { kind: "config" });
    }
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
