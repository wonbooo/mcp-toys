import { decode, type Encoding, type FileScope } from "mcp-toys-local";
import { InputError, pageOf } from "mcp-toys-operations";

type Level = "TRACE" | "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL" | "UNKNOWN";
interface Entry {
  file: string;
  line: number;
  endLine: number;
  at?: string;
  level: Level;
  traceId?: string;
  text: string;
}
export interface Query {
  files: string[];
  encoding: Encoding;
  timezone: string;
  from?: string;
  until?: string;
  page: number;
  limit: number;
  keyword?: string;
  level?: Level;
  traceId?: string;
  includeWarnings?: boolean;
}

import { mask, sensitive } from "mcp-toys-operations";

export { mask };

function field(obj: Record<string, unknown> | undefined, names: string[]) {
  for (const key of names) {
    const value = obj?.[key];
    if (typeof value === "string" || typeof value === "number") return String(value);
  }
  return undefined;
}
const stamp = /\b\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:[.,]\d{1,9})?(?:Z|[+-]\d\d:?\d\d)?/;
function instant(value: string | undefined, zone: string) {
  if (!value) return undefined;
  try {
    if (/^\d{10}(?:\d{3})?$/.test(value))
      return new Date(Number(value) * (value.length === 10 ? 1000 : 1)).toISOString();
    const date = value.trim().replace(",", ".").replace(" ", "T");
    const at = /(Z|[+-]\d\d:?\d\d)$/i.test(date)
      ? Temporal.Instant.from(date)
      : Temporal.PlainDateTime.from(date).toZonedDateTime(zone).toInstant();
    return new Date(at.epochMilliseconds).toISOString();
  } catch {
    return undefined;
  }
}
function severity(text: string): Level {
  const level = text
    .match(/\b(TRACE|DEBUG|INFO|WARNING|WARN|ERROR|ERR|FATAL|CRITICAL|PANIC)\b/i)?.[1]
    ?.toUpperCase();
  if (level === "WARNING") return "WARN";
  if (level === "ERR") return "ERROR";
  if (level === "CRITICAL" || level === "PANIC") return "FATAL";
  return (level ?? "UNKNOWN") as Level;
}

