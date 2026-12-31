import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { FeishuClientConfig } from "./config.ts";
import { FeishuError } from "./errors.ts";
import { asNumber, asString, isRecord, type Raw } from "./util.ts";

export type TokenKind = "user" | "tenant";

export interface TokenInfo {
  token: string;
  kind: TokenKind;
}

export interface StoredUserToken {
  appId?: string;
  accessToken: string;
  /** epoch 毫秒 */
  expiresAt: number;
  refreshToken?: string;
  /** epoch 毫秒 */
  refreshExpiresAt?: number;
  scope?: string;
  userName?: string;
  openId?: string;
  savedAt: number;
}

export class TokenStore {
  private readonly config: FeishuClientConfig;
  private tenant?: { value: string; expiresAt: number };
  private tenantPromise?: Promise<string>;
  private user?: StoredUserToken;
  private userLoadPromise?: Promise<void>;
  private userRefreshPromise?: Promise<string>;

  constructor(config: FeishuClientConfig) {
    this.config = config;
  }

  async getToken(type: "auto" | TokenKind): Promise<TokenInfo> {
    const mode = type === "auto" ? this.config.tokenMode : type;

    if (mode === "tenant") {
      return { token: await this.getTenantToken(), kind: "tenant" };
    }
    if (mode === "user") {
      const token = await this.resolveUserToken(true);
      if (!token) {
        throw new FeishuError(
          "没有可用的 user_access_token。请先在 packages/feishu-client 里运行 `bun run login`。",
          { kind: "auth" },
        );
      }
      return { token, kind: "user" };
    }

    const userToken = await this.resolveUserToken(false);
    if (userToken) return { token: userToken, kind: "user" };
    return { token: await this.getTenantToken(), kind: "tenant" };
  }

  async hasUserToken(): Promise<boolean> {
    if (this.config.userAccessToken) return true;
    await this.ensureUserLoaded();
    return Boolean(this.user?.accessToken || this.user?.refreshToken);
  }

  async principal(): Promise<TokenKind> {
    if (this.config.tokenMode !== "auto") return this.config.tokenMode;
    return (await this.hasUserToken()) ? "user" : "tenant";
  }

  async renew(rejected: TokenInfo): Promise<boolean> {
    if (rejected.kind === "tenant") {
      if (this.tenant?.value === rejected.token) this.tenant = undefined;
      await this.getTenantToken();
      return true;
    }
    if (this.config.userAccessToken) return false;
    await this.ensureUserLoaded();
    const user = this.user;
    if (!user) return false;
    if (user.accessToken !== rejected.token) return true;
    if (
      !user.refreshToken ||
      (user.refreshExpiresAt !== undefined && user.refreshExpiresAt <= Date.now())
    )
      return false;
    user.expiresAt = 0;
    await this.refreshUserToken(user);
    return true;
  }

  invalidate(kind: TokenKind): void {
    if (kind === "tenant") {
      this.tenant = undefined;
      this.tenantPromise = undefined;
      return;
    }
    if (this.config.userAccessToken) return;
    this.user = undefined;
    this.userLoadPromise = undefined;
    this.userRefreshPromise = undefined;
  }

  async saveUserToken(token: StoredUserToken): Promise<void> {
    this.user = token;
    const path = this.config.tokenFile;
    if (!path) return;

    await mkdir(dirname(path), { recursive: true });
    const stage = `${path}.${crypto.randomUUID()}.tmp`;
    try {
      await writeFile(stage, `${JSON.stringify(token, null, 2)}\n`, { mode: 0o600, flag: "wx" });
      await rename(stage, path);
    } finally {
      await rm(stage, { force: true });
    }
    try {
      await chmod(path, 0o600);
    } catch {
      // Windows 可能忽略 POSIX 权限，忽略即可。
    }
  }

  async logout(): Promise<void> {
    this.user = undefined;
    this.userLoadPromise = undefined;
    this.userRefreshPromise = undefined;
    if (this.config.tokenFile) {
      await rm(this.config.tokenFile, { force: true });
    }
  }

  private async getTenantToken(): Promise<string> {
    if (this.tenant && this.tenant.expiresAt > Date.now() + 60_000) {
      return this.tenant.value;
    }
    if (!this.tenantPromise) {
      this.tenantPromise = this.fetchTenantToken().finally(() => {
        this.tenantPromise = undefined;
      });
    }
    return this.tenantPromise;
  }

