import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FeishuHttpClient } from "../src/http.ts";
import { type Route, startMock } from "./mock.ts";

describe("user token refresh", () => {
  test("refreshes an expired token and persists the rotated refresh token", async () => {
    const dir = await mkdtemp(join(tmpdir(), "feishu-client-"));
    const tokenFile = join(dir, "token.json");
    await writeFile(
      tokenFile,
      JSON.stringify({
        appId: "cli",
        accessToken: "old",
        expiresAt: 1,
        refreshToken: "rt",
        refreshExpiresAt: Date.now() + 24 * 3600 * 1000,
        savedAt: 1,
      }),
    );

    let refreshBody: Record<string, unknown> | undefined;
    const mock = startMock(
      new Map<string, Route>([
        [
          "/open-apis/authen/v2/oauth/token",
          async (_url, request) => {
            refreshBody = (await request.json()) as Record<string, unknown>;
            return Response.json({
              code: 0,
              access_token: "new",
              expires_in: 7200,
              refresh_token: "rt2",
              refresh_token_expires_in: 2_592_000,
            });
          },
        ],
        [
          "/open-apis/test/secure",
          (_url, request) => {
            if (request.headers.get("Authorization") === "Bearer new") {
              return Response.json({ code: 0, data: { ok: true } });
            }
            return Response.json({ code: 99991661, msg: "invalid token" });
          },
        ],
      ]),
    );

    try {
      const client = new FeishuHttpClient({
        baseUrl: mock.baseUrl,
        appId: "cli",
        appSecret: "secret",
        tokenMode: "user",
        timeoutMs: 5_000,
        tokenFile,
        oauthRedirectUri: "http://localhost:3001/callback",
        oauthTokenUrl: `${mock.baseUrl}/open-apis/authen/v2/oauth/token`,
        authUrl: "https://accounts.feishu.cn/open-apis/authen/v1/authorize",
      });

      const result = await client.get<{ ok: boolean }>("/open-apis/test/secure");
      expect(result.ok).toBe(true);
      expect(refreshBody).toMatchObject({
        grant_type: "refresh_token",
        client_id: "cli",
        refresh_token: "rt",
      });

      const saved = JSON.parse(await readFile(tokenFile, "utf8")) as {
        accessToken?: string;
        refreshToken?: string;
      };
      expect(saved.accessToken).toBe("new");
      expect(saved.refreshToken).toBe("rt2");
    } finally {
      mock.server.stop(true);
      await rm(dir, { recursive: true, force: true });
    }
  });
});
