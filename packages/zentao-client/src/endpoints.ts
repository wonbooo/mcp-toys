import type { EndpointBodyField, EndpointQueryParam } from "./endpoint-types.ts";
import {
  ENDPOINTS as GENERATED_ENDPOINTS,
  type EndpointSpec as GeneratedEndpointSpec,
} from "./endpoints.generated.ts";
import { V1_ENDPOINTS } from "./endpoints.v1.ts";
import type { HttpMethod } from "./http.ts";

export type { EndpointBodyField, EndpointQueryParam };

const PAGE_QUERY: EndpointQueryParam[] = [
  { name: "recPerPage", required: false, type: "string", description: "每页数量，不超过1000" },
  { name: "pageID", required: false, type: "string", description: "页码，从第1页开始" },
];

const FIELD_DESCRIPTION_FIXES: Record<string, Record<string, string>> = {
  "tasks.start": { assignedTo: "指派给" },
  "tasks.finish": { assignedTo: "指派给" },
  "programs.create": { PM: "项目集负责人" },
  "programs.update": { PM: "项目集负责人" },
};

const EXTRA_ENDPOINTS: EndpointSpec[] = [
  {
    id: "files.upload",
    method: "POST",
    path: "/files",
    tag: "File",
    summary: "上传附件，使用表单方式提交",
    pathParams: [],
    queryParams: [],
    bodyFields: [
      { name: "file", required: true, type: "file", description: "本地文件" },
      {
        name: "objectType",
        required: true,
        type: "string",
        description: "关联对象类型(bug 缺陷 | story 需求 | task 任务 | testcase 用例)",
      },
      { name: "objectID", required: true, type: "integer", description: "关联对象ID" },
    ],
    multipart: true,
  },
  {
    id: "files.get",
    method: "GET",
    path: "/files/{fileID}",
    tag: "File",
    summary: "获取附件元数据",
    pathParams: ["fileID"],
    queryParams: [],
    bodyFields: [],
  },
  {
    id: "files.read",
    method: "GET",
    path: "/files/{fileID}/read",
    tag: "File",
    summary: "读取附件内容",
    pathParams: ["fileID"],
    queryParams: [],
    bodyFields: [],
    binary: true,
  },
];

export interface EndpointSpec {
  id: string;
  method: HttpMethod;
  path: string;
  tag: string;
  summary: string;
  pathParams: string[];
  queryParams: EndpointQueryParam[];
  bodyFields: EndpointBodyField[];
  collectionKey?: string;
  multipart?: boolean;
  binary?: boolean;
  apiVersion?: "v1" | "v2";
}

function withPagination(endpoint: GeneratedEndpointSpec): EndpointSpec {
  if (endpoint.method !== "GET" || !endpoint.collectionKey) return { ...endpoint };
  const names = new Set(endpoint.queryParams.map((param) => param.name));
  const extra = PAGE_QUERY.filter((param) => !names.has(param.name));
  if (extra.length === 0) return { ...endpoint };
  return { ...endpoint, queryParams: [...endpoint.queryParams, ...extra] };
}

function withFieldFixes(endpoint: EndpointSpec): EndpointSpec {
  const fixes = FIELD_DESCRIPTION_FIXES[endpoint.id];
  if (!fixes) return endpoint;
  return {
    ...endpoint,
    bodyFields: endpoint.bodyFields.map((field) =>
      fixes[field.name] ? { ...field, description: fixes[field.name] } : field,
    ),
  };
}

export const ENDPOINTS: readonly EndpointSpec[] = [
  ...GENERATED_ENDPOINTS.map((endpoint) => withFieldFixes(withPagination(endpoint))),
  ...EXTRA_ENDPOINTS,
  ...V1_ENDPOINTS,
].sort((a, b) => a.tag.localeCompare(b.tag) || a.id.localeCompare(b.id));

export const ENDPOINT_IDS = ENDPOINTS.map((endpoint) => endpoint.id);
export type EndpointId = (typeof ENDPOINT_IDS)[number];

export const ENDPOINT_BY_ID: Record<string, EndpointSpec> = Object.fromEntries(
  ENDPOINTS.map((endpoint) => [endpoint.id, endpoint]),
);

export function isEndpointId(value: string): value is EndpointId {
  return Object.hasOwn(ENDPOINT_BY_ID, value);
}

export const READ_ENDPOINT_IDS = ENDPOINTS.filter((endpoint) => endpoint.method === "GET").map(
  (endpoint) => endpoint.id,
);

export const WRITE_ENDPOINT_IDS = ENDPOINTS.filter((endpoint) => endpoint.method !== "GET").map(
  (endpoint) => endpoint.id,
);
