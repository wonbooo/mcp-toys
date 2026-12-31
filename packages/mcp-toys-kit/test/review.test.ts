import { expect, test } from "bun:test";
import { failureResult } from "mcp-toys-operations";
import { differences, mask, parse, safe } from "../src";

test("无损数字、容差、类型、二进制与脱敏边界", () => {
  const a = parse('{"id":9007199254740992,"n":1.0000000000000001,"v":0,"token":"fixture-A"}');
  const b = parse('{"id":9007199254740993,"n":1,"v":"0","token":"fixture-B"}');
  const result = differences(a, b);
  expect(result.items.map((i) => i.path)).toEqual(["/id", "/n", "/v", "/token"]);
  expect(JSON.stringify(result)).not.toContain("fixture");
  expect(
    differences(a, b, 80, { tolerance: "0.0000000000000001", ignoreFields: ["id", "v", "token"] })
      .equal,
  ).toBe(true);
  expect(differences(new Uint8Array([15]), new Uint8Array([16]))).toMatchObject({
    equal: false,
    items: [{ before: { bytes: 1 }, after: { bytes: 1 } }],
  });
  expect(differences({ n: null, v: false }, { v: "" }).items).toHaveLength(2);
  expect(
    differences(parse('[{"id":1},{"id":2}]'), parse('[{"id":2},{"id":1}]'), 80, { arrayKey: "id" })
      .equal,
  ).toBe(true);
  expect(differences([{ id: 1 }, { id: 1 }], [], 80, { arrayKey: "id" }).partial).toBe(true);
});
test("日志和错误共享隐私规则", () => {
  const raw =
    "INFO Cookie: theme=light; session=fixture; user=demo\nSet-Cookie: a=fixture; Path=/\nAuthorization: Basic fixture\nredis://x:fixture@local/a?token=fixture\n-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----";
  for (const x of [
    mask(raw),
    failureResult(raw, undefined),
    safe({ nested: { api_key: "fixture" }, raw }),
  ])
    expect(JSON.stringify(x)).not.toContain("fixture");
});
