import type { FeishuHttpClient } from "../http.ts";
import { formatTimestamp, toEpochMillis } from "../time.ts";
import { asArray, asString, isRecord, type Raw } from "../util.ts";

export type TaskMemberRole = "assignee" | "follower";

export interface TaskMember {
  id: string;
  role: TaskMemberRole;
  name?: string;
}

export interface TaskSummary {
  taskGuid: string;
  summary: string;
  description?: string;
  due?: string;
  isAllDay?: boolean;
  completed: boolean;
  completedAt?: string;
  members: { id?: string; role?: string; name?: string }[];
  status?: string;
  url?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateTaskInput {
  summary: string;
  description?: string;
  due?: string | number;
  isAllDay?: boolean;
  members?: TaskMember[];
}

export interface ListTasksOptions {
  completed?: boolean;
  limit?: number;
  pageToken?: string;
}

export class TaskApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async listMyTasks(options: ListTasksOptions = {}): Promise<{
    items: TaskSummary[];
    truncated: boolean;
    nextPageToken?: string;
  }> {
    // 该接口只支持 user_access_token，且 type 目前仅支持 my_tasks。
    const result = await this.api.getAll<Raw>("/open-apis/task/v2/tasks", {
      query: {
        type: "my_tasks",
        completed: options.completed,
        user_id_type: "open_id",
      },
      tokenType: "user",
      pageSize: 100,
      maxItems: clamp(options.limit ?? 100, 1, 200),
      pageToken: options.pageToken,
    });
    return {
      items: result.items.map(normalizeTask),
      truncated: result.truncated,
      nextPageToken: result.nextPageToken,
    };
  }

  async createTask(input: CreateTaskInput): Promise<TaskSummary> {
    const due = input.due
      ? {
          timestamp: String(toEpochMillis(input.due)),
          is_all_day: input.isAllDay === true,
        }
      : undefined;

    const data = await this.api.post<Raw>(
      "/open-apis/task/v2/tasks",
      {
        summary: input.summary,
        description: input.description,
        due,
        members: input.members?.map((member) => ({
          id: member.id,
          type: "user",
          role: member.role,
        })),
      },
      { query: { user_id_type: "open_id" }, tokenType: "user" },
    );
    const task = isRecord(data.task) ? data.task : undefined;
    if (!task) {
      return {
        taskGuid: "",
        summary: input.summary,
        description: input.description,
        due: input.due ? formatTimestamp(toEpochMillis(input.due)) : undefined,
        isAllDay: input.due ? input.isAllDay === true : undefined,
        completed: false,
        members: (input.members ?? []).map((member) => ({
          id: member.id,
          role: member.role,
        })),
      };
    }
    return normalizeTask(task);
  }

  async setTaskCompleted(taskGuid: string, completed = true): Promise<TaskSummary> {
    const completedAt = completed ? String(Date.now()) : "0";
    const data = await this.api.patch<Raw>(
      `/open-apis/task/v2/tasks/${encodeURIComponent(taskGuid)}`,
      {
        task: { completed_at: completedAt },
        update_fields: ["completed_at"],
      },
      { query: { user_id_type: "open_id" }, tokenType: "user" },
    );
    const task = isRecord(data.task) ? data.task : undefined;
    if (!task) {
      return {
        taskGuid,
        summary: "",
        completed,
        completedAt: completed ? new Date(Number(completedAt)).toISOString() : undefined,
        members: [],
      };
    }
    return normalizeTask(task);
  }
}

function normalizeTask(raw: Raw): TaskSummary {
  const due = isRecord(raw.due) ? raw.due : undefined;
  const dueTimestamp = due ? asString(due.timestamp) : undefined;
  const hasDue = Boolean(dueTimestamp && dueTimestamp !== "0");
  const completedAt = normalizeCompletedAt(raw.completed_at);

  return {
    taskGuid: asString(raw.guid) ?? asString(raw.task_id) ?? "",
    summary: asString(raw.summary) ?? "",
    description: asString(raw.description),
    due: hasDue ? formatTimestamp(dueTimestamp) : undefined,
    isAllDay: hasDue && due ? due.is_all_day === true : undefined,
    completed: completedAt !== undefined,
    completedAt,
    members: asArray(raw.members)
      .filter(isRecord)
      .map((member) => ({
        id: asString(member.id),
        role: asString(member.role),
        name: asString(member.name),
      })),
    status: asString(raw.status),
    url: asString(raw.url),
    createdAt: formatTimestamp(asString(raw.created_at)),
    updatedAt: formatTimestamp(asString(raw.updated_at)),
  };
}

function normalizeCompletedAt(value: unknown): string | undefined {
  const text = asString(value);
  if (!text || text === "0") return undefined;
  return formatTimestamp(text);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
