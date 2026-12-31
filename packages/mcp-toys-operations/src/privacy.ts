const secret =
  /token|credential|password|passwd|secret|^pwd$|api[_-]?key|cookie|authorization|private[_-]?key|^session(?:id)?$|^signature$/i;
function businessFields() {
  return (process.env.MCP_REDACT_FIELDS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0 && s.length < 80)
    .slice(0, 64);
}
export function sensitive(key: string) {
  return secret.test(key) || businessFields().includes(key.toLowerCase());
}
export function mask(text: string) {
  let result = text
    .replace(
      /-----BEGIN [^\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\r\n]*PRIVATE KEY-----|$)/gi,
      "[私钥已隐藏]",
    )
    .replace(
      /((?:set-cookie|cookie|authorization)["']?[ \t]*[:=][ \t]*)[^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*/gi,
      "$1***",
    )
    .replace(/\b(Bearer|Basic)\s+[^\s,;"'}]+/gi, "$1 ***")
    .replace(/(\b[a-zA-Z][\w+.-]{0,24}:\/\/)[^/\s@]+@/g, "$1***@")
    .replace(
      /((?:[\w-]{0,72}(?:passw(?:or)?d|secret|token|api[_-]?key|credential|private[_-]?key)|signature|session(?:id)?|pwd)["']?\s*[:=]\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s&,;}]+)/gi,
      "$1***",
    )
    .replace(/\b1[3-9]\d{9}\b/g, "[手机]")
    .replace(/[a-z0-9._%+-]{1,80}@[a-z0-9.-]+\.[a-z]{2,}/gi, "[邮箱]");
  for (const name of businessFields())
    result = result.replace(
      new RegExp(`(${RegExp.escape(name)}["']?\\s*[:=]\\s*)[^\\r\\n]*`, "gi"),
      "$1***",
    );
  return result;
}
export function redact<T>(input: T): T {
  if (input === undefined) return input;
  return JSON.parse(
    JSON.stringify(input, (k, v) =>
      sensitive(k)
        ? "[已隐藏]"
        : typeof v === "string"
          ? mask(v)
          : typeof v === "bigint"
            ? String(v)
            : v,
    ),
  );
}
