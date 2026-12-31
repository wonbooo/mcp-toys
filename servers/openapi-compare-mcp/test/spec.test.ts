import { expect, test } from "bun:test";
import { render, Spec } from "../src/spec";

test("Swagger 2 模板在本地取引用并覆盖路径级参数", () => {
  const spec = new Spec({
    swagger: "2.0",
    definitions: {
      Order: {
        properties: { id: { type: "integer", readOnly: true }, status: { enum: ["open"] } },
      },
    },
    paths: {
      "/orders": {
        parameters: [{ in: "query", name: "page", type: "integer", default: 1 }],
        post: {
          parameters: [
            { in: "query", name: "page", type: "integer", default: 2 },
            { in: "body", name: "request", schema: { $ref: "#/definitions/Order" } },
          ],
        },
      },
    },
  });
  const result = spec.template("POST", "/orders");
  expect(result.body).toEqual({ status: "open" });
  expect(result.parameters[0]?.example).toBe(2);
  expect(() => spec.resolve({ $ref: "https://example.invalid" })).toThrow();
});
test("不允许越界路径、未声明参数和缺少必需参数", () => {
  const spec = new Spec({
    openapi: "3.1.0",
    paths: {
      "/orders/{id}": { get: { parameters: [{ name: "id", in: "path", required: true }] } },
    },
  });
  const t = spec.template("GET", "/orders/{id}");
  for (const values of [
    { id: "../outside" },
    { id: "%2E%2E" },
    { id: "one", extra: "unlisted" },
    {},
  ])
    expect(() => render(t, values as Record<string, string>)).toThrow();
  expect(render(t, { id: "0001" }).path).toBe("/orders/0001");
});
