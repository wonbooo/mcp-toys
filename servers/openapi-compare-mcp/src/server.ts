import {
  comparison,
  configured,
  differences,
  endpoint,
  http,
  paging,
  parse,
  required,
  safe,
  server,
  short,
  tool,
} from "mcp-toys-kit";
import { InputError, pageOf } from "mcp-toys-operations";
import { z } from "zod";
import { load, render } from "./spec";
export function createServer() {
  const mcp = server("openapi-compare-mcp");
  tool(
    mcp,
    "api_catalog",
    "导入本地 OpenAPI / Swagger，按路径、操作名、标签或说明查找接口。",
    { ...paging, query: z.string().max(150).default("") },
    async (a) => {
      const spec = await load();
      const ops = spec
        .operations()
        .filter((op) => JSON.stringify(op).toLowerCase().includes(a.query.toLowerCase()));
      return safe({
        version: spec.raw.openapi ?? spec.raw.swagger,
        ...pageOf(ops, a.page, a.limit),
      });
    },
  );
  tool(
    mcp,
    "api_template",
    "生成参数和 JSON 请求体示例，不发起请求。",
    {
      method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"]),
      path: short,
    },
    async (a) => safe((await load()).template(a.method, a.path)),
  );
  tool(
    mcp,
    "api_compare",
    "仅向授权环境发送文档内允许的 GET，对比状态码和脱敏响应。",
    {
      path: short,
      values: z.record(short, z.string().max(500)).default({}),
      ...comparison,
      left: short,
      right: short,
    },
    async (a) => {
      const allow: unknown = JSON.parse(required("API_GET_ALLOW"));
      if (!Array.isArray(allow) || !allow.includes(a.path))
        throw new InputError("接口不在 API_GET_ALLOW 中。");
      const bases = configured("API_BASES");
      const tokens = process.env.API_TOKENS ? configured("API_TOKENS") : {};
      const { path, qs } = render((await load()).template("GET", a.path), a.values);
      const get = async (name: string) => {
        if (!Object.hasOwn(bases, name)) throw new InputError("未配置该环境。");
        const url = endpoint(bases[name] ?? "", path);
        url.search = qs.toString();
        const headers: Record<string, string> = { Accept: "application/json" };
        if (Object.hasOwn(tokens, name)) headers.Authorization = `Bearer ${tokens[name]}`;
        const res = await http(url, { headers });
        return { status: res.status, body: parse(res.body) };
      };
      if (!Object.hasOwn(bases, a.left) || !Object.hasOwn(bases, a.right) || a.left === a.right)
        throw new InputError("请选择两个不同的已配置环境。");
      const [l, r] = await Promise.all([get(a.left), get(a.right)]);
      const delta = differences(l, r, 80, a);
      const bothSuccessful = [l.status, r.status].every((code) => code >= 200 && code < 300);
      return {
        leftStatus: l.status,
        rightStatus: r.status,
        ...delta,
        equal: bothSuccessful ? delta.equal : null,
        bothSuccessful,
        partial: delta.partial || !bothSuccessful,
      };
    },
    "remote",
  );
  return mcp;
}
