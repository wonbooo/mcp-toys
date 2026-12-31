import { randomBytes } from "node:crypto";
import { FeishuClient } from "../src/client.ts";
import { loadClientConfig } from "../src/config.ts";
import { FeishuError } from "../src/errors.ts";
import { exchangeAuthorizationCode, TokenStore } from "../src/token.ts";
import { asString, type Raw } from "../src/util.ts";

const config = loadClientConfig();
if (!config.appId || !config.appSecret) {
  throw new Error("OAuth 登录需要 FEISHU_APP_ID 和 FEISHU_APP_SECRET。");
}

const redirect = new URL(config.oauthRedirectUri);
if (redirect.protocol !== "http:") {
  throw new Error("本地 OAuth 回调需要 http:// 地址，例如 http://localhost:17341/callback。");
}
const port = redirect.port ? Number(redirect.port) : 80;
const state = randomBytes(16).toString("hex");
const authUrl = new URL(config.authUrl);
authUrl.searchParams.set("client_id", config.appId);
authUrl.searchParams.set("response_type", "code");
authUrl.searchParams.set("redirect_uri", config.oauthRedirectUri);
authUrl.searchParams.set("state", state);
if (config.oauthScope) authUrl.searchParams.set("scope", config.oauthScope);

const timeout = setTimeout(
  () => {
    console.error("\n等待授权超时（5 分钟），请重新运行 `bun run login`。");
    server.stop(true);
    process.exit(1);
  },
  5 * 60 * 1000,
);

function listenForCallback() {
  try {
    return Bun.serve({
      hostname: redirect.hostname,
      port,
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname !== redirect.pathname) {
          return new Response("Not found", { status: 404 });
        }

        const returnedState = url.searchParams.get("state");
        if (returnedState !== state) {
          return html("state 校验失败，请重新登录。", 400);
        }

        const error = url.searchParams.get("error");
        if (error) {
          const description = url.searchParams.get("error_description") ?? error;
          console.error(`授权失败：${description}`);
          finish(server, 1);
          return html(`授权失败：${description}`, 400);
        }

        const code = url.searchParams.get("code");
        if (!code) {
          console.error("回调里没有 code。");
          finish(server, 1);
          return html("回调里没有 code。", 400);
        }

        try {
          const token = await exchangeAuthorizationCode(config, code);
          await new TokenStore(config).saveUserToken(token);

          if (!token.refreshToken) {
            console.warn(
              "警告：没有拿到 refresh_token。请确认应用已开通 offline_access 权限，否则两小时后需要重新登录。",
            );
          }

          let userName: string | undefined;
          try {
            const client = new FeishuClient(config);
            const user = await client.api.get<Raw>("/open-apis/authen/v1/user_info", {
              tokenType: "user",
            });
            userName = asString(user.name);
          } catch {
            // 打印用户名失败不影响登录结果。
          }

          console.log(`授权成功${userName ? `：${userName}` : ""}。`);
          console.log(`token 已保存到 ${config.tokenFile}`);
          finish(server, 0);
          return html("授权成功，可以关闭此页面。");
        } catch (error) {
          const message = error instanceof FeishuError ? error.message : String(error);
          console.error(`换取 user_access_token 失败：${message}`);
          finish(server, 1);
          return html(`登录失败：${message}`, 500);
        }
      },
    });
  } catch (error) {
    clearTimeout(timeout);
    throw new Error(
      `无法监听授权回调端口 ${port}，请检查占用并同步修改 FEISHU_OAUTH_REDIRECT_URI 和飞书重定向地址。`,
      { cause: error },
    );
  }
}
const server = listenForCallback();

console.log("请在浏览器中完成飞书授权：");
console.log(authUrl.toString());
console.log(`回调地址：${config.oauthRedirectUri}`);
console.log("提示：该回调地址必须已经在飞书开发者后台「安全设置 - 重定向 URL」中登记。\n");

if (process.env.FEISHU_NO_BROWSER !== "1") {
  openBrowser(authUrl.toString());
}

function finish(target: Bun.Server<undefined>, exitCode: number): void {
  clearTimeout(timeout);
  setTimeout(() => {
    target.stop(true);
    process.exit(exitCode);
  }, 200);
}

function html(message: string, status = 200): Response {
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>飞书授权</title><body style="font-family:sans-serif;padding:40px"><h2>${escapeHtml(message)}</h2></body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function openBrowser(url: string): void {
  const command =
    process.platform === "win32"
      ? ["cmd", "/c", "start", "", url]
      : process.platform === "darwin"
        ? ["open", url]
        : ["xdg-open", url];
  try {
    Bun.spawn(command, { stdio: ["ignore", "ignore", "ignore"] });
  } catch {
    // 打不开浏览器时，用户仍可手动复制上面的链接。
  }
}
