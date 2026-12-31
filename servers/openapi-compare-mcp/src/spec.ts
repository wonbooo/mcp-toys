import { required } from "mcp-toys-kit";
import { decode, FileScope } from "mcp-toys-local";
import { InputError } from "mcp-toys-operations";

type Obj = Record<string, unknown>;
export function obj(v: unknown): Obj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
}
function list(v: unknown) {
  return Array.isArray(v) ? v : [];
}
export function load() {
  const root = new FileScope(process.env.OPENAPI_ROOT, "OPENAPI_ROOT", [".yaml", ".yml", ".json"]);
  return root.read(required("OPENAPI_FILE"), 3_000_000).then(({ bytes }) => {
    const source = decode(bytes, "utf-8");
    return new Spec(
      obj(source.trimStart().startsWith("{") ? JSON.parse(source) : Bun.YAML.parse(source)),
    );
  });
}
export class Spec {
  constructor(readonly raw: Obj) {
    if (!(String(raw.openapi).startsWith("3.") || String(raw.swagger) === "2.0") || !raw.paths)
      throw new InputError("请提供 OpenAPI 3 或 Swagger 2 文档。");
  }
  resolve(value: unknown, depth = 0): Obj {
    const schema = obj(value);
    if (typeof schema.$ref !== "string") return schema;
    if (depth > 12 || !schema.$ref.startsWith("#/"))
      throw new InputError("仅支持有限深度的文档内引用。");
    let v: unknown = this.raw;
    for (const key of schema.$ref.slice(2).split("/")) {
      const k = key.replaceAll("~1", "/").replaceAll("~0", "~");
      const row = obj(v);
      if (!Object.hasOwn(row, k)) throw new InputError("文档引用不存在。");
      v = row[k];
    }
    return this.resolve(v, depth + 1);
  }
  operations() {
    return Object.entries(obj(this.raw.paths)).flatMap(([path, group]) =>
      Object.entries(this.resolve(group))
        .filter(([key]) => /^(get|post|put|patch|delete|head|options|trace)$/i.test(key))
        .map(([verb, v]) => {
          const op = this.resolve(v);
          return {
            method: verb.toUpperCase(),
            path,
            id: op.operationId,
            summary: op.summary,
            tags: op.tags,
          };
        }),
    );
  }
  template(method: string, path: string) {
    const paths = obj(this.raw.paths);
    const group = this.resolve(Object.hasOwn(paths, path) ? paths[path] : null);
    const op = this.resolve(group[method.toLowerCase()]);
    if (!Object.keys(op).length) throw new InputError("文档中没有这个接口。");
    let remaining = 600;
    const example = (schema: unknown, depth = 0): unknown => {
      if (--remaining < 0) throw new InputError("参数结构过大。");
      if (depth > 7) return null;
      const s = this.resolve(schema);
      if (s.writeOnly || s.format === "password") return "[请填写]";
      const known = s.example ?? s.default ?? list(s.enum)[0];
      if (known !== undefined) return known;
      if (s.oneOf || s.anyOf) return example(list(s.oneOf ?? s.anyOf)[0], depth + 1);
      if (s.allOf)
        return Object.fromEntries(
          list(s.allOf).flatMap((item) => Object.entries(obj(example(item, depth + 1)))),
        );
      if (s.type === "array" || s.items) return [example(s.items, depth + 1)];
      if (s.type === "object" || s.properties)
        return Object.fromEntries(
          Object.entries(obj(s.properties))
            .filter(([, v]) => !this.resolve(v).readOnly)
            .map(([k, v]) => [k, example(v, depth + 1)]),
        );
      return s.type === "integer" || s.type === "number"
        ? (s.minimum ?? 0)
        : s.type === "boolean"
          ? false
          : "";
    };
    const parameters = new Map<string, Obj>();
    for (const entry of [...list(group.parameters), ...list(op.parameters)]) {
      const p = this.resolve(entry);
      if (typeof p.name === "string") parameters.set(`${p.in}.${p.name}`, p);
    }
    const params = [...parameters.values()].map((p) => ({
      name: p.name,
      in: p.in,
      required: p.required === true,
      description: p.description,
      example: /auth|token|cookie|password|api[-_]?key/i.test(String(p.name))
        ? "[请在本地配置]"
        : (p.example ?? example(p.schema ?? p)),
    }));
    const request = this.resolve(op.requestBody);
    const body = obj(obj(request.content)["application/json"]);
    return {
      method,
      path,
      parameters: params,
      body: body.schema ? example(body.schema) : params.find((p) => p.in === "body")?.example,
      requiredBody: list(this.resolve(body.schema).required),
      responses: Object.keys(obj(op.responses)),
    };
  }
}
export function render(template: ReturnType<Spec["template"]>, values: Record<string, string>) {
  const qs = new URLSearchParams();
  const allowed = new Set<string>();
  for (const param of template.parameters) {
    const name = String(param.name);
    if (param.in !== "query" && param.in !== "path") continue;
    if (/auth|token|cookie|passw|secret|api[-_]?key/i.test(name))
      throw new InputError("接口含敏感参数，禁止通过工具传入凭据。");
    allowed.add(name);
    if (!Object.hasOwn(values, name)) {
      if (param.required) throw new InputError("缺少必需参数。");
      continue;
    }
    if (param.in === "query") qs.set(name, values[name] ?? "");
  }
  if (Object.keys(values).some((n) => !allowed.has(n)))
    throw new InputError("参数未在接口中声明。");
  const path = template.path.replace(/\{([^{}]+)\}/g, (_, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (!value || !allowed.has(name) || !/^[\p{L}\p{N}_-]+$/u.test(value))
      throw new InputError("路径参数仅支持文字、数字、下划线或短横线。");
    return encodeURIComponent(value);
  });
  if (/[%{}]/.test(template.path.replace(/\{[^{}]+\}/g, "")))
    throw new InputError("不支持该路径格式。");
  return { path, qs };
}
