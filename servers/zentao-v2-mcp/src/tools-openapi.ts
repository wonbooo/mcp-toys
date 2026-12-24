import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ENDPOINTS, type EndpointSpec } from "zentao-client";
import { z } from "zod";
import type { ZentaoDomain } from "./client/domain.ts";
import { runTool } from "./mcp-helpers.ts";
import { runWrite } from "./write.ts";

const GENERATED_ID = /^(get|post|put|delete|patch)\./;
const SKIP_IDS = new Set(["users.login"]);
const pathValue = z.union([z.number(), z.string().min(1)]);
const querySchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional();
const bodySchema = z.record(z.string(), z.unknown()).optional();
const read = { readOnlyHint: true, openWorldHint: true };
const write = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };
const UNVERIFIED = "来自当前官方 v2 OpenAPI。开源实例可能未开放该模块。未在真实禅道验证。";

export function openApiToolName(endpoint: EndpointSpec): string {
  return `zentao_${endpoint.id.replace(/[^A-Za-z0-9]+/g, "_")}`;
}

export function listOpenApiToolNames(): string[] {
  return ENDPOINTS.filter(shouldRegister).map(openApiToolName).sort();
}

export function registerOpenApiTools(
  server: McpServer,
  domain: ZentaoDomain,
  options: { enableWrite: boolean },
): void {
  for (const endpoint of ENDPOINTS) {
    if (!shouldRegister(endpoint)) continue;
    const name = openApiToolName(endpoint);
    const inputSchema = schemaOf(endpoint);
    if (endpoint.method === "GET") {
      server.registerTool(
        name,
        {
          title: endpoint.summary || endpoint.id,
          description: `${endpoint.summary || endpoint.id}。调用 ${endpoint.method} ${endpoint.path}。${UNVERIFIED}`,
          inputSchema,
          annotations: read,
        },
        async (args) =>
          runTool(() =>
            domain.callEndpoint(endpoint.id, {
              pathParams: pathParamsOf(endpoint, args),
              query: queryOf(args),
            }),
          ),
      );
      continue;
    }
    server.registerTool(
      name,
      {
        title: endpoint.summary || endpoint.id,
        description: `${endpoint.summary || endpoint.id}。调用 ${endpoint.method} ${endpoint.path}。需要写模式和 confirm=true。${UNVERIFIED}`,
        inputSchema,
        annotations: write,
      },
      async (args) =>
        runWrite(
          options.enableWrite,
          typeof args.confirm === "boolean" ? args.confirm : undefined,
          {
            action: endpoint.id,
            method: endpoint.method,
            path: endpoint.path,
            pathParams: pathParamsOf(endpoint, args),
          },
          () =>
            domain.callEndpoint(endpoint.id, {
              pathParams: pathParamsOf(endpoint, args),
              query: queryOf(args),
              body: args.body,
            }),
        ),
    );
  }
}

function shouldRegister(endpoint: EndpointSpec): boolean {
  if (endpoint.apiVersion === "v1") return false;
  if (SKIP_IDS.has(endpoint.id)) return false;
  return GENERATED_ID.test(endpoint.id);
}

function schemaOf(endpoint: EndpointSpec): Record<string, z.ZodTypeAny> {
  const schema: Record<string, z.ZodTypeAny> = {};
  for (const name of endpoint.pathParams) {
    schema[name] = pathValue;
  }
  if (endpoint.queryParams.length > 0) schema.query = querySchema;
  if (endpoint.method !== "GET") {
    schema.body = bodySchema;
    schema.confirm = z.boolean().optional();
  }
  return schema;
}

function pathParamsOf(
  endpoint: EndpointSpec,
  args: Record<string, unknown>,
): Record<string, string | number> {
  const pathParams: Record<string, string | number> = {};
  for (const name of endpoint.pathParams) {
    const value = args[name];
    if (typeof value === "number" || typeof value === "string") pathParams[name] = value;
  }
  return pathParams;
}

function queryOf(
  args: Record<string, unknown>,
): Record<string, string | number | boolean> | undefined {
  return isQuery(args.query) ? args.query : undefined;
}

function isQuery(value: unknown): value is Record<string, string | number | boolean> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
