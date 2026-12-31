import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server";

test("Deskling 默认只预览。确认绑定内容与待办版本，重复确认无效", async () => {
  const old = process.env.DESKLING_ENABLE_WRITE;
  delete process.env.DESKLING_ENABLE_WRITE;
  const todo = { id: "task", text: "核对", done: false };
  const writes: string[] = [];
  const server = createServer(async (path, body) => {
    if (!body) return { items: [todo] };
    writes.push(path);
    return { id: "receipt", state: "accepted" };
  });
  const client = new Client({ name: "deskling-test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(b);
    await client.connect(a);
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      return {
        isError: "isError" in result && result.isError,
        structuredContent: result.structuredContent as Record<string, unknown> | undefined,
      };
    };
    const name = "deskling_add_todo";
    const body = { text: "验证待办", dueAt: "2099-01-01T10:00:00+08:00" };
    const preview = await call(name, body);
    expect(preview.structuredContent).toMatchObject({ enabled: false, operationStatus: "preview" });
    const args = { ...body, previewId: preview.structuredContent?.previewId, confirm: true };
    expect((await call(name, args)).isError).toBe(true);
    process.env.DESKLING_ENABLE_WRITE = "1";
    expect((await call(name, { ...args, text: "已修改" })).isError).toBe(true);
    expect(writes).toEqual([]);
    expect((await call(name, args)).structuredContent?.operationStatus).toBe("pending");
    expect((await call(name, args)).isError).toBe(true);
    const task = await call("deskling_complete_todo", { id: "task" });
    todo.text = "变动";
    expect(
      (
        await call("deskling_complete_todo", {
          id: "task",
          previewId: task.structuredContent?.previewId,
          confirm: true,
        })
      ).isError,
    ).toBe(true);
    expect(writes).toEqual(["/todos"]);
  } finally {
    if (old === undefined) delete process.env.DESKLING_ENABLE_WRITE;
    else process.env.DESKLING_ENABLE_WRITE = old;
    await client.close();
    await server.close();
  }
});

test("同步仅修改已绑定的待办，拒绝来源不符与预览后变更", async () => {
  const old = process.env.DESKLING_ENABLE_WRITE;
  process.env.DESKLING_ENABLE_WRITE = "1";
  const source = { kind: "zentao" as const, id: "123", status: "active" };
  const todo = { id: "task", text: "检查", done: false, meta: { source } };
  const writes: unknown[] = [];
  const server = createServer(async (path, body) => {
    if (!body) {
      expect(path).toBe("/todos?id=task");
      return { items: [structuredClone(todo)] };
    }
    writes.push({ path, body });
    return { todo };
  });
  const client = new Client({ name: "sync-test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(b);
    await client.connect(a);
    const args = { id: "task", kind: "zentao", externalId: "123", status: "closed", done: true };
    const call = (extra: Record<string, unknown> = {}) =>
      client.callTool({ name: "deskling_sync_todo", arguments: { ...args, ...extra } });
    expect((await call({ externalId: "other" })).isError).toBe(true);
    expect((await call({ kind: "feishu" })).isError).toBe(true);
    const preview = async () =>
      ((await call()).structuredContent as Record<string, unknown>).previewId;
    const id = await preview();
    todo.text = "已编辑";
    expect((await call({ confirm: true, previewId: id })).isError).toBe(true);
    expect(writes).toHaveLength(0);
    const confirm = { confirm: true, previewId: await preview() };
    await call(confirm);
    expect(writes).toEqual([
      { path: "/todos/sync", body: { expected: todo, status: "closed", done: true } },
    ]);
    expect((await call(confirm)).isError).toBe(true);
    expect(writes).toHaveLength(1);
  } finally {
    if (old === undefined) delete process.env.DESKLING_ENABLE_WRITE;
    else process.env.DESKLING_ENABLE_WRITE = old;
    await client.close();
    await server.close();
  }
});
