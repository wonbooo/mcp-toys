import { FeishuError } from "./errors.ts";

const TOKEN_SEGMENTS = new Set(["docx", "docs", "wiki", "sheets", "base", "mindnotes", "slides"]);

/** 从飞书链接里取出路径 token；传入裸 token 时原样返回。 */
export function extractToken(input: string): string {
  const value = input.trim();
  if (!value) {
    throw new FeishuError("token 不能为空。", { kind: "config" });
  }
  if (!/^https?:\/\//i.test(value)) return value;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new FeishuError(`无法解析飞书链接：${value}`, { kind: "config" });
  }

  const segments = url.pathname.split("/").filter(Boolean);
  const index = segments.findIndex((segment) => TOKEN_SEGMENTS.has(segment.toLowerCase()));
  const token = index >= 0 ? segments[index + 1] : segments[segments.length - 1];
  if (!token) {
    throw new FeishuError(`无法从链接中解析 token：${value}`, { kind: "config" });
  }
  return token;
}

/** 从飞书链接的 query 里取参数，例如多维表格链接里的 table=tblxxx。 */
export function extractQueryParam(input: string, key: string): string | undefined {
  if (!/^https?:\/\//i.test(input)) return undefined;
  try {
    return new URL(input).searchParams.get(key) ?? undefined;
  } catch {
    return undefined;
  }
}
