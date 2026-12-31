import { describe, expect, test } from "bun:test";
import type { FeishuClientConfig } from "../src/config.ts";
import { loadClientConfig } from "../src/config.ts";
import { FeishuError } from "../src/errors.ts";
import { FeishuHttpClient } from "../src/http.ts";
import { type Route, startMock } from "./mock.ts";

function config(overrides: Partial<FeishuClientConfig> & { baseUrl: string }): FeishuClientConfig {
  return {
    tokenMode: "tenant",
    timeoutMs: 5_000,
    oauthRedirectUri: "http://localhost:17341/callback",
    oauthTokenUrl: "https://open.feishu.cn/open-apis/authen/v2/oauth/token",
    authUrl: "https://accounts.feishu.cn/open-apis/authen/v1/authorize",
    ...overrides,
  };
}

const tokenRoute: [string, Route] = [
  "/open-apis/auth/v3/tenant_access_token/internal",
  () =>
    Response.json({
      code: 0,
      msg: "ok",
      tenant_access_token: "t-1",
      expire: 7200,
    }),
];

describe("FeishuHttpClient", () => {
  test("fetches and caches the tenant token, then sends the bearer header", async () => {
    let tokenCalls = 0;
    const captured = { authorization: "", query: "" };
    const mock = startMock(
      new Map<string, Route>([
        [
          "/open-apis/auth/v3/tenant_access_token/internal",
          () => {
            tokenCalls += 1;
            return Response.json({
              code: 0,
              msg: "ok",
              tenant_access_token: "t-1",
              expire: 7200,
            });
          },
        ],
        [
          "/open-apis/test/echo",
          (url, request) => {
            captured.authorization = request.headers.get("Authorization") ?? "";
            captured.query ||= url.search;
            return Response.json({ code: 0, data: { ok: true } });
          },
        ],
      ]),
    );

    try {
      const client = new FeishuHttpClient(
        config({ baseUrl: mock.baseUrl, appId: "cli", appSecret: "secret" }),
      );
      const first = await client.get<{ ok: boolean }>("/open-apis/test/echo", {
        query: { page_size: 1 },
      });
      const second = await client.get<{ ok: boolean }>("/open-apis/test/echo");

      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      expect(tokenCalls).toBe(1);
      expect(captured.authorization).toBe("Bearer t-1");
      expect(captured.query).toContain("page_size=1");
    } finally {
      mock.server.stop(true);
    }
  });

  test("paginates with page_token until has_more is false", async () => {
    const mock = startMock(
      new Map<string, Route>([
        tokenRoute,
        [
          "/open-apis/test/items",
          (url) => {
            const pageToken = url.searchParams.get("page_token");
            if (pageToken === "p2") {
              return Response.json({
                code: 0,
                data: { items: [{ id: 3 }], has_more: false },
              });
            }
            return Response.json({
              code: 0,
              data: { items: [{ id: 1 }, { id: 2 }], has_more: true, page_token: "p2" },
            });
          },
        ],
      ]),
    );

    try {
      const client = new FeishuHttpClient(
        config({ baseUrl: mock.baseUrl, appId: "cli", appSecret: "secret" }),
      );
      const result = await client.getAll<{ id: number }>("/open-apis/test/items", {
        pageSize: 2,
      });
      expect(result.items.map((item) => item.id)).toEqual([1, 2, 3]);
      expect(result.pages).toBe(2);
      expect(result.truncated).toBe(false);
    } finally {
      mock.server.stop(true);
    }
  });

  test("maps non-zero API codes to FeishuError with log_id", async () => {
    const mock = startMock(
      new Map<string, Route>([
        tokenRoute,
        [
          "/open-apis/test/error",
          () => Response.json({ code: 12345, msg: "bad request", log_id: "log-1" }),
        ],
      ]),
    );

    try {
      const client = new FeishuHttpClient(
        config({ baseUrl: mock.baseUrl, appId: "cli", appSecret: "secret" }),
      );

      let caught: unknown;
      try {
        await client.get("/open-apis/test/error");
      } catch (error) {
        caught = error;
      }

      expect(caught instanceof FeishuError).toBe(true);
      if (caught instanceof FeishuError) {
        expect(caught.code).toBe(12345);
        expect(caught.logId).toBe("log-1");
        expect(caught.message).toContain("bad request");
      }
    } finally {
      mock.server.stop(true);
    }
  });
});

test("200 HTML、空对象及字符串 code 不能冒充业务成功", async () => {
  const mock = startMock(
    new Map<string, Route>([
      ["/html", () => new Response("<html>login</html>")],
      ["/invalid", () => Response.json({ code: "0" })],
      ["/empty", () => Response.json({})],
    ]),
  );
  try {
    const api = new FeishuHttpClient(
      config({ baseUrl: mock.baseUrl, tokenMode: "user", userAccessToken: "static" }),
    );
    for (const path of ["/html", "/invalid", "/empty"])
      await expect(api.get(path)).rejects.toThrow();
  } finally {
    mock.server.stop(true);
  }
});
test("固定用户令牌失效不重复发送，权限不足不触发续期", async () => {
  let calls = 0;
  const mock = startMock(
    new Map<string, Route>([
      [
        "/auth",
        () => {
          calls++;
          return new Response("expired", { status: 401 });
        },
      ],
      [
        "/scope",
        () => {
          calls++;
          return Response.json({ code: 99991672, msg: "scope" });
        },
      ],
    ]),
  );
  try {
    const api = new FeishuHttpClient(
      config({ baseUrl: mock.baseUrl, tokenMode: "auto", userAccessToken: "static" }),
    );
    await expect(api.post("/auth", {})).rejects.toThrow();
    await expect(api.get("/scope")).rejects.toThrow();
    expect(calls).toBe(2);
  } finally {
    mock.server.stop(true);
  }
});

describe("loadClientConfig", () => {
  test("uses defaults and accepts app credentials", () => {
    const loaded = loadClientConfig({
      FEISHU_APP_ID: "cli_test",
      FEISHU_APP_SECRET: "secret",
    });
    expect(loaded.baseUrl).toBe("https://open.feishu.cn");
    expect(loaded.tokenMode).toBe("auto");
    expect(loaded.oauthRedirectUri).toBe("http://localhost:17341/callback");
  });

  test("rejects incomplete credentials", () => {
    expect(() => loadClientConfig({ FEISHU_APP_ID: "cli_test" })).toThrow(FeishuError);
    expect(() => loadClientConfig({})).toThrow(FeishuError);
  });
});
