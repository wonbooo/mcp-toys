import { FeishuError } from "./errors.ts";
import { asString, isRecord, type Raw } from "./util.ts";

const prefix = "mcp-page-v1.";
function readCursor(token?: string) {
  if (!token?.startsWith(prefix)) return { token, offset: 0, size: 0 };
  try {
    const [base, offset, size] = JSON.parse(decodeURIComponent(token.slice(prefix.length)));
    if (
      (base === null || typeof base === "string") &&
      Number.isSafeInteger(offset) &&
      offset > 0 &&
      Number.isSafeInteger(size) &&
      size >= 1 &&
      size <= 500
    )
      return { token: base ?? undefined, offset: Number(offset), size: Number(size) };
  } catch {}
  throw new FeishuError("续页令牌无效，请从头查询。", { kind: "config" });
}
export async function collectPages<T>(options: {
  limit: number;
  pageSize: number;
  pageToken?: string;
  maxPages?: number;
  key?: string;
  tokenKey?: string;
  map: (raw: unknown) => T;
  load: (size: number, token?: string) => Promise<Raw>;
}) {
  const cursor = readCursor(options.pageToken);
  let token: string | undefined = cursor.token;
  let offset = cursor.offset;
  const items: T[] = [];
  const seen = new Set<string>();
  let pages = 0;
  for (; pages < (options.maxPages ?? 20); ) {
    const size = offset
      ? Math.min(cursor.size, options.pageSize)
      : Math.min(options.pageSize, options.limit - items.length);
    if (token) seen.add(token);
    const data = await options.load(size, token);
    pages++;
    const list = data[options.key ?? "items"];
    if (!Array.isArray(list) || offset > list.length)
      throw new FeishuError("分页响应不完整或游标过期，请重新查询。", { kind: "api" });
    const stop = Math.min(offset + options.limit - items.length, list.length);
    for (let i = offset; i < stop; i++) items.push(options.map(list[i]));
    if (stop < list.length)
      return {
        items,
        pages,
        truncated: true,
        nextPageToken: prefix + encodeURIComponent(JSON.stringify([token ?? null, stop, size])),
      };
    if (data.has_more !== true) return { items, pages, truncated: false, nextPageToken: undefined };
    const next = asString(data[options.tokenKey ?? "page_token"]);
    if (!next || seen.has(next))
      throw new FeishuError("服务返回重复或缺失的续页令牌，查询未完成。", { kind: "api" });
    token = next;
    offset = 0;
    if (items.length === options.limit) break;
  }
  return { items, pages, truncated: true, nextPageToken: token };
}
export function recordItem(v: unknown) {
  if (!isRecord(v)) throw new FeishuError("列表包含无效记录", { kind: "api" });
  return v;
}
