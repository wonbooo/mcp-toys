import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { formatTimestamp, toEpochMillis } from "../time.ts";
import { asArray, asNumber, asString, isRecord, type Raw } from "../util.ts";

export type ApprovalUserIdType = "open_id" | "union_id" | "user_id";

export type ApprovalInstanceStatus =
  | "PENDING"
  | "RECALL"
  | "REJECT"
  | "DELETED"
  | "APPROVED"
  | "ALL";

export interface ApprovalDefinition {
  approvalCode: string;
  name?: string;
  status?: string;
  form?: string;
  nodeList: Raw[];
  viewers: Raw[];
  adminIds: string[];
}

export interface ApprovalInstanceSummary {
  instanceCode: string;
  approvalCode?: string;
  approvalName?: string;
  userId?: string;
  status?: string;
  title?: string;
  serialNumber?: string;
  startTime?: string;
  endTime?: string;
  link?: { pc?: string; mobile?: string };
}

export interface ApprovalInstanceDetail extends ApprovalInstanceSummary {
  form?: string;
  tasks: Raw[];
  comments: Raw[];
  timeline: Raw[];
}

export class ApprovalApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async getDefinition(input: {
    approvalCode: string;
    locale?: string;
    userIdType?: ApprovalUserIdType;
    withAdminIds?: boolean;
  }): Promise<ApprovalDefinition> {
    const approvalCode = requireText(input.approvalCode, "approvalCode");
    const data = await this.api.get<Raw>(
      `/open-apis/approval/v4/approvals/${encodeURIComponent(approvalCode)}`,
      {
        query: {
          locale: input.locale,
          user_id_type: input.userIdType,
          with_admin_id: input.withAdminIds,
        },
        tokenType: "tenant",
      },
    );

    return {
      approvalCode: asString(data.approval_code) ?? approvalCode,
      name: asString(data.approval_name),
      status: asString(data.status),
      form: asString(data.form),
      nodeList: asArray(data.node_list).filter(isRecord),
      viewers: asArray(data.viewers).filter(isRecord),
      adminIds: asArray(data.approval_admin_ids).filter(
        (id): id is string => typeof id === "string",
      ),
    };
  }

  async listInstances(input: {
    approvalCode: string;
    startTime: string | number;
    endTime: string | number;
    limit?: number;
    pageToken?: string;
  }): Promise<{
    instanceCodes: string[];
    truncated: boolean;
    pages: number;
    nextPageToken?: string;
  }> {
    const approvalCode = requireText(input.approvalCode, "approvalCode");
    const startTime = toEpochMillis(input.startTime);
    const endTime = toEpochMillis(input.endTime);
    if (endTime <= startTime) {
      throw new FeishuError("endTime 必须晚于 startTime。", { kind: "config" });
    }

    const result = await this.api.getAll<string>("/open-apis/approval/v4/instances", {
      query: {
        approval_code: approvalCode,
        start_time: String(startTime),
        end_time: String(endTime),
      },
      tokenType: "tenant",
      pageSize: 100,
      maxItems: clamp(input.limit ?? 100, 1, 500),
      pageToken: input.pageToken,
      key: "instance_code_list",
    });

    return {
      instanceCodes: result.items,
      truncated: result.truncated,
      pages: result.pages,
      nextPageToken: result.nextPageToken,
    };
  }

  async getInstance(input: {
    instanceId: string;
    locale?: string;
    userId?: string;
    userIdType?: ApprovalUserIdType;
  }): Promise<ApprovalInstanceDetail> {
    const instanceId = requireText(input.instanceId, "instanceId");
    const data = await this.api.get<Raw>(
      `/open-apis/approval/v4/instances/${encodeURIComponent(instanceId)}`,
      {
        query: {
          locale: input.locale,
          user_id: input.userId,
          user_id_type: input.userIdType,
        },
        tokenType: "tenant",
      },
    );

    return {
      instanceCode: asString(data.instance_code) ?? instanceId,
      approvalCode: asString(data.definition_code) ?? asString(data.approval_code),
      approvalName: asString(data.approval_name) ?? asString(data.definition_name),
      userId: asString(data.user_id) ?? asString(data.open_id),
      status: asString(data.status),
      serialNumber: asString(data.serial_number),
      startTime: timeOf(data.start_time),
      endTime: timeOf(data.end_time),
      form: asString(data.form),
      tasks: asArray(data.task_list ?? data.tasks).filter(isRecord),
      comments: asArray(data.comment_list ?? data.comments).filter(isRecord),
      timeline: asArray(data.timeline ?? data.operation_records).filter(isRecord),
    };
  }

  async queryInstances(input: {
    userId?: string;
    approvalCode?: string;
    instanceCode?: string;
    instanceStatus?: ApprovalInstanceStatus;
    startTimeFrom?: string | number;
    startTimeTo?: string | number;
    limit?: number;
    pageToken?: string;
    userIdType?: ApprovalUserIdType;
  }): Promise<{
    items: ApprovalInstanceSummary[];
    count?: number;
    truncated: boolean;
    pages: number;
    nextPageToken?: string;
  }> {
    if (!input.userId?.trim() && !input.approvalCode?.trim() && !input.instanceCode?.trim()) {
      throw new FeishuError("userId、approvalCode、instanceCode 至少提供一个。", {
        kind: "config",
      });
    }
    if ((input.startTimeFrom === undefined) !== (input.startTimeTo === undefined)) {
      throw new FeishuError("startTimeFrom 和 startTimeTo 必须同时提供。", { kind: "config" });
    }
    const from = input.startTimeFrom === undefined ? undefined : toEpochMillis(input.startTimeFrom);
    const to = input.startTimeTo === undefined ? undefined : toEpochMillis(input.startTimeTo);
    if (from !== undefined && to !== undefined) {
      if (to <= from) {
        throw new FeishuError("startTimeTo 必须晚于 startTimeFrom。", { kind: "config" });
      }
      if (to - from > 30 * 24 * 60 * 60 * 1000) {
        throw new FeishuError("审批实例查询的时间跨度不能超过 30 天。", { kind: "config" });
      }
    }

    const limit = clamp(input.limit ?? 50, 1, 100);
    const items: ApprovalInstanceSummary[] = [];
    let pageToken: string | undefined = input.pageToken;
    let nextPageToken: string | undefined;
    let pages = 0;
    let truncated = false;
    let hasMore = false;
    let count: number | undefined;

    for (let page = 1; page <= 20; page += 1) {
      const data = await this.api.request<Raw>("POST", "/open-apis/approval/v4/instances/query", {
        query: {
          page_size: Math.min(limit, 100),
          page_token: pageToken,
          user_id_type: input.userIdType,
        },
        body: {
          user_id: input.userId,
          approval_code: input.approvalCode,
          instance_code: input.instanceCode,
          instance_status: input.instanceStatus,
          instance_start_time_from: from === undefined ? undefined : String(from),
          instance_start_time_to: to === undefined ? undefined : String(to),
        },
        tokenType: "tenant",
      });
      pages = page;
      count = asNumber(data.count) ?? count;

      const batch = asArray(data.instance_list);
      let consumedAll = true;
      for (let index = 0; index < batch.length; index += 1) {
        const raw = batch[index];
        if (isRecord(raw)) items.push(normalizeQueryItem(raw));
        if (items.length >= limit) {
          truncated = true;
          consumedAll = index === batch.length - 1;
          break;
        }
      }
      if (truncated) {
        hasMore = data.has_more === true;
        nextPageToken = consumedAll && hasMore ? asString(data.page_token) : undefined;
        if (!hasMore) truncated = false;
        break;
      }

      hasMore = data.has_more === true;
      const next = asString(data.page_token);
      if (!hasMore || !next) {
        nextPageToken = undefined;
        break;
      }
      nextPageToken = next;
      pageToken = next;
    }

    if (hasMore) truncated = true;
    return { items, count, truncated, pages, nextPageToken };
  }
}

function normalizeQueryItem(raw: Raw): ApprovalInstanceSummary {
  const approval = isRecord(raw.approval) ? raw.approval : {};
  const instance = isRecord(raw.instance) ? raw.instance : {};
  const link = isRecord(instance.link) ? instance.link : {};
  const pc = asString(link.pc_link);
  const mobile = asString(link.mobile_link);

  return {
    instanceCode: asString(instance.code) ?? "",
    approvalCode: asString(approval.code),
    approvalName: asString(approval.name),
    userId: asString(instance.user_id),
    status: asString(instance.status),
    title: asString(instance.title),
    serialNumber: asString(instance.serial_id),
    startTime: timeOf(instance.start_time),
    endTime: timeOf(instance.end_time),
    ...(pc || mobile ? { link: { pc, mobile } } : {}),
  };
}

function requireText(value: string, field: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new FeishuError(`${field} 不能为空。`, { kind: "config" });
  }
  return trimmed;
}

function timeOf(value: unknown): string | undefined {
  return typeof value === "string" || typeof value === "number"
    ? formatTimestamp(value)
    : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
