import { stripVTControlCharacters } from "node:util";
import { mask, requestSignal } from "mcp-toys-kit";
import { InputError } from "mcp-toys-operations";

export async function logTail(
  url: URL,
  headers: Record<string, string>,
  count: number,
  limit = 384000,
) {
  const res = await fetch(url, { headers, redirect: "error", signal: requestSignal(25000) });
  if (!res.ok) {
    await res.body?.cancel();
    throw new InputError(`CI 读取失败，HTTP ${res.status}`);
  }
  const reader = res.body?.getReader();
  let bytes = 0,
    total = 0,
    tail = "",
    clipped = false,
    endsWithBreak = false;
  const decoder = new TextDecoder();
  try {
    while (reader) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 128000000) throw new InputError("构建日志超过 128 MB，请先按任务缩小范围。");
      const chunk = decoder.decode(value, { stream: true });
      total += chunk.split("\n").length - 1;
      if (chunk) endsWithBreak = chunk.endsWith("\n");
      tail += chunk;
      if (tail.length > limit) {
        clipped = true;
        tail = tail.slice(-limit);
      }
    }
    tail += decoder.decode();
  } finally {
    await reader?.cancel().catch(() => {});
  }
  if (bytes && !endsWithBreak) total++;
  if (clipped) {
    const start = tail.indexOf("\n");
    tail = start === -1 ? "" : tail.slice(start + 1);
  }
  const cleaned = mask(stripVTControlCharacters(tail)).replace(/\r?\n$/, "");
  const lines = cleaned ? cleaned.split(/\r?\n/).slice(-count) : [];
  return {
    total,
    bytes,
    partial: clipped || total > lines.length || lines.some((s) => s.length > 1400),
    items: lines.map((s, i) => ({
      line: total - lines.length + 1 + i,
      failure: /error|fail|exception|fatal|失败/i.test(s),
      text: s.slice(0, 1400),
    })),
  };
}
