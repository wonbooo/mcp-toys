import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import type { Config, Profile, services } from "./catalog";
import type { Outcome, Step } from "./flows";

const token = location.hash.slice(1) || sessionStorage.getItem("center") || "";
history.replaceState(null, "", location.pathname);
sessionStorage.setItem("center", token);
export type Overview = {
  p: Profile;
  configs: Config[];
  profiles: Profile[];
  services: typeof services;
};
export type Info = {
  tools: Tool[];
  elapsed: number;
  configured: boolean;
  version: { name: string; version: string };
};
export const json = (v: unknown) => JSON.stringify(v, null, 2);
export async function api<T>(op: string, data: object = {}): Promise<T> {
  const r = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ op, ...data }),
  });
  if (!r.ok)
    throw new Error(
      r.status === 403
        ? "请使用本次启动时输出的本机链接"
        : "操作未完成。请核对参数、配置版本和系统凭据库。变更地址或账号后，请重新填写或删除原有凭据。",
    );
  return r.json();
}

import { evidence } from "./results";
export async function invoke(
  o: Overview,
  s: Step,
  readOnly: boolean,
  signal?: AbortSignal,
): Promise<Outcome> {
  const c = o.configs.find((c) => c.id === s.id);
  if (!c?.revision) return { status: "failed", summary: "请先保存连接配置", data: null };
  const job = crypto.randomUUID();
  const cancel = () => void api("cancel", { job }).catch(() => {});
  signal?.throwIfAborted();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const result = await api<CallToolResult>("call", {
      ...s,
      p: o.p,
      revision: c.revision,
      readOnly,
      job,
    });
    const data = result.structuredContent ?? {};
    const message = result.content.find((c) => c.type === "text")?.text;
    return {
      status: String(data.operationStatus ?? (result.isError ? "failed" : "success")),
      summary: result.isError
        ? String(message)
        : readOnly
          ? evidence(s.tool, data)
          : String(data.operationSummary ?? "操作已返回"),
      data: result.isError ? { ...data, message } : data,
    };
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}
export function download(value: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([json(value)], { type: "application/json" }));
  a.download = "mcp.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