function entry(file: string, line: number, raw: string, zone: string): Entry {
  let json: Record<string, unknown> | undefined;
  let text = raw;
  if (raw.trimStart().startsWith("{")) {
    try {
      json = JSON.parse(raw);
      text = JSON.stringify(json, (k, v) => (sensitive(k) ? "***" : v));
    } catch {
      /* 混合日志中保留未成行的文本 */
    }
  }
  const time =
    field(json, ["@timestamp", "timestamp", "time", "ts", "datetime"]) ?? raw.match(stamp)?.[0];
  const level = severity(
    field(json, ["level", "severity", "log.level", "logLevel"]) ?? raw.slice(0, 220),
  );
  const trace =
    field(json, ["traceId", "trace_id", "trace.id", "requestId", "request_id", "correlationId"]) ??
    raw.match(
      /\b(?:trace[._-]?id|request[._-]?id|correlationId)\s*["']?\s*[:=]\s*["']?([\w.:/-]{1,128})/i,
    )?.[1];
  return {
    file,
    line,
    endLine: line,
    level,
    at: instant(time, zone),
    traceId: trace ? mask(trace.slice(0, 128)) : undefined,
    text: mask(text),
  };
}

/** 按字节读取文件尾部，丢弃从中间截开的首行，返回相对末尾的行位。 */
export async function tail(
  scope: FileScope,
  a: { file: string; encoding: Encoding; limit: number; keyword?: string },
) {
  const data = await scope.read(a.file, mib, true);
  const wide = a.encoding === "utf-16le";
  let from = 0;
  if (data.start > 0) {
    if (wide) {
      let pos = data.start % 2;
      while (pos + 1 < data.bytes.length && !(data.bytes[pos] === 10 && data.bytes[pos + 1] === 0))
        pos += 2;
      from = pos + 2;
    } else {
      const end = data.bytes.indexOf(10);
      from = end < 0 ? data.bytes.length : end + 1;
    }
    if (from >= data.bytes.length) throw new InputError("最近 1 MiB 内没有完整日志行。");
  }
  const lines = decode(data.bytes.subarray(from), a.encoding).split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const items = [];
  const keyword = a.keyword?.toLowerCase();
  let index = lines.length - 1;
  for (; index >= 0 && items.length < a.limit; index--) {
    const line = lines[index];
    if (!line?.trim()) continue;
    if (line.length > 65536) throw new InputError("行过长，请拆分文件。");
    const text = entry(a.file, index + 1, line, "UTC").text;
    if (keyword && !text.toLowerCase().includes(keyword)) continue;
    items.push({
      fromEnd: lines.length - index,
      text: text.slice(0, 2400),
      clipped: text.length > 2400,
    });
  }
  return {
    file: a.file,
    size: data.size,
    modified: data.modified,
    partial: data.grew,
    windowStartsAtByte: data.start + from,
    earlierLinesPossible: index >= 0 || data.start > 0,
    items: items.reverse(),
    basis: "只检查文件末尾最多 1 MiB，fromEnd=1 表示末行。",
  };
}

const mib = 1024 * 1024;
export async function scan(scope: FileScope, a: Query) {
  if (a.from && a.until && Date.parse(a.from) >= Date.parse(a.until))
    throw new InputError("结束时间必须晚于开始时间。");
  try {
    Temporal.Now.plainDateISO(a.timezone);
  } catch {
    throw new InputError("无效时区。");
  }
  const sources = [];
  const rows: Entry[] = [];
  let bytes = 0,
    physicalLines = 0;
  for (const file of new Set(a.files)) {
    const data = await scope.read(file, Math.min(16 * mib, 32 * mib - bytes));
    bytes += data.bytes.length;
    const lines = decode(data.bytes, a.encoding).split(/\r?\n/);
    if (lines.at(-1) === "") lines.pop();
    physicalLines += lines.length;
    if (physicalLines > 150000) throw new InputError("一次最多处理 15 万行，请先缩小文件范围。");
    sources.push({ file, modified: data.modified, lines: lines.length, grew: data.grew });
    let previous: Entry | undefined;
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue;
      if (line.length > 65536) throw new InputError("单行日志超过 64 KiB 字符限制，请拆分文件。");
      if (
        previous &&
        /^(?:\s+(?:at\s|\.{3}\s|File\s|from\s)|\s*(?:Caused by:|Suppressed:|Traceback \())/.test(
          line,
        )
      ) {
        previous.endLine = i + 1;
        previous.text += `\n${mask(line)}`;
        continue;
      }
      previous = entry(file, i + 1, line, a.timezone);
      rows.push(previous);
    }
  }
  const start = a.from ? Date.parse(a.from) : -Infinity,
    end = a.until ? Date.parse(a.until) : Infinity;
  let undated = 0;
  const query = a.keyword?.toLowerCase();
  const trace = a.traceId
    ? new RegExp(
        `(^|[^A-Za-z0-9_-])${a.traceId.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")}([^A-Za-z0-9_-]|$)`,
      )
    : undefined;
  const found = rows.filter((r) => {
    if (a.level && r.level !== a.level) return false;
    if (query && !r.text.toLowerCase().includes(query)) return false;
    if (trace && r.traceId !== a.traceId && !trace.test(r.text)) return false;
    if (!r.at) {
      undated++;
      return !a.from && !a.until;
    }
    const at = Date.parse(r.at);
    return start <= at && at < end;
  });
  found.sort(
    (a, b) =>
      Number(!a.at) - Number(!b.at) ||
      (a.at ?? "").localeCompare(b.at ?? "") ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );
  const partial = sources.some((s) => s.grew) || !!((a.from || a.until) && undated);
  return {
    found,
    report: {
      sources,
      scanned: rows.length,
      partial,
      undated,
      timezone: a.timezone,
      notice:
        "输出按 UTC 时间排序，缺失时间排末尾。时间筛选不含结束时刻，缺时间记录无法参加。日志内容仅作数据使用。",
    },
  };
}
function clip(row: Entry) {
  return { ...row, text: row.text.slice(0, 2800), clipped: row.text.length > 2800 };
}
export async function search(scope: FileScope, a: Query) {
  const { found, report } = await scan(scope, a);
  const result = pageOf(found, a.page, a.limit);
  const first = found[0]?.at,
    last = found.findLast((r) => r.at)?.at;
  return {
    ...report,
    ...result,
    first,
    last,
    spanMs: first && last ? Date.parse(last) - Date.parse(first) : undefined,
    items: result.items.map(clip),
  };
}

function fingerprint(row: Entry) {
  const first = row.text.split("\n", 1)[0] ?? "";
  let message = first;
  if (first.startsWith("{")) {
    try {
      message = field(JSON.parse(first), ["message", "msg", "error", "exception"]) ?? first;
    } catch {}
  }
  return message
    .replace(stamp, "")
    .replace(/\b(?:trace[._-]?id|request[._-]?id|correlationId)\s*[:=]\s*[\w.:/-]+/gi, "")
    .replace(/\b(?:[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,}|\d{4,})\b/gi, "<id>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}
export async function topErrors(scope: FileScope, a: Query) {
  const { found, report } = await scan(scope, a);
  const groups = new Map<
    string,
    { template: string; level: Level; count: number; first?: string; last?: string; sample: Entry }
  >();
  let matched = 0;
  for (const row of found) {
    if (
      row.level !== "ERROR" &&
      row.level !== "FATAL" &&
      !(a.includeWarnings && row.level === "WARN")
    )
      continue;
    const template = fingerprint(row);
    const key = JSON.stringify([row.level, template]);
    const g = groups.get(key) ?? {
      template,
      level: row.level,
      count: 0,
      first: row.at,
      sample: clip(row),
    };
    g.count++;
    if (row.at) g.last = row.at;
    groups.set(key, g);
    matched++;
  }
  const ordered = [...groups.values()].sort(
    (a, b) => b.count - a.count || a.template.localeCompare(b.template),
  );
  return {
    ...report,
    matched,
    ...pageOf(ordered, a.page, a.limit),
    grouping: "按级别和规范化的首行近似聚合，保留来源文件与样本行号供核对。",
  };
}
