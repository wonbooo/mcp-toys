import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { extractQueryParam, extractToken } from "../ids.ts";
import { asArray, asNumber, asString, isRecord, type Raw } from "../util.ts";

export interface BitableTable {
  tableId: string;
  name: string;
  revision?: number;
}

export interface BitableRecord {
  recordId: string;
  fields: Record<string, unknown>;
}

export interface BitableFilter {
  conjunction?: "and" | "or";
  conditions?: Array<{
    field_name: string;
    operator: string;
    value?: string[];
  }>;
}

export interface BitableSort {
  field_name: string;
  desc?: boolean;
}

export interface SearchRecordsInput {
  appToken: string;
  tableId: string;
  filter?: BitableFilter;
  sort?: BitableSort[];
  fieldNames?: string[];
  viewId?: string;
  limit?: number;
  pageToken?: string;
}

export interface CreateRecordInput {
  appToken: string;
  tableId: string;
  fields: Record<string, unknown>;
}

export interface UpdateRecordInput extends CreateRecordInput {
  recordId: string;
}

export class BitableApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async listTables(
    appTokenInput: string,
    limit = 100,
    pageToken?: string,
  ): Promise<{ items: BitableTable[]; truncated: boolean; nextPageToken?: string }> {
    const appToken = extractToken(appTokenInput);
    const result = await this.api.getAll<Raw>(
      `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables`,
      {
        tokenType: "auto",
        pageSize: 100,
        maxItems: clamp(limit, 1, 200),
        pageToken,
      },
    );
    return {
      items: result.items.map((raw) => ({
        tableId: asString(raw.table_id) ?? "",
        name: asString(raw.name) ?? "",
        revision: asNumber(raw.revision),
      })),
      truncated: result.truncated,
      nextPageToken: result.nextPageToken,
    };
  }

  async searchRecords(input: SearchRecordsInput): Promise<{
    items: BitableRecord[];
    total?: number;
    truncated: boolean;
    pages: number;
    nextPageToken?: string;
  }> {
    const target = resolveTarget(input);
    const limit = clamp(input.limit ?? 100, 1, 500);
    const pageSize = Math.min(limit, 500);
    const maxPages = Math.min(Math.ceil(limit / pageSize) + 1, 20);
    const path = `${recordPath(target)}/search`;

    const items: BitableRecord[] = [];
    let pageToken: string | undefined = input.pageToken;
    let nextPageToken: string | undefined;
    let total: number | undefined;
    let pages = 0;
    let truncated = false;
    let hasMore = false;

    for (let page = 1; page <= maxPages; page += 1) {
      const data = await this.api.request<Raw>("POST", path, {
        query: { page_size: pageSize, page_token: pageToken },
        body: {
          filter: input.filter,
          sort: input.sort,
          field_names: input.fieldNames,
          view_id: input.viewId,
          automatic_fields: false,
        },
        tokenType: "auto",
      });

      pages = page;
      total = asNumber(data.total) ?? total;
      const batch = asArray(data.items);
      let consumedAll = true;
      for (let index = 0; index < batch.length; index += 1) {
        const raw = batch[index];
        if (isRecord(raw)) items.push(normalizeRecord(raw));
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
      const token = asString(data.page_token);
      if (!hasMore || !token) {
        nextPageToken = undefined;
        break;
      }
      nextPageToken = token;
      pageToken = token;
    }

    if (total !== undefined && items.length >= total) {
      truncated = false;
      nextPageToken = undefined;
    } else if (hasMore) {
      truncated = true;
    }
    return { items, total, truncated, pages, nextPageToken };
  }

  async createRecord(input: CreateRecordInput): Promise<BitableRecord> {
    const target = resolveTarget(input);
    const data = await this.api.post<Raw>(
      recordPath(target),
      { fields: input.fields },
      { query: { user_id_type: "open_id" }, tokenType: "auto" },
    );
    const record = isRecord(data.record) ? data.record : data;
    return normalizeRecord(record);
  }

  async updateRecord(input: UpdateRecordInput): Promise<BitableRecord> {
    const target = resolveTarget(input);
    const recordId = input.recordId.trim();
    if (!recordId) {
      throw new FeishuError("recordId 不能为空。", { kind: "config" });
    }
    const data = await this.api.request<Raw>(
      "PUT",
      `${recordPath(target)}/${encodeURIComponent(recordId)}`,
      {
        body: { fields: input.fields },
        query: { user_id_type: "open_id" },
        tokenType: "auto",
      },
    );
    const record = isRecord(data.record) ? data.record : data;
    return normalizeRecord(record);
  }
}

function resolveTarget(input: { appToken: string; tableId: string }): {
  appToken: string;
  tableId: string;
} {
  return {
    appToken: extractToken(input.appToken),
    tableId: extractQueryParam(input.tableId, "table") ?? input.tableId.trim(),
  };
}

function recordPath(target: { appToken: string; tableId: string }): string {
  return `/open-apis/bitable/v1/apps/${encodeURIComponent(
    target.appToken,
  )}/tables/${encodeURIComponent(target.tableId)}/records`;
}

function normalizeRecord(raw: Raw): BitableRecord {
  return {
    recordId: asString(raw.record_id) ?? "",
    fields: isRecord(raw.fields) ? raw.fields : {},
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
