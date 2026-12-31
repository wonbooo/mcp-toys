import { http, paging, required, server, tool } from "mcp-toys-kit";
import { InputError, Previews, pageOf } from "mcp-toys-operations";
import { z } from "zod";

const command = { confirm: z.boolean().default(false), previewId: z.string().uuid().optional() };
const text = z.string().trim().min(1).max(200);
const source = z.object({
  kind: z.enum(["manual", "feishu", "zentao", "mail"]),
  id: z.string().trim().min(1).max(256),
  status: z.string().max(80).default(""),
});
const metadata = z.object({
  category: z.string().max(32).optional(),
  priority: z.int().min(0).max(3).optional(),
  source: source.optional(),
  subtasks: z
    .array(z.object({ text, done: z.boolean().default(false) }))
    .max(32)
    .optional(),
});
type Todo = {
  meta?: z.infer<typeof metadata>;
  id: string;
  text: string;
  done: boolean;
  dueAt?: number;
};
type Request = (
  path: string,
  payload?: unknown,
) => Promise<{ total?: number; items?: Todo[]; id?: string; state?: string; todo?: Todo }>;
async function request(path: string, payload?: unknown) {
  const token = required("DESKLING_CONTROL_TOKEN");
  if (token.length < 24) throw new InputError("请配置至少 24 字节的桌宠凭据。");
  const result = await http(new URL(`http://127.0.0.1:17340${path}`), {
    method: payload ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  if (result.status === 403) throw new InputError("请检查本地凭据、桌宠任务接口开关或通知权限。");
  if (result.status === 409) throw new InputError("待办已变化，请刷新并重新预览。");
  if (result.status === 404) throw new InputError("接口或记录不存在，请检查桌宠版本或回执编号。");
  if (!result.ok) throw new Error();
  return JSON.parse(result.body);
}
export function createServer(send: Request = request) {
  const mcp = server("deskling-control-mcp");
  const previews = new Previews();
  async function todos(id: string) {
    const res = await send(`/todos?id=${id}`);
    if (!Array.isArray(res.items)) throw new InputError("待办列表格式错误。");
    return res.items;
  }
  async function write(
    action: string,
    path: string,
    args: { confirm: boolean; previewId?: string },
    payload: unknown,
  ) {
    const enabled = process.env.DESKLING_ENABLE_WRITE === "1";
    if (args.confirm && !enabled)
      throw new InputError("当前只允许预览，请启用 DESKLING_ENABLE_WRITE。");
    let preview: ReturnType<Previews["check"]>;
    try {
      preview = previews.check(args, action, "Deskling", { path, payload });
    } catch {
      throw new InputError("请重新预览，参数、待办内容或确认凭证已变化。");
    }
    if (preview) return { ...preview, enabled, action, path, payload };
    const res = await send(path, payload);
    if (res.state === "accepted")
      return { ...res, ticket: res.id, hint: "使用 deskling_receipt 查询桌宠是否处理。" };
    return res;
  }
  tool(mcp, "deskling_status", "读取桌宠状态。", {}, () => send("/state"));
  tool(
    mcp,
    "deskling_receipt",
    "核对进度气泡的处理回执。",
    { id: z.string().regex(/^[\da-f]{32}$/) },
    (a) => send(`/receipt?id=${a.id}`),
  );
  tool(
    mcp,
    "deskling_todos",
    "分页查看桌宠待办。",
    { ...paging, done: z.boolean().optional() },
    async (a) => {
      const offset = (a.page - 1) * a.limit;
      const res = await send(
        "/todos?offset=" +
          offset +
          "&limit=" +
          a.limit +
          (a.done === undefined ? "" : `&done=${a.done}`),
      );
      if (!Array.isArray(res.items)) throw new InputError("待办列表格式错误。");
      if (res.total === undefined)
        return pageOf(
          res.items.filter((t) => a.done === undefined || t.done === a.done),
          a.page,
          a.limit,
        );
      const hasMore = offset + res.items.length < res.total;
      return {
        items: res.items,
        total: res.total,
        hasMore,
        page: a.page,
        nextPage: hasMore ? a.page + 1 : undefined,
      };
    },
  );
  tool(
    mcp,
    "deskling_add_todo",
    "预览并确认新增待办，可用带时区的 ISO 时间设置到期提醒。",
    {
      ...command,
      text,
      meta: metadata.optional(),
      dueAt: z.iso.datetime({ offset: true }).optional(),
    },
    (a) => {
      const dueAt = a.dueAt ? Date.parse(a.dueAt) : undefined;
      if (dueAt !== undefined && (!Number.isFinite(dueAt) || dueAt <= Date.now()))
        throw new InputError("提醒时间需要晚于当前时间。");
      return write("add", "/todos", a, { text: a.text, dueAt, meta: a.meta });
    },
    "write",
  );
  tool(
    mcp,
    "deskling_complete_todo",
    "预览并确认完成一条未完成待办，确认时核对快照。",
    { ...command, id: z.string().regex(/^[\w-]{1,64}$/) },
    async (a) => {
      const todo = (await todos(a.id)).find((t) => t.id === a.id && !t.done);
      if (!todo) throw new InputError("待办不存在或已完成。");
      return write("complete", "/todos/complete", a, todo);
    },
    "write",
  );
  tool(
    mcp,
    "deskling_sync_todo",
    "将已核对的外部状态同步到绑定的本地待办。只修改本机，需预览和确认。",
    {
      ...command,
      id: z.string().regex(/^[\w-]{1,64}$/),
      kind: z.enum(["feishu", "zentao", "mail"]),
      externalId: z.string().min(1).max(256),
      status: z.string().trim().min(1).max(80),
      done: z.boolean().optional(),
    },
    async (a) => {
      const expected = (await todos(a.id)).find((t) => t.id === a.id);
      const link = expected?.meta?.source;
      if (!expected || !link || link.id !== a.externalId || link.kind !== a.kind)
        throw new InputError("来源不匹配，请核对待办。");
      return write("sync", "/todos/sync", a, { expected, status: a.status, done: a.done });
    },
    "write",
  );
  tool(
    mcp,
    "deskling_notify",
    "预览并确认向本机提交通知。",
    { ...command, text },
    (a) => write("notify", "/notify", a, { text: a.text }),
    "write",
  );
  tool(
    mcp,
    "deskling_progress",
    "预览并确认显示工作进度气泡。",
    {
      ...command,
      text: text.max(180),
      percent: z.int().min(0).max(100),
      pet: z.enum(["pet", "pet-2", "pet-3"]).default("pet"),
    },
    (a) =>
      write("progress", `/say?pet=${a.pet}`, a, {
        text: `${a.percent}% · ${a.text}`,
        duration: 6000,
      }),
    "write",
  );
  return mcp;
}
