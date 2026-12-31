import { RedisClient } from "bun";
import {
  comparison,
  differences,
  options,
  parse,
  required,
  safe,
  server,
  tool,
} from "mcp-toys-kit";
import { InputError } from "mcp-toys-operations";
import { z } from "zod";

const key = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[^\p{Cc}]+$/u);
export function allow(k: string, prefixes: string[]) {
  if (
    !prefixes.some((prefix) => prefix && k.startsWith(prefix)) ||
    /password|passwd|token|secret|session|credential|cookie/i.test(k)
  )
    throw new InputError("不允许查看该缓存键。");
}
type Send = (cmd: string, args: string[]) => Promise<unknown>;
async function connection<T>(keys: string[], run: (send: Send) => Promise<T>) {
  for (const k of keys) allow(k, options("REDIS_PREFIXES"));
  const url = required("REDIS_URL");
  if (!/^rediss?:\/\//.test(url)) throw new InputError("Redis 连接配置无效。");
  const client = new RedisClient(url, {
    connectionTimeout: 4000,
    idleTimeout: 8000,
    autoReconnect: false,
  });
  try {
    await client.connect();
    return await run((command, args) => client.send(command, args));
  } finally {
    client.close();
  }
}
export async function info(send: Send, k: string) {
  const type = String(await send("TYPE", [k]));
  const ttl = Number(await send("PTTL", [k]));
  return {
    key: k,
    type,
    ttlMs: ttl,
    expiry: ttl === -2 ? "missing" : ttl === -1 ? "persistent" : "expiring",
  };
}
async function raw(send: Send, k: string, fields: string[], withScores: boolean) {
  const meta = await info(send, k);
  if (meta.type === "none" || meta.ttlMs === -2)
    return { ...meta, missing: true, partial: true, data: undefined };
  let data: unknown,
    partial = false;
  if (meta.type === "string") {
    const length = Number(await send("STRLEN", [k]));
    if (length > 32768) throw new InputError("缓存值超过 32 KiB，不返回截断内容。");
    const value = await send("GETRANGE", [k, "0", "32767"]);
    if (typeof value !== "string" || Buffer.byteLength(value) !== length)
      throw new InputError("缓存已变化或为二进制数据。");
    data = parse(value);
  } else if (meta.type === "hash") {
    if (!fields.length) throw new InputError("读取 hash 请指定 fields。");
    const values = await send("HMGET", [k, ...fields]);
    if (!Array.isArray(values)) throw new InputError("无法解析 hash。");
    data = Object.fromEntries(
      fields.map((f, i) => [f, typeof values[i] === "string" ? parse(values[i]) : values[i]]),
    );
  } else if (meta.type === "list" || meta.type === "zset") {
    const values = await send(meta.type === "list" ? "LRANGE" : "ZRANGE", [
      k,
      "0",
      "20",
      ...(meta.type === "zset" && withScores ? ["WITHSCORES"] : []),
    ]);
    if (!Array.isArray(values)) throw new InputError("无法解析集合。");
    if (meta.type === "zset" && withScores) {
      if (values.length % 2 !== 0) throw new InputError("集合分值不完整。");
      partial = values.length > 40;
      data = Array.from({ length: Math.min(20, values.length / 2) }, (_, i) => ({
        member: parse(String(values[i * 2])),
        score: parse(String(values[i * 2 + 1])),
      }));
    } else {
      partial = values.length > 20;
      data = values.slice(0, 20).map((v) => (typeof v === "string" ? parse(v) : v));
    }
  } else throw new InputError("内容读取支持 string、hash、list、zset，其他类型请只查询元数据。");
  if (JSON.stringify(data).length > 64000) throw new InputError("结果过大。");
  if ((await send("TYPE", [k])) !== meta.type) throw new InputError("缓存已过期或类型发生改变。");
  return { ...meta, data, partial, missing: false };
}
export async function sample(send: Send, k: string, fields: string[], withScores = false) {
  const row = await raw(send, k, fields, withScores);
  return { ...row, data: safe(row.data) };
}
export function createServer() {
  const mcp = server("redis-inspect-mcp");
  const fields = z.array(z.string().min(1).max(128)).max(20).default([]);
  tool(
    mcp,
    "redis_scope",
    "列出允许访问的业务前缀。可选连接检查只发送 PING。",
    { checkConnection: z.boolean().default(false) },
    async (a) => ({
      prefixes: options("REDIS_PREFIXES"),
      connected: a.checkConnection
        ? await connection([], async (send) => (await send("PING", [])) === "PONG")
        : undefined,
    }),
  );
  tool(
    mcp,
    "redis_meta",
    "查看键类型与毫秒 TTL。",
    { key },
    (a) => connection([a.key], (send) => info(send, a.key)),
    "remote",
  );
  tool(
    mcp,
    "redis_read",
    "按键读取 JSON 或文本。hash 须指定字段，list/zset 最多前 20 项。",
    { key, fields, withScores: z.boolean().default(false) },
    (a) => connection([a.key], (send) => sample(send, a.key, a.fields, a.withScores)),
    "remote",
  );
  tool(
    mcp,
    "redis_compare",
    "比较两条缓存可见内容及类型，TTL 单列。采样不完整时不判定相等。",
    { key, other: key, fields, withScores: z.boolean().default(true), ...comparison },
    (a) =>
      connection([a.key, a.other], async (send) => {
        const left = await raw(send, a.key, a.fields, a.withScores),
          right = await raw(send, a.other, a.fields, a.withScores);
        const result = differences(
          { type: left.type, data: left.data },
          { type: right.type, data: right.data },
          80,
          a,
        );
        const partial = !!(
          left.partial ||
          right.partial ||
          left.missing ||
          right.missing ||
          result.partial
        );
        return {
          ...result,
          partial,
          equal: partial ? null : result.equal,
          left: { type: left.type, ttlMs: left.ttlMs },
          right: { type: right.type, ttlMs: right.ttlMs },
        };
      }),
    "remote",
  );
  return mcp;
}
