import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

interface Schema {
  type?: string;
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
}

interface Parameter {
  name?: string;
  in?: string;
  required?: boolean;
  description?: string;
  schema?: Schema;
}

interface Operation {
  tags?: string[];
  summary?: string;
  parameters?: Parameter[];
  requestBody?: {
    content?: Record<string, { schema?: Schema }>;
  };
  responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>;
}

interface Spec {
  paths?: Record<string, Record<string, unknown>>;
}

interface EndpointQueryParam {
  name: string;
  required: boolean;
  type?: string;
  description?: string;
}

interface EndpointBodyField {
  name: string;
  required: boolean;
  type?: string;
  description?: string;
}

interface EndpointSpec {
  id: string;
  method: string;
  path: string;
  tag: string;
  summary: string;
  pathParams: string[];
  queryParams: EndpointQueryParam[];
  bodyFields: EndpointBodyField[];
  collectionKey?: string;
}

const METHODS = ["get", "post", "put", "delete", "patch"] as const;
const VERBS = new Set(["login", "start", "finish", "close", "activate", "resolve", "change"]);
const COLLECTION_KEY_OVERRIDES: Record<string, string> = {
  "products.systems": "systems",
};

const specPath = process.argv[2] ?? process.env.ZENTAO_OPENAPI;
if (!specPath) {
  console.error(
    "用法: bun run scripts/generate-endpoints.ts <zentao-openapi.json>（或设置 ZENTAO_OPENAPI）",
  );
  process.exit(1);
}

const spec = JSON.parse(readFileSync(specPath, "utf8")) as Spec;
const endpoints: EndpointSpec[] = [];
const seen = new Map<string, string>();

for (const [rawPath, pathItem] of Object.entries(spec.paths ?? {})) {
  const pathParams = [...rawPath.matchAll(/:([A-Za-z0-9_]+)/g)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
  const path = rawPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
  const pathLevelParams = Array.isArray(pathItem.parameters)
    ? (pathItem.parameters as Parameter[])
    : [];
  const lastRawSegment = rawPath.split("/").filter(Boolean).at(-1) ?? "";
  const resource = rawPath.split("/").filter(Boolean)[0] ?? "";

  for (const method of METHODS) {
    const rawOperation = pathItem[method];
    if (!rawOperation || typeof rawOperation !== "object" || Array.isArray(rawOperation)) continue;
    const operation = rawOperation as Operation;

    const id = endpointId(rawPath, method);
    const signature = `${method.toUpperCase()} ${rawPath}`;
    const existing = seen.get(id);
    if (existing) {
      throw new Error(`端点 ID 冲突：${id} 同时对应 ${existing} 和 ${signature}`);
    }
    seen.set(id, signature);

    const queryParams = uniqueQueryParams([...pathLevelParams, ...(operation.parameters ?? [])]);
    const bodyFields = bodyFieldsOf(operation);
    const collectionKey =
      COLLECTION_KEY_OVERRIDES[id] ?? collectionKeyOf(operation, method, lastRawSegment);

    endpoints.push({
      id,
      method: method.toUpperCase(),
      path,
      tag: operation.tags?.[0] ?? resource,
      summary: operation.summary ?? "",
      pathParams,
      queryParams,
      bodyFields,
      ...(collectionKey ? { collectionKey } : {}),
    });
  }
}

if (endpoints.length === 0) {
  throw new Error("没有从 OpenAPI 中读到任何端点");
}

endpoints.sort((a, b) => a.tag.localeCompare(b.tag) || a.id.localeCompare(b.id));

const outputPath = resolve(import.meta.dir, "../src/endpoints.generated.ts");
writeFileSync(outputPath, render(endpoints), "utf8");
console.log(
  `生成 ${endpoints.length} 个端点 -> ${outputPath}（GET ${endpoints.filter((e) => e.method === "GET").length}，写 ${endpoints.filter((e) => e.method !== "GET").length}）`,
);

function endpointId(rawPath: string, method: string): string {
  const segments = rawPath.split("/").filter(Boolean);
  const resource = segments[0] ?? "";
  const last = segments.at(-1) ?? "";
  const prior = segments.at(-2) ?? "";

  if (resource === "files" && method === "post") return "files.rename";
  if (resource === "files" && method === "get" && last.startsWith(":")) return "files.get";
  if (last.startsWith(":")) {
    return `${resource}.${actionForMethod(method, true)}`;
  }
  if (VERBS.has(last)) {
    return `${resource}.${last}`;
  }
  if (prior.startsWith(":")) {
    return `${resource}.${last}`;
  }
  return `${resource}.${actionForMethod(method, false)}`;
}

function actionForMethod(method: string, item: boolean): string {
  if (method === "get") return item ? "get" : "list";
  if (method === "post") return "create";
  if (method === "put") return "update";
  if (method === "delete") return "delete";
  return "patch";
}

function uniqueQueryParams(parameters: Parameter[]): EndpointQueryParam[] {
  const seenNames = new Set<string>();
  const result: EndpointQueryParam[] = [];
  for (const parameter of parameters) {
    if (parameter.in !== "query" || typeof parameter.name !== "string") continue;
    if (seenNames.has(parameter.name)) continue;
    seenNames.add(parameter.name);
    result.push({
      name: parameter.name,
      required: Boolean(parameter.required),
      ...(parameter.schema?.type ? { type: parameter.schema.type } : {}),
      ...(parameter.description ? { description: parameter.description } : {}),
    });
  }
  return result;
}

function bodyFieldsOf(operation: Operation): EndpointBodyField[] {
  const schema = operation.requestBody?.content?.["application/json"]?.schema;
  if (!schema?.properties) return [];
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties).map(([name, field]) => ({
    name,
    required: required.has(name),
    ...(field.type ? { type: field.type } : {}),
    ...(field.description ? { description: field.description } : {}),
  }));
}

