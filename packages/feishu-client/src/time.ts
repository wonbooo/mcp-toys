import { FeishuError } from "./errors.ts";

/**
 * 接受 ISO 时间、epoch 秒或 epoch 毫秒，统一返回毫秒。
 * 数字/纯数字字符串按位数判断：10 位及以下视为秒，否则视为毫秒。
 */
export function parseInstant(value: string | number, timezone?: string): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new FeishuError(`时间不是有效数字：${value}`, { kind: "config" });
    }
    return normalizeNumeric(value);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new FeishuError("时间不能为空。", { kind: "config" });
  }
  if (/^\d+$/.test(trimmed)) {
    return normalizeNumeric(Number.parseInt(trimmed, 10));
  }

  try {
    if (!timezone) {
      const parsed = Date.parse(trimmed);
      if (Number.isFinite(parsed)) return parsed;
    } else {
      const iso = trimmed.replace(" ", "T");
      if (/(?:Z|[+-]\d\d:?\d\d)$/i.test(iso)) return Temporal.Instant.from(iso).epochMilliseconds;
      return Temporal.PlainDateTime.from(iso).toZonedDateTime(timezone, {
        disambiguation: "reject",
      }).epochMilliseconds;
    }
  } catch {}
  throw new FeishuError("时间或时区无效，夏令时跳变或重复的时刻请提供明确偏移。", {
    kind: "config",
  });
}

export function toEpochSeconds(
  value: string | number | undefined,
  fallback?: number,
  timezone?: string,
): number {
  if (value === undefined) {
    if (fallback === undefined) {
      throw new FeishuError("缺少时间。", { kind: "config" });
    }
    return fallback;
  }
  return Math.floor(parseInstant(value, timezone) / 1000);
}

export function toEpochMillis(value: string | number | undefined, fallback?: number): number {
  if (value === undefined) {
    if (fallback === undefined) {
      throw new FeishuError("缺少时间。", { kind: "config" });
    }
    return fallback;
  }
  return Math.floor(parseInstant(value));
}

export function toRfc3339(value: string | number): string {
  return new Date(parseInstant(value)).toISOString();
}

export function formatTimestamp(value: string | number | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  try {
    return new Date(parseInstant(value)).toISOString();
  } catch {
    return String(value);
  }
}

function normalizeNumeric(value: number): number {
  return Math.abs(value) < 100_000_000_000 ? value * 1000 : value;
}
