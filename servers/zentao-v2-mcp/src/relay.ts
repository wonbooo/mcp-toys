import { loadClientConfig } from "zentao-client";

export interface RelayOptions {
  listenHost?: string;
  listenPort?: number;
  targetBaseUrl: string;
  token?: string;
  account?: string;
  password?: string;
}

export function startRelay(options: RelayOptions) {
  const listenHost = options.listenHost ?? "127.0.0.1";
  const listenPort = options.listenPort ?? 9099;
  let tokenValue = options.token;

  const server = Bun.serve({
    hostname: listenHost,
    port: listenPort,
    async fetch(request) {
      const incoming = new URL(request.url);
      const target = new URL(
        options.targetBaseUrl.replace(/\/+$/, "") +
          incoming.pathname.replace(/^\/api\.php\/v[12]/, "") +
          incoming.search,
      );
      const headers = new Headers(request.headers);
      headers.delete("host");
      const token = await currentToken();
      if (token) headers.set("token", token);

      let response = await fetch(target, {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      });

      if (response.status === 401 && options.account && options.password) {
        tokenValue = undefined;
        const refreshed = await currentToken();
        if (refreshed) {
          headers.set("token", refreshed);
          response = await fetch(target, {
            method: request.method,
            headers,
            body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
          });
        }
      }

      return response;
    },
  });

  async function currentToken(): Promise<string | undefined> {
    if (tokenValue) return tokenValue;
    if (!options.account || !options.password) return undefined;
    const loginUrl = `${options.targetBaseUrl.replace(/\/+$/, "")}/users/login`;
    const response = await fetch(loginUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ account: options.account, password: options.password }),
    });
    const body = (await response.json()) as { token?: string };
    if (!body.token) throw new Error("relay 登录成功但没有 token");
    tokenValue = body.token;
    return tokenValue;
  }

  return server;
}

export function loadRelayOptions(
  env: Record<string, string | undefined> = process.env,
): RelayOptions {
  const target = (env.ZENTAO_RELAY_TARGET ?? env.ZENTAO_BASE_URL ?? "").trim();
  if (!target) {
    throw new Error(
      "缺少 ZENTAO_RELAY_TARGET 或 ZENTAO_BASE_URL，例如 https://zentao.example.com/api.php/v2",
    );
  }
  const config = loadClientConfig({
    ...env,
    ZENTAO_BASE_URL: target,
  });
  return {
    listenHost: env.ZENTAO_RELAY_HOST ?? "127.0.0.1",
    listenPort: Number.parseInt(env.ZENTAO_RELAY_PORT ?? "9099", 10) || 9099,
    targetBaseUrl: config.baseUrl,
    token: config.token,
    account: config.account,
    password: config.password,
  };
}