function collectionKeyOf(
  operation: Operation,
  method: string,
  lastRawSegment: string,
): string | undefined {
  if (method !== "get") return undefined;
  if (lastRawSegment.startsWith(":")) return undefined;
  const schema = operation.responses?.["200"]?.content?.["application/json"]?.schema;
  const properties = schema?.properties ?? {};
  for (const [name, field] of Object.entries(properties)) {
    if (name === "actions") continue;
    if (field.type === "array") return name;
  }
  return undefined;
}

function render(items: EndpointSpec[]): string {
  const lines: string[] = [];
  lines.push(`// Generated from Zentao v2 OpenAPI. Do not edit manually.`);
  lines.push(`// Regenerate with: bun run scripts/generate-endpoints.ts <zentao-openapi.json>`);
  lines.push(`import type { EndpointBodyField, EndpointQueryParam } from "./endpoint-types.ts";`);
  lines.push(`import type { HttpMethod } from "./http.ts";`);
  lines.push("");
  lines.push(`export const ENDPOINT_IDS = [`);
  for (const item of items) lines.push(`  ${JSON.stringify(item.id)},`);
  lines.push(`] as const;`);
  lines.push("");
  lines.push(`export type EndpointId = (typeof ENDPOINT_IDS)[number];`);
  lines.push("");
  lines.push(`export interface EndpointSpec {`);
  lines.push(`  id: EndpointId;`);
  lines.push(`  method: HttpMethod;`);
  lines.push(`  path: string;`);
  lines.push(`  tag: string;`);
  lines.push(`  summary: string;`);
  lines.push(`  pathParams: string[];`);
  lines.push(`  queryParams: EndpointQueryParam[];`);
  lines.push(`  bodyFields: EndpointBodyField[];`);
  lines.push(`  collectionKey?: string;`);
  lines.push(`}`);
  lines.push("");
  lines.push(`export const ENDPOINTS: readonly EndpointSpec[] = [`);
  for (const item of items) {
    lines.push(`  {`);
    lines.push(`    id: ${JSON.stringify(item.id)},`);
    lines.push(`    method: ${JSON.stringify(item.method)},`);
    lines.push(`    path: ${JSON.stringify(item.path)},`);
    lines.push(`    tag: ${JSON.stringify(item.tag)},`);
    lines.push(`    summary: ${JSON.stringify(item.summary)},`);
    lines.push(`    pathParams: ${JSON.stringify(item.pathParams)},`);
    lines.push(`    queryParams: [`);
    for (const parameter of item.queryParams) {
      lines.push(`      ${JSON.stringify(parameter)},`);
    }
    lines.push(`    ],`);
    lines.push(`    bodyFields: [`);
    for (const field of item.bodyFields) {
      lines.push(`      ${JSON.stringify(field)},`);
    }
    lines.push(`    ],`);
    if (item.collectionKey) {
      lines.push(`    collectionKey: ${JSON.stringify(item.collectionKey)},`);
    }
    lines.push(`  },`);
  }
  lines.push(`];`);
  lines.push("");
  lines.push(`export const ENDPOINT_BY_ID: Record<EndpointId, EndpointSpec> = Object.fromEntries(`);
  lines.push(`  ENDPOINTS.map((endpoint) => [endpoint.id, endpoint]),`);
  lines.push(`) as Record<EndpointId, EndpointSpec>;`);
  lines.push("");
  lines.push(`export function isEndpointId(value: string): value is EndpointId {`);
  lines.push(`  return Object.hasOwn(ENDPOINT_BY_ID, value);`);
  lines.push(`}`);
  lines.push("");
  lines.push(`export const READ_ENDPOINT_IDS = [`);
  for (const item of items.filter((endpoint) => endpoint.method === "GET")) {
    lines.push(`  ${JSON.stringify(item.id)},`);
  }
  lines.push(`] as const;`);
  lines.push("");
  lines.push(`export const WRITE_ENDPOINT_IDS = [`);
  for (const item of items.filter((endpoint) => endpoint.method !== "GET")) {
    lines.push(`  ${JSON.stringify(item.id)},`);
  }
  lines.push(`] as const;`);
  lines.push("");
  return lines.join("\n");
}
