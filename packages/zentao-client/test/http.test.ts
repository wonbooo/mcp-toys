import { describe, expect, test } from "bun:test";
import type { ZentaoClientConfig } from "../src/config.ts";
import { HttpApi, ZentaoError } from "../src/http.ts";
import { type Route, startMock } from "./mock.ts";

function config(overrides: Partial<ZentaoClientConfig> & { baseUrl: string }): ZentaoClientConfig {
  return { timeoutMs: 5_000, concurrency: 2, ...overrides };
}

describe("HttpApi", () => {
  test("sends the token header and query parameters", async () => {
    const captured = { url: "", token: null as string | null };
    const mock = startMock(
      new Map<string, Route>([
        [
          "/products",
          (url, request) => {
            captured.url = url.toString();
            captured.token = request.headers.get("token");
            return Response.json({ status: "success", products: [{ id: "1", name: "P" }] });
          },
        ],
      ]),
    );

    try {
      const api = new HttpApi(config({ baseUrl: mock.baseUrl, token: "tkn" }));
      const body = await api.get<{ products: Array<{ id: string }> }>("/products", {
        recPerPage: 1,
      });
      expect(body.products).toHaveLength(1);
      expect(captured.token).toBe("tkn");
      expect(new URL(captured.url).searchParams.get("recPerPage")).toBe("1");
    } finally {
      mock.server.stop(true);
    }
  });

  test("paginates until recTotal is reached", async () => {
    const all = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const requestedPages: string[] = [];
    const mock = startMock(
      new Map<string, Route>([
        [
          "/items",
          (url) => {
            const pageID = Number(url.searchParams.get("pageID") ?? "1");
            const pageSize = Number(url.searchParams.get("recPerPage") ?? "1000");
            requestedPages.push(String(pageID));
            const start = (pageID - 1) * pageSize;
            return Response.json({
              status: "success",
              items: all.slice(start, start + pageSize),
              pager: {
                recTotal: all.length,
                recPerPage: pageSize,
                pageTotal: Math.ceil(all.length / pageSize),
                pageID,
              },
            });
          },
        ],
      ]),
    );

    try {
      const api = new HttpApi(config({ baseUrl: mock.baseUrl }));
      const result = await api.getAll<{ id: number }>("/items", "items", { pageSize: 2 });
      expect(result.items.map((item) => item.id)).toEqual([1, 2, 3]);
      expect(result.truncated).toBe(false);
      expect(requestedPages).toEqual(["1", "2"]);
    } finally {
      mock.server.stop(true);
    }
  });

  test("logs in again on 401 when account and password are configured", async () => {
    const tokens: Array<string | null> = [];
    const mock = startMock(
      new Map<string, Route>([
        ["/users/login", () => Response.json({ status: "success", token: "fresh" })],
        [
          "/secure",
          (_url, request) => {
            const token = request.headers.get("token");
            tokens.push(token);
            if (token === "fresh") return Response.json({ status: "success", ok: true });
            return Response.json({ status: "fail", message: "expired" }, { status: 401 });
          },
        ],
      ]),
    );

    try {
      const api = new HttpApi(
        config({ baseUrl: mock.baseUrl, token: "stale", account: "u", password: "p" }),
      );
      const body = await api.get<{ ok: boolean }>("/secure");
      expect(body.ok).toBe(true);
      expect(tokens).toEqual(["stale", "fresh"]);
    } finally {
      mock.server.stop(true);
    }
  });

  test("maps 403 and status=fail to ZentaoError", async () => {
    const mock = startMock(
      new Map<string, Route>([
        [
          "/forbidden",
          () => Response.json({ status: "fail", message: "Not allowed" }, { status: 403 }),
        ],
        ["/fail", () => Response.json({ status: "fail", message: "bad request" })],
      ]),
    );

    try {
      const api = new HttpApi(config({ baseUrl: mock.baseUrl }));

      let forbidden: unknown;
      try {
        await api.get("/forbidden");
      } catch (error) {
        forbidden = error;
      }
      expect(forbidden instanceof ZentaoError).toBe(true);
      if (forbidden instanceof ZentaoError) {
        expect(forbidden.message).toContain("403");
        expect(forbidden.status).toBe(403);
      }

      let failed: unknown;
      try {
        await api.get("/fail");
      } catch (error) {
        failed = error;
      }
      expect(failed instanceof ZentaoError).toBe(true);
      if (failed instanceof ZentaoError) {
        expect(failed.message).toContain("bad request");
      }
    } finally {
      mock.server.stop(true);
    }
  });
});

test("服务端限制页长时以 pageTotal 续查，循环页面明确截断", async () => {
  const mock = startMock(
    new Map<string, Route>([
      [
        "/items",
        (url) =>
          Response.json({
            items: [{ id: Number(url.searchParams.get("pageID")) }],
            pager: { pageTotal: 3, recTotal: 3 },
          }),
      ],
      ["/stuck", () => Response.json({ items: [{ id: 1 }], pager: { pageTotal: 3, recTotal: 3 } })],
      ["/bad", () => new Response("<html>login</html>")],
    ]),
  );
  try {
    const api = new HttpApi(config({ baseUrl: mock.baseUrl, token: "tkn" }));
    const result = await api.getAll("/items", "items", { pageSize: 1000 });
    expect(result.items).toHaveLength(3);
    expect(result.truncated).toBe(false);
    const stuck = await api.getAll("/stuck", "items");
    expect(stuck.truncated).toBe(true);
    expect(stuck.pages).toBe(2);
    await expect(api.get("/bad")).rejects.toThrow();
  } finally {
    mock.server.stop(true);
  }
});
