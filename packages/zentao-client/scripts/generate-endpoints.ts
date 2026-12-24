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

interface LegacyEndpoint {
  id: string;
  method: string;
  path: string;
  pathParams: string[];
}

const METHODS = ["get", "post", "put", "delete", "patch"] as const;
const COLLECTION_KEY_OVERRIDES: Record<string, string> = {
  "products.systems": "systems",
};

const LEGACY_ENDPOINTS: LegacyEndpoint[] = [
  { id: "bugs.activate", method: "PUT", path: "/bugs/{bugID}/activate", pathParams: ["bugID"] },
  { id: "bugs.close", method: "PUT", path: "/bugs/{bugID}/close", pathParams: ["bugID"] },
  { id: "bugs.create", method: "POST", path: "/bugs", pathParams: [] },
  { id: "bugs.delete", method: "DELETE", path: "/bugs/{bugID}", pathParams: ["bugID"] },
  { id: "bugs.get", method: "GET", path: "/bugs/{bugID}", pathParams: ["bugID"] },
  { id: "bugs.resolve", method: "PUT", path: "/bugs/{bugID}/resolve", pathParams: ["bugID"] },
  { id: "bugs.update", method: "PUT", path: "/bugs/{bugID}", pathParams: ["bugID"] },
  {
    id: "executions.bugs",
    method: "GET",
    path: "/executions/{executionID}/bugs",
    pathParams: ["executionID"],
  },
  {
    id: "products.bugs",
    method: "GET",
    path: "/products/{productID}/bugs",
    pathParams: ["productID"],
  },
  {
    id: "projects.bugs",
    method: "GET",
    path: "/projects/{projectID}/bugs",
    pathParams: ["projectID"],
  },
  { id: "builds.create", method: "POST", path: "/builds", pathParams: [] },
  { id: "builds.delete", method: "DELETE", path: "/builds/{buildID}", pathParams: ["buildID"] },
  { id: "builds.update", method: "PUT", path: "/builds/{buildID}", pathParams: ["buildID"] },
  {
    id: "executions.builds",
    method: "GET",
    path: "/executions/{executionID}/builds",
    pathParams: ["executionID"],
  },
  {
    id: "projects.builds",
    method: "GET",
    path: "/projects/{projectID}/builds",
    pathParams: ["projectID"],
  },
  { id: "epics.activate", method: "PUT", path: "/epics/{epicID}/activate", pathParams: ["epicID"] },
  { id: "epics.change", method: "PUT", path: "/epics/{epicID}/change", pathParams: ["epicID"] },
  { id: "epics.close", method: "PUT", path: "/epics/{epicID}/close", pathParams: ["epicID"] },
  { id: "epics.create", method: "POST", path: "/epics", pathParams: [] },
  { id: "epics.delete", method: "DELETE", path: "/epics/{epicID}", pathParams: ["epicID"] },
  { id: "epics.get", method: "GET", path: "/epics/{storyID}", pathParams: ["storyID"] },
  { id: "epics.update", method: "PUT", path: "/epics/{epicID}", pathParams: ["epicID"] },
  {
    id: "products.epics",
    method: "GET",
    path: "/products/{productID}/epics",
    pathParams: ["productID"],
  },
  { id: "executions.create", method: "POST", path: "/executions", pathParams: [] },
  {
    id: "executions.delete",
    method: "DELETE",
    path: "/executions/{executionID}",
    pathParams: ["executionID"],
  },
  {
    id: "executions.get",
    method: "GET",
    path: "/executions/{executionID}",
    pathParams: ["executionID"],
  },
  { id: "executions.list", method: "GET", path: "/executions", pathParams: [] },
  {
    id: "executions.update",
    method: "PUT",
    path: "/executions/{executionID}",
    pathParams: ["executionID"],
  },
  {
    id: "projects.executions",
    method: "GET",
    path: "/projects/{projectID}/executions",
    pathParams: ["projectID"],
  },
  {
    id: "feedbacks.activate",
    method: "PUT",
    path: "/feedbacks/{feedbackID}/activate",
    pathParams: ["feedbackID"],
  },
  {
    id: "feedbacks.close",
    method: "PUT",
    path: "/feedbacks/{feedbackID}/close",
    pathParams: ["feedbackID"],
  },
  { id: "feedbacks.create", method: "POST", path: "/feedbacks", pathParams: [] },
  {
    id: "feedbacks.delete",
    method: "DELETE",
    path: "/feedbacks/{feedbackID}",
    pathParams: ["feedbackID"],
  },
  {
    id: "feedbacks.get",
    method: "GET",
    path: "/feedbacks/{feedbackID}",
    pathParams: ["feedbackID"],
  },
  {
    id: "feedbacks.update",
    method: "PUT",
    path: "/feedbacks/{feedbackID}",
    pathParams: ["feedbackID"],
  },
  {
    id: "products.feedbacks",
    method: "GET",
    path: "/products/{productID}/feedbacks",
    pathParams: ["productID"],
  },
  { id: "files.delete", method: "DELETE", path: "/files/{fileID}", pathParams: ["fileID"] },
  { id: "files.rename", method: "PUT", path: "/files/{fileID}", pathParams: ["fileID"] },
  { id: "products.create", method: "POST", path: "/products", pathParams: [] },
  {
    id: "products.delete",
    method: "DELETE",
    path: "/products/{productID}",
    pathParams: ["productID"],
  },
  { id: "products.get", method: "GET", path: "/products/{productID}", pathParams: ["productID"] },
  { id: "products.list", method: "GET", path: "/products", pathParams: [] },
  {
    id: "products.update",
    method: "PUT",
    path: "/products/{productID}",
    pathParams: ["productID"],
  },
  {
    id: "programs.products",
    method: "GET",
    path: "/programs/{programID}/products",
    pathParams: ["programID"],
  },
  { id: "productplans.create", method: "POST", path: "/productplans", pathParams: [] },
  {
    id: "productplans.delete",
    method: "DELETE",
    path: "/productplans/{productplanID}",
    pathParams: ["productplanID"],
  },
  { id: "productplans.get", method: "GET", path: "/productplans/{planID}", pathParams: ["planID"] },
  {
    id: "productplans.update",
    method: "PUT",
    path: "/productplans/{productplanID}",
    pathParams: ["productplanID"],
  },
  {
    id: "products.productplans",
    method: "GET",
    path: "/products/{productID}/productplans",
    pathParams: ["productID"],
  },
  { id: "programs.create", method: "POST", path: "/programs", pathParams: [] },
  {
    id: "programs.delete",
    method: "DELETE",
    path: "/programs/{programID}",
    pathParams: ["programID"],
  },
  { id: "programs.get", method: "GET", path: "/programs/{programID}", pathParams: ["programID"] },
  { id: "programs.list", method: "GET", path: "/programs", pathParams: [] },
  {
    id: "programs.update",
    method: "PUT",
    path: "/programs/{programID}",
    pathParams: ["programID"],
  },
  {
    id: "programs.projects",
    method: "GET",
    path: "/programs/{programID}/projects",
    pathParams: ["programID"],
  },
  { id: "projects.create", method: "POST", path: "/projects", pathParams: [] },
  {
    id: "projects.delete",
    method: "DELETE",
    path: "/projects/{projectID}",
    pathParams: ["projectID"],
  },
  { id: "projects.list", method: "GET", path: "/projects", pathParams: [] },
  {
    id: "projects.update",
    method: "PUT",
    path: "/projects/{projectID}",
    pathParams: ["projectID"],
  },
  {
    id: "products.releases",
    method: "GET",
    path: "/products/{productID}/releases",
    pathParams: ["productID"],
  },
  { id: "releases.create", method: "POST", path: "/releases", pathParams: [] },
  {
    id: "releases.delete",
    method: "DELETE",
    path: "/releases/{releasID}",
    pathParams: ["releasID"],
  },
  { id: "releases.update", method: "PUT", path: "/releases/{releasID}", pathParams: ["releasID"] },
  {
    id: "products.requirements",
    method: "GET",
    path: "/products/{productID}/requirements",
    pathParams: ["productID"],
  },
  {
    id: "requirements.activate",
    method: "PUT",
    path: "/requirements/{requirementID}/activate",
    pathParams: ["requirementID"],
  },
  {
    id: "requirements.change",
    method: "PUT",
    path: "/requirements/{requirementID}/change",
    pathParams: ["requirementID"],
  },
  {
    id: "requirements.close",
    method: "PUT",
    path: "/requirements/{requirementID}/close",
    pathParams: ["requirementID"],
  },
  { id: "requirements.create", method: "POST", path: "/requirements", pathParams: [] },
  {
    id: "requirements.delete",
    method: "DELETE",
    path: "/requirements/{requirementID}",
    pathParams: ["requirementID"],
  },
  {
    id: "requirements.get",
    method: "GET",
    path: "/requirements/{storyID}",
    pathParams: ["storyID"],
  },
  {
    id: "requirements.update",
    method: "PUT",
    path: "/requirements/{requirementID}",
    pathParams: ["requirementID"],
  },
  {
    id: "executions.stories",
    method: "GET",
    path: "/executions/{executionID}/stories",
    pathParams: ["executionID"],
  },
  {
    id: "products.stories",
    method: "GET",
    path: "/products/{productID}/stories",
    pathParams: ["productID"],
  },
  {
    id: "projects.stories",
    method: "GET",
    path: "/projects/{projectID}/stories",
    pathParams: ["projectID"],
  },
  {
    id: "stories.activate",
    method: "PUT",
    path: "/stories/{storyID}/activate",
    pathParams: ["storyID"],
  },
  {
    id: "stories.change",
    method: "PUT",
    path: "/stories/{storyID}/change",
    pathParams: ["storyID"],
  },
  { id: "stories.close", method: "PUT", path: "/stories/{storyID}/close", pathParams: ["storyID"] },
  { id: "stories.create", method: "POST", path: "/stories", pathParams: [] },
  { id: "stories.delete", method: "DELETE", path: "/stories/{storyID}", pathParams: ["storyID"] },
  { id: "stories.get", method: "GET", path: "/stories/{storyID}", pathParams: ["storyID"] },
  { id: "stories.update", method: "PUT", path: "/stories/{storyID}", pathParams: ["storyID"] },
  {
    id: "products.systems",
    method: "GET",
    path: "/products/{productID}/systems",
    pathParams: ["productID"],
  },
  { id: "systems.create", method: "POST", path: "/systems", pathParams: [] },
  { id: "systems.update", method: "PUT", path: "/systems/{systemID}", pathParams: ["systemID"] },
  {
    id: "executions.tasks",
    method: "GET",
    path: "/executions/{executionID}/tasks",
    pathParams: ["executionID"],
  },
  { id: "tasks.activate", method: "PUT", path: "/tasks/{taskID}/activate", pathParams: ["taskID"] },
  { id: "tasks.close", method: "PUT", path: "/tasks/{taskID}/close", pathParams: ["taskID"] },
  { id: "tasks.create", method: "POST", path: "/tasks", pathParams: [] },
  { id: "tasks.delete", method: "DELETE", path: "/tasks/{taskID}", pathParams: ["taskID"] },
  { id: "tasks.finish", method: "PUT", path: "/tasks/{taskID}/finish", pathParams: ["taskID"] },
  { id: "tasks.get", method: "GET", path: "/tasks/{taskID}", pathParams: ["taskID"] },
  { id: "tasks.start", method: "PUT", path: "/tasks/{taskID}/start", pathParams: ["taskID"] },
  { id: "tasks.update", method: "PUT", path: "/tasks/{taskID}", pathParams: ["taskID"] },
  {
    id: "executions.testcases",
    method: "GET",
    path: "/executions/{executionID}/testcases",
    pathParams: ["executionID"],
  },
  {
    id: "products.testcases",
    method: "GET",
    path: "/products/{productID}/testcases",
    pathParams: ["productID"],
  },
  {
    id: "projects.testcases",
    method: "GET",
    path: "/projects/{projectID}/testcases",
    pathParams: ["projectID"],
  },
  { id: "testcases.create", method: "POST", path: "/testcases", pathParams: [] },
  {
    id: "testcases.delete",
    method: "DELETE",
    path: "/testcases/{testcasID}",
    pathParams: ["testcasID"],
  },
  { id: "testcases.get", method: "GET", path: "/testcases/{caseID}", pathParams: ["caseID"] },
  {
    id: "testcases.update",
    method: "PUT",
    path: "/testcases/{testcasID}",
    pathParams: ["testcasID"],
  },
  {
    id: "executions.testtasks",
    method: "GET",
    path: "/executions/{executionID}/testtasks",
    pathParams: ["executionID"],
  },
  {
    id: "products.testtasks",
    method: "GET",
    path: "/products/{productID}/testtasks",
    pathParams: ["productID"],
  },
  {
    id: "projects.testtasks",
    method: "GET",
    path: "/projects/{projectID}/testtasks",
    pathParams: ["projectID"],
  },
  { id: "testtasks.create", method: "POST", path: "/testtasks", pathParams: [] },
  {
    id: "testtasks.delete",
    method: "DELETE",
    path: "/testtasks/{testtaskID}",
    pathParams: ["testtaskID"],
  },
  {
    id: "testtasks.update",
    method: "PUT",
    path: "/testtasks/{testtaskID}",
    pathParams: ["testtaskID"],
  },
  {
    id: "products.tickets",
    method: "GET",
    path: "/products/{productID}/tickets",
    pathParams: ["productID"],
  },
  {
    id: "tickets.activate",
    method: "PUT",
    path: "/tickets/{ticketID}/activate",
    pathParams: ["ticketID"],
  },
  {
    id: "tickets.close",
    method: "PUT",
    path: "/tickets/{ticketID}/close",
    pathParams: ["ticketID"],
  },
  { id: "tickets.create", method: "POST", path: "/tickets", pathParams: [] },
  { id: "tickets.delete", method: "DELETE", path: "/tickets/{ticketID}", pathParams: ["ticketID"] },
  { id: "tickets.get", method: "GET", path: "/tickets/{ticketID}", pathParams: ["ticketID"] },
  { id: "tickets.update", method: "PUT", path: "/tickets/{ticketID}", pathParams: ["ticketID"] },
  { id: "users.login", method: "POST", path: "/users/login", pathParams: [] },
  { id: "users.create", method: "POST", path: "/users", pathParams: [] },
  { id: "users.delete", method: "DELETE", path: "/users/{userID}", pathParams: ["userID"] },
  { id: "users.get", method: "GET", path: "/users/{userID}", pathParams: ["userID"] },
  { id: "users.list", method: "GET", path: "/users", pathParams: [] },
  { id: "users.update", method: "PUT", path: "/users/{userID}", pathParams: ["userID"] },
];

