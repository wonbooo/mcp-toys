import { Decimal } from "decimal.js";
import { parse as parseJson } from "lossless-json";
import { InputError, mask, sensitive } from "mcp-toys-operations";
import { z } from "zod";

export const comparison = {
  ignoreFields: z.array(z.string().min(1).max(256)).max(64).optional(),
  arrayKey: z.string().min(1).max(80).optional(),
  tolerance: z
    .string()
    .regex(/^\d{1,60}(?:\.\d{1,60})?$/)
    .optional(),
};
interface Options {
  ignoreFields?: string[];
  arrayKey?: string;
  tolerance?: string;
}
const Exact = Decimal.clone({ precision: 1024 });
export function parse(text: string): unknown {
  try {
    return parseJson(text, null, (raw: string) => {
      if (raw.length > 500 || !/^-?\d+(?:\.\d+)?(?:e[+-]?\d{1,3})?$/i.test(raw))
        throw new InputError("数值超出精确比较范围。");
      const n = new Exact(raw);
      return Number.isSafeInteger(Number(raw)) && n.eq(Number(raw)) ? Number(raw) : n;
    });
  } catch (e) {
    if (e instanceof InputError) throw e;
    return text;
  }
}
export function safe(value: unknown): unknown {
  if (typeof value === "string") return mask(value);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return { bytes: value.byteLength };
  if (typeof value === "bigint" || Decimal.isDecimal(value)) return String(value);
  if (Array.isArray(value)) return value.map(safe);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [mask(k), sensitive(k) ? "[已隐藏]" : safe(v)]),
    );
  return value;
}
function numeric(x: unknown) {
  return typeof x === "bigint" || typeof x === "number" || Decimal.isDecimal(x)
    ? new Exact(String(x))
    : undefined;
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  !Decimal.isDecimal(v) &&
  !(v instanceof Uint8Array) &&
  !(v instanceof Date);
export function differences(before: unknown, after: unknown, cap = 80, options: Options = {}) {
  const items: {
    path: string;
    change: string;
    before?: unknown;
    after?: unknown;
    beforeType?: string;
    afterType?: string;
  }[] = [];
  const tolerance = new Exact(options.tolerance ?? 0);
  const ignore = new Set(options.ignoreFields);
  const brief = (v: unknown) => {
    const value = safe(v);
    const s = JSON.stringify(value);
    return s && s.length > 600 ? `${s.slice(0, 600)}…` : value;
  };
  const kind = (v: unknown) =>
    numeric(v)
      ? "number"
      : v === null
        ? "null"
        : v instanceof Uint8Array
          ? "binary"
          : Array.isArray(v)
            ? "array"
            : typeof v;
  let partial = false;
  function index(rows: unknown[], key: string) {
    const map = new Map<string, unknown>();
    for (const r of rows) {
      const id = object(r) && Object.hasOwn(r, key) ? r[key] : null;
      if (typeof id !== "string" && !numeric(id)) return;
      const value = `${kind(id)}=${String(id)}`;
      if (map.has(value)) return;
      map.set(value, r);
    }
    return Object.fromEntries(map);
  }
  function walk(a: unknown, b: unknown, path: string, depth: number, hidden = false) {
    if (Object.is(a, b)) return;
    if (items.length >= cap || depth > 40) {
      partial = true;
      return;
    }
    const x = numeric(a),
      y = numeric(b);
    if (x && y && (x.eq(y) || (!tolerance.isZero() && x.minus(y).abs().lte(tolerance)))) return;
    if (a instanceof Date && b instanceof Date && a.getTime() === b.getTime()) return;
    if (a instanceof Uint8Array && b instanceof Uint8Array && Buffer.compare(a, b) === 0) return;
    if (!hidden && object(a) && object(b) && Array.isArray(a) === Array.isArray(b)) {
      const key = options.arrayKey;
      if (key && Array.isArray(a) && Array.isArray(b)) {
        if (sensitive(key)) throw new InputError("不能用敏感字段对齐数组。");
        const l = index(a, key),
          r = index(b, key);
        if (!l || !r) {
          partial = true;
          return;
        }
        walk(l, r, path, depth + 1);
        return;
      }
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (partial) break;
        const p = `${path}/${mask(k).replaceAll("~", "~0").replaceAll("/", "~1")}`;
        if (ignore.has(k) || ignore.has(p)) continue;
        const get = (o: object) =>
          Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined;
        walk(get(a), get(b), p, depth + 1, sensitive(k));
      }
      return;
    }
    if (hidden && object(a) && object(b) && Bun.deepEquals(a, b)) return;
    items.push({
      path,
      change: a === undefined ? "added" : b === undefined ? "removed" : "changed",
      before: hidden ? "[已隐藏]" : brief(a),
      after: hidden ? "[已隐藏]" : brief(b),
      beforeType: kind(a),
      afterType: kind(b),
    });
  }
  walk(before, after, "", 0);
  return { items, partial, equal: items.length ? false : partial ? null : true };
}
