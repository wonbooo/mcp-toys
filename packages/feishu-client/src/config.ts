import { homedir } from "node:os";
import { join } from "node:path";
import { FeishuError } from "./errors.ts";

export type FeishuTokenMode = "auto" | "user" | "tenant";

export interface FeishuClientConfig {
  /** OpenAPI 根地址，默认 https://open.feishu.cn */
  baseUrl: string;
  /** 租户 Web 地址，用于拼接文档链接，例如 https://example.feishu.cn */
  webUrl?: string;
  appId?: string;
  appSecret?: string;
  /** 静态 user_access_token，优先级高于本地 token 文件；两小时过期。 */
  userAccessToken?: string;
  tokenMode: FeishuTokenMode;
  timeoutMs: number;
  /** user_access_token / refresh_token 的本地存储路径 */
  tokenFile?: string;
  oauthRedirectUri: string;
  oauthScope?: string;
  oauthTokenUrl: string;
  authUrl: string;
}

type Env = Record<string, string | undefined>;

export function loadClientConfig(env: Env = process.env): FeishuClientConfig {
  const baseUrl = normalizeBaseUrl(env.FEISHU_BASE_URL);
  const appId = nonEmpty(env.FEISHU_APP_ID);
  const appSecret = nonEmpty(env.FEISHU_APP_SECRET);
  const userAccessToken = nonEmpty(env.FEISHU_USER_TOKEN);
  const tokenMode = parseTokenMode(env.FEISHU_TOKEN_MODE);

  if (Boolean(appId) !== Boolean(appSecret)) {
    throw new FeishuError("FEISHU_APP_ID 和 FEISHU_APP_SECRET 必须同时配置。", { kind: "config" });
  }
  if (!appId && !userAccessToken) {
    throw new FeishuError(
      "缺少飞书凭证：配置 FEISHU_APP_ID/FEISHU_APP_SECRET，或提供 FEISHU_USER_TOKEN。",
      { kind: "config" },
    );
  }
  if (tokenMode === "tenant" && (!appId || !appSecret)) {
    throw new FeishuError("tokenMode=tenant 需要 FEISHU_APP_ID 和 FEISHU_APP_SECRET。", {
      kind: "config",
    });
  }
  if (tokenMode === "user" && !userAccessToken && (!appId || !appSecret)) {
    throw new FeishuError(
      "tokenMode=user 需要 FEISHU_USER_TOKEN，或 FEISHU_APP_ID/FEISHU_APP_SECRET 以便使用本地登录和刷新。",
      { kind: "config" },
    );
  }

  const oauthRedirectUri =
    nonEmpty(env.FEISHU_OAUTH_REDIRECT_URI) ?? "http://localhost:17341/callback";
  assertHttpUrl(oauthRedirectUri, "FEISHU_OAUTH_REDIRECT_URI");

  const accountsHost = baseUrl.includes("larksuite.com")
    ? "https://accounts.larksuite.com"
    : "https://accounts.feishu.cn";
  const oauthTokenUrl =
    nonEmpty(env.FEISHU_OAUTH_TOKEN_URL) ?? `${baseUrl}/open-apis/authen/v2/oauth/token`;
  const authUrl = nonEmpty(env.FEISHU_AUTH_URL) ?? `${accountsHost}/open-apis/authen/v1/authorize`;
  assertHttpUrl(oauthTokenUrl, "FEISHU_OAUTH_TOKEN_URL");
  assertHttpUrl(authUrl, "FEISHU_AUTH_URL");

  return {
    baseUrl,
    webUrl: nonEmpty(env.FEISHU_WEB_URL)?.replace(/\/+$/, ""),
    appId,
    appSecret,
    userAccessToken,
    tokenMode,
    timeoutMs: clamp(positiveInt(env.FEISHU_TIMEOUT_MS, 30_000), 1_000, 120_000),
    tokenFile: nonEmpty(env.FEISHU_TOKEN_FILE) ?? defaultTokenFile(appId),
    oauthRedirectUri,
    oauthScope: nonEmpty(env.FEISHU_OAUTH_SCOPE),
    oauthTokenUrl,
    authUrl,
  };
}

export function defaultTokenFile(appId: string | undefined): string {
  return join(homedir(), ".config", "mcp-toys", "feishu", `${appId ?? "default"}.json`);
}

function normalizeBaseUrl(value: string | undefined): string {
  const baseUrl = (value ?? "https://open.feishu.cn").trim().replace(/\/+$/, "");
  assertHttpUrl(baseUrl, "FEISHU_BASE_URL");
  return baseUrl;
}

function parseTokenMode(value: string | undefined): FeishuTokenMode {
  const mode = (value ?? "auto").trim().toLowerCase();
  if (mode === "auto" || mode === "user" || mode === "tenant") return mode;
  throw new FeishuError(`FEISHU_TOKEN_MODE 只能是 auto、user 或 tenant，当前值：${value ?? ""}`, {
    kind: "config",
  });
}

function assertHttpUrl(value: string, name: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new FeishuError(`${name} 不是合法的 URL：${value}`, { kind: "config" });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new FeishuError(`${name} 必须以 http:// 或 https:// 开头`, { kind: "config" });
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function positiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
