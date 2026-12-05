import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { asArray, asString, isRecord, type Raw } from "../util.ts";

export interface FeishuUserSummary {
  openId?: string;
  userId?: string;
  unionId?: string;
  name?: string;
  email?: string;
  mobile?: string;
  departmentIds?: string[];
}

export interface WhoamiResult {
  mode: "user" | "tenant";
  tokenMode: string;
  user?: FeishuUserSummary;
  tenant?: {
    name?: string;
    tenantKey?: string;
    avatarUrl?: string;
  };
}

export interface FindUsersInput {
  query?: string;
  email?: string;
  mobile?: string;
  limit?: number;
}

export class IdentityApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async whoami(): Promise<WhoamiResult> {
    const identity = await this.api.tokens.getToken("auto");
    if (identity.kind === "user") {
      const user = await this.api.get<Raw>("/open-apis/authen/v1/user_info", {
        tokenType: "user",
      });
      return {
        mode: "user",
        tokenMode: this.api.config.tokenMode,
        user: normalizeUser(user),
      };
    }

    const data = await this.api.get<Raw>("/open-apis/tenant/v2/tenant/query", {
      tokenType: "tenant",
    });
    const tenant = isRecord(data.tenant) ? data.tenant : data;
    return {
      mode: "tenant",
      tokenMode: this.api.config.tokenMode,
      tenant: {
        name: asString(tenant.name),
        tenantKey: asString(tenant.tenant_key),
        avatarUrl: asString(tenant.avatar_url),
      },
    };
  }

  async findUsers(input: FindUsersInput): Promise<FeishuUserSummary[]> {
    const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);

    if (input.email || input.mobile) {
      const data = await this.api.post<Raw>(
        "/open-apis/contact/v3/users/batch_get_id",
        {
          emails: input.email ? [input.email] : undefined,
          mobiles: input.mobile ? [input.mobile] : undefined,
        },
        { query: { user_id_type: "open_id" }, tokenType: "tenant" },
      );
      const ids = asArray(data.user_list)
        .map((item) => (isRecord(item) ? asString(item.user_id) : undefined))
        .filter((id): id is string => Boolean(id));
      return Promise.all(ids.slice(0, limit).map((id) => this.getUser(id)));
    }

    if (input.query) {
      const data = await this.api.post<Raw>(
        "/open-apis/directory/v1/employees/search",
        {
          query: input.query,
          page_request: { page_size: limit },
          required_fields: ["base_info.name", "base_info.mobile", "base_info.email"],
        },
        { query: { employee_id_type: "open_id" }, tokenType: "auto" },
      );
      return asArray(data.employees)
        .map(normalizeEmployee)
        .filter((user): user is FeishuUserSummary => user !== undefined)
        .slice(0, limit);
    }

    throw new FeishuError("请提供 query、email 或 mobile 之一。", { kind: "config" });
  }

  async getUser(userId: string): Promise<FeishuUserSummary> {
    const data = await this.api.get<Raw>(
      `/open-apis/contact/v3/users/${encodeURIComponent(userId)}`,
      { query: { user_id_type: "open_id" }, tokenType: "auto" },
    );
    const user = isRecord(data.user) ? data.user : data;
    return normalizeUser(user);
  }
}

function normalizeUser(raw: Raw): FeishuUserSummary {
  return {
    openId: asString(raw.open_id),
    userId: asString(raw.user_id),
    unionId: asString(raw.union_id),
    name: asString(raw.name) ?? asString(raw.en_name),
    email: asString(raw.email) ?? asString(raw.enterprise_email),
    mobile: asString(raw.mobile),
    departmentIds: asArray(raw.department_ids).filter((id): id is string => typeof id === "string"),
  };
}

function normalizeEmployee(raw: unknown): FeishuUserSummary | undefined {
  if (!isRecord(raw)) return undefined;
  const base = isRecord(raw.base_info) ? raw.base_info : raw;
  const nameWrapper = isRecord(base.name) ? base.name : undefined;
  const nameNode = nameWrapper && isRecord(nameWrapper.name) ? nameWrapper.name : undefined;
  const departments = asArray(base.departments)
    .map((department) => (isRecord(department) ? asString(department.department_id) : undefined))
    .filter((id): id is string => Boolean(id));

  return {
    openId: asString(base.employee_id),
    name: nameNode
      ? asString(nameNode.default_value)
      : (asString(nameWrapper?.default_value) ?? asString(base.name)),
    email: asString(base.email) ?? asString(base.enterprise_email),
    mobile: asString(base.mobile),
    departmentIds: departments,
  };
}
