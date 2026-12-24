import { expect, test } from "bun:test";
import { startRelay } from "../src/relay.ts";
import { type Route, startMock } from "./mock.ts";

test("relay injects token and forwards requests", async () => {
  const captured = { token: null as string | null, path: "" };
  const mock = startMock(
    new Map<string, Route>([
      [
        "/products",
        (_url, request) => {
          captured.token = request.headers.get("token");
          captured.path = "/products";
          return Response.json({ status: "success", products: [] });
        },
      ],
    ]),
  );
  const relay = startRelay({
    listenPort: 0,
    targetBaseUrl: mock.baseUrl,
    token: "relay-token",
  });

  try {
    const response = await fetch(`http://127.0.0.1:${relay.port}/products`);
    const body = (await response.json()) as { status?: string };
    expect(body.status).toBe("success");
    expect(captured.token).toBe("relay-token");
    expect(captured.path).toBe("/products");
  } finally {
    relay.stop(true);
    mock.server.stop(true);
  }
});