const LEGACY_BY_SIGNATURE = new Map(
  LEGACY_ENDPOINTS.filter((item) => item.id !== "files.rename").map((item) => [
    `${item.method} ${normalizePath(item.path)}`,
    item,
  ]),
);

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
  const normalizedRawPath = rawPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
  const pathLevelParams = Array.isArray(pathItem.parameters)
    ? (pathItem.parameters as Parameter[])
    : [];
  const lastRawSegment = normalizedRawPath.split("/").filter(Boolean).at(-1) ?? "";
  const resource = normalizedRawPath.split("/").filter(Boolean)[0] ?? "";

  for (const method of METHODS) {
    const rawOperation = pathItem[method];
    if (!rawOperation || typeof rawOperation !== "object" || Array.isArray(rawOperation)) continue;
    if (normalizedRawPath === "/files" && method === "post") continue;
    const operation = rawOperation as Operation;
    const signature = `${method.toUpperCase()} ${normalizedRawPath}`;
    const legacy = LEGACY_BY_SIGNATURE.get(
      `${method.toUpperCase()} ${normalizePath(normalizedRawPath)}`,
    );
    const pathParams = pathParamsOf(normalizedRawPath);
    const remapped = remapPath(normalizedRawPath, pathParams, legacy?.pathParams);
    const id =
      method === "put" && normalizedRawPath === "/files/{fileID}"
        ? "files.rename"
        : (legacy?.id ?? generatedId(normalizedRawPath, method));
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
      path: remapped.path,
      tag: operation.tags?.[0] ?? resource,
      summary: operation.summary ?? "",
      pathParams: remapped.pathParams,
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

function normalizePath(path: string): string {
  return path.replace(/\{[^}]+\}/g, "{}");
}

function pathParamsOf(path: string): string[] {
  return [...path.matchAll(/\{([A-Za-z0-9_]+)\}/g)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

function remapPath(
  path: string,
  pathParams: string[],
  legacyParams: string[] | undefined,
): { path: string; pathParams: string[] } {
  if (!legacyParams || legacyParams.length !== pathParams.length) {
    return { path, pathParams };
  }
  let nextPath = path;
  const nextParams: string[] = [];
  for (const [index, current] of pathParams.entries()) {
    const legacy = legacyParams[index] ?? current;
    nextPath = nextPath.split(`{${current}}`).join(`{${legacy}}`);
    nextParams.push(legacy);
  }
  return { path: nextPath, pathParams: nextParams };
}

function generatedId(path: string, method: string): string {
  const parts = path
    .split("/")
    .filter(Boolean)
    .map((segment) =>
      segment.startsWith("{") && segment.endsWith("}")
        ? "id"
        : segment.replace(/[^A-Za-z0-9]+/g, "_"),
    );
  return `${method}.${parts.join(".")}`;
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
  if (lastRawSegment.startsWith("{") && lastRawSegment.endsWith("}")) return undefined;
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
