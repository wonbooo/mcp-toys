import type { EndpointBodyField, EndpointQueryParam } from "./endpoint-types.ts";
import type { HttpMethod } from "./http.ts";

export interface V1EndpointSpec {
  id: string;
  method: HttpMethod;
  path: string;
  tag: string;
  summary: string;
  pathParams: string[];
  queryParams: EndpointQueryParam[];
  bodyFields: EndpointBodyField[];
  collectionKey?: string;
  apiVersion: "v1";
}

const PAGE_QUERY: EndpointQueryParam[] = [
  { name: "page", required: false, type: "integer", description: "页码，从第1页开始" },
  { name: "limit", required: false, type: "integer", description: "每页数量" },
];

function field(
  name: string,
  required: boolean,
  type: string,
  description: string,
): EndpointBodyField {
  return { name, required, type, description };
}

function query(
  name: string,
  required: boolean,
  type: string,
  description: string,
): EndpointQueryParam {
  return { name, required, type, description };
}

function v1(spec: Omit<V1EndpointSpec, "apiVersion">): V1EndpointSpec {
  return { ...spec, apiVersion: "v1" };
}

export const V1_ENDPOINTS: V1EndpointSpec[] = [
  v1({
    id: "v1.issues.list",
    method: "GET",
    path: "/issues",
    tag: "Issue",
    summary: "列出当前账号的项目问题",
    pathParams: [],
    queryParams: [
      query("type", false, "string", "筛选类型，默认 assignedTo"),
      query("order", false, "string", "排序"),
      ...PAGE_QUERY,
    ],
    bodyFields: [],
    collectionKey: "issues",
  }),
  v1({
    id: "v1.projects.issues",
    method: "GET",
    path: "/projects/{projectID}/issues",
    tag: "Issue",
    summary: "列出项目下的问题",
    pathParams: ["projectID"],
    queryParams: [
      query("type", false, "string", "筛选类型，默认 all"),
      query("order", false, "string", "排序"),
      ...PAGE_QUERY,
    ],
    bodyFields: [],
    collectionKey: "issues",
  }),
  v1({
    id: "v1.projects.issues.create",
    method: "POST",
    path: "/projects/{projectID}/issues",
    tag: "Issue",
    summary: "在项目下创建问题",
    pathParams: ["projectID"],
    queryParams: [],
    bodyFields: [
      field("type", true, "string", "问题类型"),
      field("title", true, "string", "标题"),
      field("severity", true, "string", "严重程度"),
      field("pri", false, "string", "优先级"),
      field("assignedTo", false, "string", "指派给"),
      field("deadline", false, "string", "截止日期"),
      field("desc", false, "string", "描述"),
    ],
  }),
  v1({
    id: "v1.issues.get",
    method: "GET",
    path: "/issues/{issueID}",
    tag: "Issue",
    summary: "读取问题详情",
    pathParams: ["issueID"],
    queryParams: [],
    bodyFields: [],
  }),
  v1({
    id: "v1.issues.update",
    method: "PUT",
    path: "/issues/{issueID}",
    tag: "Issue",
    summary: "修改问题",
    pathParams: ["issueID"],
    queryParams: [],
    bodyFields: [
      field("type", false, "string", "问题类型"),
      field("title", false, "string", "标题"),
      field("severity", false, "string", "严重程度"),
      field("pri", false, "string", "优先级"),
      field("assignedTo", false, "string", "指派给"),
      field("deadline", false, "string", "截止日期"),
      field("desc", false, "string", "描述"),
    ],
  }),
  v1({
    id: "v1.issues.delete",
    method: "DELETE",
    path: "/issues/{issueID}",
    tag: "Issue",
    summary: "删除问题",
    pathParams: ["issueID"],
    queryParams: [],
    bodyFields: [],
  }),
  v1({
    id: "v1.risks.list",
    method: "GET",
    path: "/risks",
    tag: "Risk",
    summary: "列出当前账号的项目风险",
    pathParams: [],
    queryParams: [
      query("type", false, "string", "筛选类型，默认 assignedTo"),
      query("order", false, "string", "排序"),
      ...PAGE_QUERY,
    ],
    bodyFields: [],
    collectionKey: "risks",
  }),
  v1({
    id: "v1.projects.risks",
    method: "GET",
    path: "/projects/{projectID}/risks",
    tag: "Risk",
    summary: "列出项目下的风险",
    pathParams: ["projectID"],
    queryParams: [
      query("type", false, "string", "筛选类型，默认 all"),
      query("order", false, "string", "排序"),
      ...PAGE_QUERY,
    ],
    bodyFields: [],
    collectionKey: "risks",
  }),
  v1({
    id: "v1.projects.risks.create",
    method: "POST",
    path: "/projects/{projectID}/risks",
    tag: "Risk",
    summary: "在项目下创建风险",
    pathParams: ["projectID"],
    queryParams: [],
    bodyFields: [
      field("name", true, "string", "风险名称"),
      field("source", false, "string", "来源"),
      field("category", false, "string", "类别"),
      field("strategy", false, "string", "策略"),
      field("status", false, "string", "状态"),
      field("impact", false, "integer", "影响"),
      field("probability", false, "integer", "概率"),
      field("rate", false, "integer", "风险系数"),
      field("assignedTo", false, "string", "指派给"),
      field("pri", false, "string", "优先级"),
    ],
  }),
  v1({
    id: "v1.risks.get",
    method: "GET",
    path: "/risks/{riskID}",
    tag: "Risk",
    summary: "读取风险详情",
    pathParams: ["riskID"],
    queryParams: [],
    bodyFields: [],
  }),
  v1({
    id: "v1.risks.update",
    method: "PUT",
    path: "/risks/{riskID}",
    tag: "Risk",
    summary: "修改风险",
    pathParams: ["riskID"],
    queryParams: [],
    bodyFields: [
      field("name", false, "string", "风险名称"),
      field("source", false, "string", "来源"),
      field("category", false, "string", "类别"),
      field("strategy", false, "string", "策略"),
      field("status", false, "string", "状态"),
      field("impact", false, "integer", "影响"),
      field("probability", false, "integer", "概率"),
      field("rate", false, "integer", "风险系数"),
      field("assignedTo", false, "string", "指派给"),
    ],
  }),
  v1({
    id: "v1.risks.delete",
    method: "DELETE",
    path: "/risks/{riskID}",
    tag: "Risk",
    summary: "删除风险",
    pathParams: ["riskID"],
    queryParams: [],
    bodyFields: [],
  }),
  v1({
    id: "v1.testsuites.list",
    method: "GET",
    path: "/testsuites",
    tag: "Testsuite",
    summary: "按产品列出套件，需要 query.product",
    pathParams: [],
    queryParams: [
      query("product", true, "integer", "产品 ID"),
      query("order", false, "string", "排序"),
      ...PAGE_QUERY,
    ],
    bodyFields: [],
    collectionKey: "testsuites",
  }),
  v1({
    id: "v1.products.testsuites",
    method: "GET",
    path: "/products/{productID}/testsuites",
    tag: "Testsuite",
    summary: "列出产品下的套件",
    pathParams: ["productID"],
    queryParams: [query("order", false, "string", "排序"), ...PAGE_QUERY],
    bodyFields: [],
    collectionKey: "testsuites",
  }),
  v1({
    id: "v1.products.testsuites.create",
    method: "POST",
    path: "/products/{productID}/testsuites",
    tag: "Testsuite",
    summary: "在产品下创建套件",
    pathParams: ["productID"],
    queryParams: [],
    bodyFields: [
      field("name", true, "string", "套件名称"),
      field("type", false, "string", "类型，默认 private"),
      field("desc", false, "string", "描述"),
    ],
  }),
  v1({
    id: "v1.testsuites.get",
    method: "GET",
    path: "/testsuites/{testsuiteID}",
    tag: "Testsuite",
    summary: "读取套件详情",
    pathParams: ["testsuiteID"],
    queryParams: [query("order", false, "string", "排序"), ...PAGE_QUERY],
    bodyFields: [],
  }),
  v1({
    id: "v1.testsuites.delete",
    method: "DELETE",
    path: "/testsuites/{testsuiteID}",
    tag: "Testsuite",
    summary: "删除套件",
    pathParams: ["testsuiteID"],
    queryParams: [],
    bodyFields: [],
  }),
  v1({
    id: "v1.departments.list",
    method: "GET",
    path: "/departments",
    tag: "Department",
    summary: "列出部门",
    pathParams: [],
    queryParams: [],
    bodyFields: [],
  }),
  v1({
    id: "v1.departments.get",
    method: "GET",
    path: "/departments/{departmentID}",
    tag: "Department",
    summary: "读取部门详情",
    pathParams: ["departmentID"],
    queryParams: [],
    bodyFields: [],
  }),
  v1({
    id: "v1.departments.update",
    method: "PUT",
    path: "/departments/{departmentID}",
    tag: "Department",
    summary: "修改部门",
    pathParams: ["departmentID"],
    queryParams: [],
    bodyFields: [
      field("name", true, "string", "部门名称"),
      field("parent", false, "integer", "上级部门"),
      field("manager", false, "string", "负责人"),
    ],
  }),
  v1({
    id: "v1.departments.delete",
    method: "DELETE",
    path: "/departments/{departmentID}",
    tag: "Department",
    summary: "删除部门",
    pathParams: ["departmentID"],
    queryParams: [],
    bodyFields: [],
  }),
  v1({
    id: "v1.meetings.list",
    method: "GET",
    path: "/meetings",
    tag: "Meeting",
    summary: "按项目列出会议，需要 query.project",
    pathParams: [],
    queryParams: [
      query("project", true, "integer", "项目 ID"),
      query("status", false, "string", "状态，默认 all"),
      query("order", false, "string", "排序"),
      ...PAGE_QUERY,
    ],
    bodyFields: [],
    collectionKey: "meetings",
  }),
  v1({
    id: "v1.projects.meetings",
    method: "GET",
    path: "/projects/{projectID}/meetings",
    tag: "Meeting",
    summary: "列出项目下的会议",
    pathParams: ["projectID"],
    queryParams: [
      query("status", false, "string", "状态，默认 all"),
      query("order", false, "string", "排序"),
      ...PAGE_QUERY,
    ],
    bodyFields: [],
    collectionKey: "meetings",
  }),
];
