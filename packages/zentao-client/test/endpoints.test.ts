import { describe, expect, test } from "bun:test";
import { resolvePath, ZentaoClient } from "../src/client.ts";
import type { ZentaoClientConfig } from "../src/config.ts";
import {
  ENDPOINT_BY_ID,
  ENDPOINT_IDS,
  ENDPOINTS,
  type EndpointId,
  type EndpointSpec,
  READ_ENDPOINT_IDS,
  WRITE_ENDPOINT_IDS,
} from "../src/endpoints.ts";
import { ZentaoError } from "../src/http.ts";
import { type Route, startMock } from "./mock.ts";

function config(baseUrl: string): ZentaoClientConfig {
  return { baseUrl, token: "tkn", timeoutMs: 5_000, concurrency: 2 };
}

function endpoint(id: EndpointId): EndpointSpec {
  const value = ENDPOINT_BY_ID[id];
  if (!value) throw new Error(`missing endpoint ${id}`);
  return value;
}

describe("endpoint catalog", () => {
  test("covers every operation and has unique ids", () => {
    expect(ENDPOINTS).toHaveLength(441);
    expect(ENDPOINT_IDS).toHaveLength(441);
    expect(new Set(ENDPOINT_IDS).size).toBe(ENDPOINT_IDS.length);
    expect(READ_ENDPOINT_IDS).toHaveLength(205);
    expect(WRITE_ENDPOINT_IDS).toHaveLength(236);
    expect(ENDPOINT_BY_ID["files.upload"]?.multipart).toBe(true);
    expect(
      ENDPOINT_BY_ID["tasks.start"]?.bodyFields.find((field) => field.name === "assignedTo")
        ?.description,
    ).toBe("指派给");
    expect(
      ENDPOINT_BY_ID["products.releases"]?.queryParams.some((param) => param.name === "pageID"),
    ).toBe(true);
  });

  test("declares every path parameter used by the path", () => {
    for (const item of ENDPOINTS) {
      const placeholders = [...item.path.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((match) => match[1]);
      expect(placeholders.sort()).toEqual([...item.pathParams].sort());
      expect(ENDPOINT_BY_ID[item.id]).toBe(item);
    }
  });

  test("fills and validates path parameters", () => {
    expect(resolvePath(endpoint("products.get"), { productID: 27 })).toBe("/products/27");
    expect(resolvePath(endpoint("executions.tasks"), { executionID: 37 })).toBe(
      "/executions/37/tasks",
    );
    expect(() => resolvePath(endpoint("products.get"), {})).toThrow(ZentaoError);
    expect(() => resolvePath(endpoint("products.get"), { productID: 27, extra: 1 })).toThrow(
      ZentaoError,
    );
  });

  test("exposes list collection keys for pagination", () => {
    expect(endpoint("products.list").collectionKey).toBe("products");
    expect(endpoint("products.bugs").collectionKey).toBe("bugs");
    expect(endpoint("executions.tasks").collectionKey).toBe("tasks");
    expect(endpoint("products.systems").collectionKey).toBe("systems");
    expect(endpoint("products.get").collectionKey).toBeUndefined();
    expect(endpoint("v1.issues.get").apiVersion).toBe("v1");
    expect(ENDPOINT_BY_ID["v1.meetings.create"]).toBeUndefined();
    expect(ENDPOINT_BY_ID["v1.testsuites.update"]).toBeUndefined();
    expect(ENDPOINT_BY_ID["v1.departments.create"]).toBeUndefined();
    expect(ENDPOINT_BY_ID["v1.todos.get"]?.apiVersion).toBe("v1");
    expect(ENDPOINT_BY_ID["v1.programs.stakeholders"]?.method).toBe("GET");
    expect(ENDPOINT_BY_ID["v1.programs.stakeholders.create"]).toBeUndefined();
    expect(ENDPOINT_BY_ID["v1.projects.bugs"]?.path).toBe("/projects/{projectID}/bugs");
    expect(ENDPOINT_BY_ID["v1.executions.bugs"]?.path).toBe("/executions/{executionID}/bugs");
    expect(ENDPOINT_BY_ID["v1.projects.releases"]?.collectionKey).toBe("releases");
    expect(ENDPOINT_BY_ID["v1.projects.releases.create"]?.method).toBe("POST");
    expect(ENDPOINT_BY_ID["v1.products.projects"]?.path).toBe("/products/{productID}/projects");
    expect(ENDPOINT_BY_ID["get.projects.id"]?.path).toBe("/projects/{projectID}");
    expect(ENDPOINT_BY_ID["files.rename"]?.method).toBe("PUT");
    expect(ENDPOINT_BY_ID["post.meetings"]?.path).toBe("/meetings");
    expect(ENDPOINT_BY_ID["get.doc.docs.id"]?.apiVersion).toBeUndefined();
  });
});

describe("ZentaoClient", () => {
  test("calls an endpoint by id with path params and query", async () => {
    const captured = { method: "", path: "", query: "" };
    const routes = new Map<string, Route>([
      [
        "/products/27/bugs",
        (url, request) => {
          captured.method = request.method;
          captured.path = url.pathname;
          captured.query = url.search;
          return Response.json({ status: "success", bugs: [{ id: "9" }] });
        },
      ],
    ]);
    const mock = startMock(routes);

    try {
      const client = new ZentaoClient(config(mock.baseUrl));
      const body = await client.call<{ bugs: Array<{ id: string }> }>("products.bugs", {
        pathParams: { productID: 27 },
        query: { browseType: "all", recPerPage: 10 },
      });
      expect(body.bugs).toHaveLength(1);
      expect(captured.method).toBe("GET");
      expect(captured.path).toBe("/products/27/bugs");
      expect(captured.query).toContain("browseType=all");
      expect(captured.query).toContain("recPerPage=10");
    } finally {
      mock.server.stop(true);
    }
  });

  test("paginates list endpoints with callAll", async () => {
    const all = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const routes = new Map<string, Route>([
      [
        "/products/27/bugs",
        (url) => {
          const pageID = Number(url.searchParams.get("pageID") ?? "1");
          const pageSize = Number(url.searchParams.get("recPerPage") ?? "1000");
          const start = (pageID - 1) * pageSize;
          return Response.json({
            status: "success",
            bugs: all.slice(start, start + pageSize),
            pager: {
              recTotal: all.length,
              recPerPage: pageSize,
              pageTotal: Math.ceil(all.length / pageSize),
              pageID,
            },
          });
        },
      ],
    ]);
    const mock = startMock(routes);

    try {
      const client = new ZentaoClient(config(mock.baseUrl));
      const result = await client.callAll<{ id: number }>("products.bugs", {
        pathParams: { productID: 27 },
        pageSize: 2,
      });
      expect(result.items.map((item) => item.id)).toEqual([1, 2, 3]);
      expect(result.truncated).toBe(false);
    } finally {
      mock.server.stop(true);
    }
  });

  test("calls confirmed v1 endpoints through the catalog", async () => {
    const captured = { path: "", method: "" };
    const routes = new Map<string, Route>([
      [
        "/issues/31",
        (_url, request) => {
          captured.path = "/issues/31";
          captured.method = request.method;
          return Response.json({ id: 31, title: "接口超时" });
        },
      ],
      [
        "/projects/7/releases",
        () => Response.json({ page: 1, total: 1, limit: 20, releases: [{ id: 71, name: "1.0" }] }),
      ],
    ]);
    const mock = startMock(routes);

    try {
      const client = new ZentaoClient(config(mock.baseUrl));
      const body = await client.call<{ id: number; title: string }>("v1.issues.get", {
        pathParams: { issueID: 31 },
      });
      expect(body.title).toBe("接口超时");
      expect(captured.method).toBe("GET");
      expect(captured.path).toBe("/issues/31");

      const releases = await client.call<{ releases: Array<{ id: number }> }>(
        "v1.projects.releases",
        { pathParams: { projectID: 7 } },
      );
      expect(releases.releases[0]?.id).toBe(71);
    } finally {
      mock.server.stop(true);
    }
  });

  test("rejects unknown endpoints and GET bodies", async () => {
    const mock = startMock(new Map());

    try {
      const client = new ZentaoClient(config(mock.baseUrl));

      let unknown: unknown;
      try {
        await client.call("not.real" as never);
      } catch (error) {
        unknown = error;
      }
      expect(unknown instanceof ZentaoError).toBe(true);

      let getWithBody: unknown;
      try {
        await client.call("products.list", { body: { limit: 1 } });
      } catch (error) {
        getWithBody = error;
      }
      expect(getWithBody instanceof ZentaoError).toBe(true);
    } finally {
      mock.server.stop(true);
    }
  });
});
