import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { failureResult, InputError, readResult, successResult } from "mcp-toys-operations";
import { z } from "zod";

export const paging = {
  page: z.int().min(1).max(10000).default(1),
  limit: z.int().min(1).max(50).default(20),
};
export const short = z.string().trim().min(1).max(256);
export function server(name: string) {
  return new McpServer({ name, version: "0.1.0" });
}
export function tool<S extends z.ZodRawShape>(
  mcp: McpServer,
  name: string,
  description: string,
  inputSchema: S,
  run: (args: z.output<z.ZodObject<S>>, signal: AbortSignal) => unknown,
  mode: "local" | "remote" | "write" = "local",
) {
  const write = mode === "write";
  mcp.registerTool(
    name,
    {
      description,
      inputSchema: z.object(inputSchema),
      annotations: {
        readOnlyHint: !write,
        destructiveHint: false,
        idempotentHint: !write,
        openWorldHint: mode === "remote",
      },
    },
    async (...[args, extra]: unknown[]) => {
      const signal = (extra as { signal?: AbortSignal })?.signal ?? new AbortController().signal;
      const invoke = () => context.run(signal, () => run(args as z.output<z.ZodObject<S>>, signal));
      if (!write) return readResult(invoke);
      try {
        return successResult(await invoke());
      } catch (e) {
        return e instanceof InputError
          ? failureResult(e.message, undefined)
          : failureResult("请求结果未知，请先检查桌宠状态再重试。", { kind: "network" });
      }
    },
  );
}
export function required(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new InputError(`请配置 ${key}。`);
  return value;
}
export function options(key: string) {
  return [
    ...new Set(
      required(key)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}
export function configured(key: string): Record<string, string> {
  try {
    const data: unknown = JSON.parse(required(key));
    if (
      data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      Object.entries(data).every(
        ([k, v]) => k.length > 0 && typeof v === "string" && v.trim().length > 0,
      )
    )
      return data as Record<string, string>;
  } catch {}
  throw new InputError(`请将 ${key} 配置为名称到字符串的 JSON 对象。`);
}
export { mask } from "mcp-toys-operations";
export { comparison, differences, parse, safe } from "./compare";
export function endpoint(base: string, path: string) {
  let host: URL;
  try {
    host = new URL(base);
  } catch {
    throw new InputError("服务地址无效。");
  }
  if (
    !["http:", "https:"].includes(host.protocol) ||
    host.username ||
    host.password ||
    host.search ||
    host.hash
  )
    throw new InputError("服务地址不能携带凭据、查询或片段。");
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    /[\\?#\p{Cc}]/u.test(path) ||
    path.split("/").some((p) => p === "." || p === "..")
  )
    throw new InputError("请求路径无效。");
  const prefix = `${host.pathname.replace(/\/+$/, "")}/`;
  const target = new URL(prefix + path.slice(1), host.origin);
  if (target.origin !== host.origin || !target.pathname.startsWith(prefix))
    throw new InputError("请求超出授权范围。");
  return target;
}

import { AsyncLocalStorage } from "node:async_hooks";

const context = new AsyncLocalStorage<AbortSignal>();
export function requestSignal(timeout = 10000, signal?: AbortSignal | null) {
  return AbortSignal.any([
    AbortSignal.timeout(timeout),
    ...[signal, context.getStore()].filter((s): s is AbortSignal => !!s),
  ]);
}
export async function http(url: URL, init: RequestInit = {}, max = 2_000_000) {
  const res = await fetch(url, {
    ...init,
    redirect: "error",
    signal: requestSignal(10000, init.signal),
  });
  const reader = res.body?.getReader();
  let body = "";
  if (reader) {
    const decoder = new TextDecoder();
    let bytes = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > max) throw new InputError("响应超过上限，请缩小查询范围。");
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  return { status: res.status, ok: res.ok, body };
}