  private async fetchTenantToken(): Promise<string> {
    const { appId, appSecret } = this.config;
    if (!appId || !appSecret) {
      throw new FeishuError(
        "缺少 FEISHU_APP_ID/FEISHU_APP_SECRET，无法获取 tenant_access_token。",
        { kind: "config" },
      );
    }

    const payload = await postJson(
      `${this.config.baseUrl}/open-apis/auth/v3/tenant_access_token/internal`,
      { app_id: appId, app_secret: appSecret },
      this.config.timeoutMs,
    );
    const code = asNumber(payload.code);
    if (code !== undefined && code !== 0) {
      throw new FeishuError(messageOf(payload) ?? "获取 tenant_access_token 失败。", {
        kind: "auth",
        code,
        detail: payload,
      });
    }

    const token = asString(payload.tenant_access_token);
    if (!token) {
      throw new FeishuError("飞书没有返回 tenant_access_token。", {
        kind: "auth",
        detail: payload,
      });
    }
    const expire = asNumber(payload.expire) ?? 7200;
    this.tenant = {
      value: token,
      expiresAt: Date.now() + Math.max(expire - 300, 60) * 1000,
    };
    return token;
  }

  private async resolveUserToken(required: boolean): Promise<string | undefined> {
    if (this.config.userAccessToken) return this.config.userAccessToken;
    await this.ensureUserLoaded();

    const stored = this.user;
    if (!stored) {
      if (required) {
        throw new FeishuError(
          "没有 user_access_token：先运行 `bun run login`，或设置 FEISHU_USER_TOKEN。",
          { kind: "auth" },
        );
      }
      return undefined;
    }

    if (stored.accessToken && stored.expiresAt > Date.now() + 60_000) {
      return stored.accessToken;
    }

    const refreshUsable =
      stored.refreshToken !== undefined &&
      (stored.refreshExpiresAt === undefined || stored.refreshExpiresAt > Date.now() + 60_000);
    if (refreshUsable) {
      try {
        return await this.refreshUserToken(stored);
      } catch (error) {
        if (required) throw error;
        return undefined;
      }
    }

    if (required) {
      throw new FeishuError("user_access_token 已过期，请重新运行 `bun run login`。", {
        kind: "auth",
      });
    }
    return undefined;
  }

  private refreshUserToken(stored: StoredUserToken): Promise<string> {
    if (!this.userRefreshPromise) {
      this.userRefreshPromise = this.performUserRefresh(stored).finally(() => {
        this.userRefreshPromise = undefined;
      });
    }
    return this.userRefreshPromise;
  }

  private async performUserRefresh(stored: StoredUserToken): Promise<string> {
    const { appId, appSecret } = this.config;
    if (!appId || !appSecret) {
      throw new FeishuError("刷新 user_access_token 需要 FEISHU_APP_ID/FEISHU_APP_SECRET。", {
        kind: "config",
      });
    }
    if (!stored.refreshToken) {
      throw new FeishuError("没有 refresh_token，请重新运行 `bun run login`。", { kind: "auth" });
    }

    const payload = await postJson(
      this.config.oauthTokenUrl,
      {
        grant_type: "refresh_token",
        client_id: appId,
        client_secret: appSecret,
        refresh_token: stored.refreshToken,
      },
      this.config.timeoutMs,
    );
    const token = parseTokenPayload(payload);
    const accessToken = asString(token.access_token);
    if (!accessToken) {
      throw new FeishuError("飞书没有返回新的 access_token。", { kind: "auth", detail: payload });
    }

    const expiresIn = asNumber(token.expires_in) ?? 7200;
    const refreshExpiresIn = asNumber(token.refresh_token_expires_in);
    const next: StoredUserToken = {
      ...stored,
      accessToken,
      expiresAt: Date.now() + Math.max(expiresIn - 60, 60) * 1000,
      refreshToken: asString(token.refresh_token) ?? stored.refreshToken,
      refreshExpiresAt:
        refreshExpiresIn === undefined
          ? stored.refreshExpiresAt
          : Date.now() + Math.max(refreshExpiresIn - 60, 60) * 1000,
      scope: asString(token.scope) ?? stored.scope,
      savedAt: Date.now(),
    };
    await this.saveUserToken(next);
    return accessToken;
  }

