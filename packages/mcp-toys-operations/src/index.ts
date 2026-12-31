import { createHash, randomUUID } from "node:crypto";
export interface Confirmation {
  confirm?: boolean;
  previewId?: string;
}
function canonical(key: string, value: unknown): unknown {
  if (key === "__proto__") throw new Error("无效字段");
  if (value && typeof value === "object" && !Array.isArray(value))
    return Object.fromEntries(
      Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  return value;
}

import { mask } from "./privacy";

export { mask, redact, sensitive } from "./privacy";
export class Previews {
  private readonly entries = new Map<string, { fingerprint: string; expiresAt: number }>();
  constructor(private readonly ttl = 300000) {}
  check(args: Confirmation, operation: string, actor: string, params: unknown, expected?: unknown) {
    const now = Date.now();
    for (const [id, item] of this.entries) if (item.expiresAt <= now) this.entries.delete(id);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({ operation, actor, params, expected }, canonical))
      .digest("hex");
    if (args.confirm !== true) {
      if (this.entries.size >= 256) this.entries.delete(this.entries.keys().next().value ?? "");
      const previewId = randomUUID(),
        expiresAt = now + this.ttl;
      this.entries.set(previewId, { fingerprint, expiresAt });
      return {
        dryRun: true as const,
        previewId,
        expiresAt,
        actor,
        hint: "核对预览后，在当前连接内携带相同参数、previewId 和 confirm=true 执行。",
      };
    }
    const id = args.previewId;
    if (!id || this.entries.get(id)?.fingerprint !== fingerprint)
      throw new Error("预览缺失、过期、已使用或目标已变化。请重新预览后携带 previewId 确认。");
    this.entries.delete(id);
    return null;
  }
}
export function successResult(value: unknown, options: { readOnly?: boolean } = {}) {
  const result =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : { data: value };
  const state =
    result.status === "unknown"
      ? "unknown"
      : result.status === "failed"
        ? "failed"
        : result.dryRun
          ? "preview"
          : result.appendError ||
              result.attendeeError ||
              result.mappingIncomplete ||
              result.partial ||
              result.scopeComplete === false ||
              result.needsReview ||
              result.status === "partial"
            ? "partial"
            : !options.readOnly &&
                (result.ticket || (result.taskId && (result.fileToken || result.operationId)))
              ? "pending"
              : "success";
  const text = JSON.stringify(value, null, 2) ?? "null";
  if (text.length > 500000)
    return {
      content: [
        {
          type: "text" as const,
          text: "结果过大，请缩小查询范围或分页。写操作请先核对，勿重复执行。",
        },
      ],
      structuredContent: { operationStatus: "partial", omitted: true, traceId: randomUUID() },
    };
  const compact = process.env.MCP_RESULT_MODE === "compact" && !result.dryRun;
  const items = Array.isArray(result.items) ? result.items : undefined;
  const note = [
    state,
    items ? `本页 ${items.length} 条` : "",
    result.scopeComplete === false ? "扫描范围不完整" : "",
    result.nextPage ||
    result.nextPageToken ||
    result.nextOffset != null ||
    result.nextCursor != null ||
    result.hasMore
      ? "可继续查询"
      : "",
    result.operationId ? `操作 ${result.operationId}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    content: [{ type: "text" as const, text: compact && items ? note : text }],
    structuredContent: {
      ...result,
      ...(items
        ? {
            pagination: {
              page: result.page,
              limit: result.limit,
              hasMore:
                result.hasMore ??
                result.hasNext ??
                (result.nextPage != null ||
                  result.nextPageToken != null ||
                  result.nextCursor != null ||
                  result.nextOffset != null),
              nextPage: result.nextPage,
              cursor: result.nextCursor ?? result.nextPageToken,
              offset: result.nextOffset,
              total: result.total,
            },
          }
        : {}),
      operationStatus: state,
      traceId: result.traceId ?? randomUUID(),
      summary: result.summary ?? note,
      operationSummary: note,
    },
  };
}
export function failureResult(message: string, error: unknown) {
  const err = error as { kind?: string; status?: number; logId?: string } | undefined;
  message = mask(message);
  const unknown =
    err?.kind === "network" || (err?.status ?? 0) >= 500 || message.includes("结果未知");
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
    structuredContent: {
      operationStatus: unknown ? "unknown" : "failed",
      kind: err?.kind ?? "validation",
      statusCode: err?.status,
      traceId: err?.logId ?? randomUUID(),
      hint: unknown ? "先核对目标状态，避免重复写入" : message,
    },
  };
}

/** 只将明确允许展示的业务错误发送给宿主，避免传出本机路径、凭据和底层响应。 */
export class InputError extends Error {}
export async function readResult(run: () => unknown) {
  try {
    return successResult(await run(), { readOnly: true });
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError"))
      return failureResult("读取已取消或超时。", { kind: "cancelled" });
    return failureResult(
      error instanceof InputError
        ? error.message
        : "读取失败，请检查服务配置、访问范围及输入格式。",
      undefined,
    );
  }
}

export function pageOf<T>(rows: readonly T[], page: number, limit: number) {
  const start = (page - 1) * limit;
  const items = rows.slice(start, start + limit);
  return {
    items,
    total: rows.length,
    page,
    limit,
    hasMore: start + items.length < rows.length,
    nextPage: start + items.length < rows.length ? page + 1 : undefined,
  };
}