  private ensureUserLoaded(): Promise<void> {
    if (!this.userLoadPromise) {
      this.userLoadPromise = this.loadUserTokenFile();
    }
    return this.userLoadPromise;
  }

  private async loadUserTokenFile(): Promise<void> {
    const path = this.config.tokenFile;
    if (!path) return;

    try {
      const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
      if (!isRecord(parsed)) throw new Error("token 数据无效");

      const fileAppId = asString(parsed.appId);
      if (this.config.appId && fileAppId && fileAppId !== this.config.appId)
        throw new Error("登录应用不匹配");

      const accessToken = asString(parsed.accessToken);
      const expiresAt = asNumber(parsed.expiresAt);
      if (!accessToken || expiresAt === undefined) throw new Error("登录信息不完整");

      this.user = {
        appId: fileAppId,
        accessToken,
        expiresAt,
        refreshToken: asString(parsed.refreshToken),
        refreshExpiresAt: asNumber(parsed.refreshExpiresAt),
        scope: asString(parsed.scope),
        userName: asString(parsed.userName),
        openId: asString(parsed.openId),
        savedAt: asNumber(parsed.savedAt) ?? 0,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        throw new FeishuError("用户凭据不可读取或与当前应用不匹配，请重新登录。", { kind: "auth" });
    }
  }
}

export async function exchangeAuthorizationCode(
  config: FeishuClientConfig,
  code: string,
): Promise<StoredUserToken> {
  if (!config.appId || !config.appSecret) {
    throw new FeishuError("OAuth 登录需要 FEISHU_APP_ID 和 FEISHU_APP_SECRET。", {
      kind: "config",
    });
  }

  const payload = await postJson(
    config.oauthTokenUrl,
    {
      grant_type: "authorization_code",
      client_id: config.appId,
      client_secret: config.appSecret,
      code,
      redirect_uri: config.oauthRedirectUri,
    },
    config.timeoutMs,
  );
  const token = parseTokenPayload(payload);
  const accessToken = asString(token.access_token);
  if (!accessToken) {
    throw new FeishuError("飞书没有返回 access_token。", { kind: "auth", detail: payload });
  }

  const expiresIn = asNumber(token.expires_in) ?? 7200;
  const refreshExpiresIn = asNumber(token.refresh_token_expires_in);
  return {
    appId: config.appId,
    accessToken,
    expiresAt: Date.now() + Math.max(expiresIn - 60, 60) * 1000,
    refreshToken: asString(token.refresh_token),
    refreshExpiresAt:
      refreshExpiresIn === undefined
        ? undefined
        : Date.now() + Math.max(refreshExpiresIn - 60, 60) * 1000,
    scope: asString(token.scope),
    savedAt: Date.now(),
  };
}

async function postJson(url: string, body: unknown, timeoutMs: number): Promise<Raw> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    const message = error instanceof Error ? error.message : String(error);
    const timeout = name === "TimeoutError" || name === "AbortError";
    throw new FeishuError(timeout ? `请求超时（${timeoutMs}ms）` : `网络请求失败：${message}`, {
      kind: "network",
      cause: error,
    });
  }

  const text = await response.text();
  let payload: unknown = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    throw new FeishuError(
      `请求失败（HTTP ${response.status}）：${messageOf(payload) ?? "无响应内容"}`,
      {
        kind: "http",
        status: response.status,
        detail: payload,
      },
    );
  }
  if (!isRecord(payload)) {
    throw new FeishuError("飞书返回了非 JSON 响应。", { kind: "api", detail: payload });
  }
  return payload;
}

function parseTokenPayload(payload: Raw): Raw {
  const nested = isRecord(payload.data) ? payload.data : payload;
  const code = asNumber(payload.code) ?? asNumber(nested.code) ?? 0;
  if (code !== 0) {
    throw new FeishuError(messageOf(payload) ?? messageOf(nested) ?? `飞书返回 code=${code}`, {
      kind: "auth",
      code,
      detail: payload,
    });
  }
  if (!asString(nested.access_token)) {
    throw new FeishuError("飞书没有返回 access_token。", { kind: "auth", detail: payload });
  }
  return nested;
}

function messageOf(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim().slice(0, 300) || undefined;
  if (!isRecord(value)) return undefined;
  for (const key of ["msg", "error_description", "error", "message"]) {
    const text = asString(value[key]);
    if (text?.trim()) return text;
  }
  return undefined;
}
