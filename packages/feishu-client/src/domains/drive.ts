import type { Stats } from "node:fs";
import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { extractToken } from "../ids.ts";
import { formatTimestamp } from "../time.ts";
import { asArray, asString, isRecord, type Raw } from "../util.ts";

export interface DriveFile {
  token: string;
  name: string;
  type: string;
  parentToken?: string;
  url?: string;
  ownerId?: string;
  createdAt?: string;
  modifiedAt?: string;
}

export interface ListFilesOptions {
  folderToken?: string;
  limit?: number;
  orderBy?: "EditedTime" | "CreatedTime";
  direction?: "ASC" | "DESC";
  pageToken?: string;
}

export type DriveFileType =
  | "file"
  | "docx"
  | "bitable"
  | "folder"
  | "doc"
  | "sheet"
  | "mindnote"
  | "shortcut"
  | "slides";

export type DriveMoveFileType = Exclude<DriveFileType, "shortcut">;

export type DriveEventFileType =
  | "doc"
  | "docx"
  | "sheet"
  | "bitable"
  | "file"
  | "folder"
  | "slides";

export interface CreateFolderResult {
  folderToken: string;
  url?: string;
}

export interface DriveTaskResult {
  fileToken: string;
  taskId?: string;
}

export interface DriveEventSubscription {
  fileToken: string;
  fileType: DriveEventFileType;
  eventType?: string;
  subscribed: boolean;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export class DriveApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async listFiles(options: ListFilesOptions = {}): Promise<{
    items: DriveFile[];
    truncated: boolean;
    pages: number;
    nextPageToken?: string;
  }> {
    const limit = clamp(options.limit ?? 100, 1, 200);
    const folderToken = options.folderToken ? extractToken(options.folderToken) : undefined;
    const items: DriveFile[] = [];
    let pageToken: string | undefined = options.pageToken;
    let nextPageToken: string | undefined;
    let pages = 0;
    let truncated = false;
    let hasMore = false;

    for (let page = 1; page <= 20; page += 1) {
      const data = await this.api.get<Raw>("/open-apis/drive/v1/files", {
        query: {
          folder_token: folderToken,
          page_size: Math.min(limit, 200),
          page_token: pageToken,
          order_by: options.orderBy,
          direction: options.direction,
          user_id_type: "open_id",
        },
        tokenType: "auto",
      });
      pages = page;
      const files = asArray(data.files);
      let consumedAll = true;
      for (let index = 0; index < files.length; index += 1) {
        const raw = files[index];
        if (isRecord(raw)) items.push(normalizeFile(raw));
        if (items.length >= limit) {
          truncated = true;
          consumedAll = index === files.length - 1;
          break;
        }
      }
      if (truncated) {
        hasMore = data.has_more === true;
        nextPageToken = consumedAll && hasMore ? asString(data.next_page_token) : undefined;
        if (!hasMore) truncated = false;
        break;
      }

      // 云空间列表的下一页 token 字段是 next_page_token，不是 page_token。
      hasMore = data.has_more === true;
      const next = asString(data.next_page_token);
      if (!hasMore || !next) {
        nextPageToken = undefined;
        break;
      }
      nextPageToken = next;
      pageToken = next;
    }

    if (hasMore) truncated = true;
    return { items, truncated, pages, nextPageToken };
  }

  async getRootFolderToken(): Promise<string> {
    const data = await this.api.get<Raw>("/open-apis/drive/explorer/v2/root_folder/meta", {
      tokenType: "auto",
    });
    const token = asString(data.token) ?? asString(data.id);
    if (!token) {
      throw new FeishuError("没有取到云空间根目录 token。", { kind: "api", detail: data });
    }
    return token;
  }

  async createFolder(input: { name: string; folderToken?: string }): Promise<CreateFolderResult> {
    const name = input.name.trim();
    if (!name) {
      throw new FeishuError("文件夹名称不能为空。", { kind: "config" });
    }

    const data = await this.api.post<Raw>(
      "/open-apis/drive/v1/files/create_folder",
      {
        name,
        folder_token: input.folderToken ? extractToken(input.folderToken) : "",
      },
      { tokenType: "auto" },
    );
    const folderToken = asString(data.token);
    if (!folderToken) {
      throw new FeishuError("创建文件夹成功，但响应里没有 token。", {
        kind: "api",
        detail: data,
      });
    }
    return { folderToken, url: asString(data.url) };
  }

  async moveFile(input: {
    fileToken: string;
    type: DriveMoveFileType;
    folderToken: string;
  }): Promise<DriveTaskResult> {
    const fileToken = extractToken(input.fileToken);
    const folderToken = extractToken(input.folderToken);
    if (!folderToken) {
      throw new FeishuError("目标文件夹 token 不能为空。", { kind: "config" });
    }

    const data = await this.api.post<Raw>(
      `/open-apis/drive/v1/files/${encodeURIComponent(fileToken)}/move`,
      { type: input.type, folder_token: folderToken },
      { tokenType: "auto" },
    );
    return { fileToken, taskId: asString(data.task_id) };
  }

  async deleteFile(input: { fileToken: string; type: DriveFileType }): Promise<DriveTaskResult> {
    const fileToken = extractToken(input.fileToken);
    const data = await this.api.request<Raw>(
      "DELETE",
      `/open-apis/drive/v1/files/${encodeURIComponent(fileToken)}`,
      { query: { type: input.type }, tokenType: "auto" },
    );
    return { fileToken, taskId: asString(data.task_id) };
  }

  async subscribeFileEvents(input: {
    fileToken: string;
    fileType: DriveEventFileType;
    eventType?: string;
  }): Promise<void> {
    const fileToken = extractToken(input.fileToken);
    validateEventType(input.fileType, input.eventType);

    await this.api.post<Raw>(
      `/open-apis/drive/v1/files/${encodeURIComponent(fileToken)}/subscribe`,
      undefined,
      {
        query: { file_type: input.fileType, event_type: input.eventType },
        tokenType: "auto",
      },
    );
  }

  async getFileEventSubscription(input: {
    fileToken: string;
    fileType: DriveEventFileType;
    eventType?: string;
  }): Promise<DriveEventSubscription> {
    const fileToken = extractToken(input.fileToken);
    validateEventType(input.fileType, input.eventType);

    const data = await this.api.get<Raw>(
      `/open-apis/drive/v1/files/${encodeURIComponent(fileToken)}/get_subscribe`,
      {
        query: { file_type: input.fileType, event_type: input.eventType },
        tokenType: "auto",
      },
    );
    return {
      fileToken,
      fileType: input.fileType,
      eventType: input.eventType,
      subscribed: data.is_subscribe === true,
    };
  }

  async unsubscribeFileEvents(input: {
    fileToken: string;
    fileType: DriveEventFileType;
    eventType?: string;
  }): Promise<void> {
    const fileToken = extractToken(input.fileToken);
    validateEventType(input.fileType, input.eventType);

    await this.api.request<Raw>(
      "DELETE",
      `/open-apis/drive/v1/files/${encodeURIComponent(fileToken)}/delete_subscribe`,
      {
        query: { file_type: input.fileType, event_type: input.eventType },
        tokenType: "auto",
      },
    );
  }

  async uploadFile(input: { filePath: string; fileName?: string; folderToken?: string }): Promise<{
    fileToken: string;
    fileName: string;
    folderToken: string;
    size: number;
    url?: string;
    version?: string;
  }> {
    const info = await statFile(input.filePath);
    if (!info.isFile()) {
      throw new FeishuError(`filePath 不是普通文件：${input.filePath}`, { kind: "config" });
    }
    if (info.size > MAX_UPLOAD_BYTES) {
      throw new FeishuError(
        `文件 ${input.filePath} 有 ${info.size} 字节，超过 upload_all 的 20 MB 上限。`,
        { kind: "config" },
      );
    }

    const fileName = input.fileName?.trim() || basename(input.filePath);
    if (!fileName) {
      throw new FeishuError("无法确定文件名，请传 fileName。", { kind: "config" });
    }
    const folderToken = input.folderToken
      ? extractToken(input.folderToken)
      : await this.getRootFolderToken();

    const form = new FormData();
    form.append("file_name", fileName);
    form.append("parent_type", "explorer");
    form.append("parent_node", folderToken);
    form.append("size", String(info.size));
    form.append("file", Bun.file(input.filePath), fileName);

    const data = await this.api.postForm<Raw>("/open-apis/drive/v1/files/upload_all", form, {
      tokenType: "auto",
    });
    const fileToken = asString(data.file_token);
    if (!fileToken) {
      throw new FeishuError("上传成功，但响应里没有 file_token。", {
        kind: "api",
        detail: data,
      });
    }

    return {
      fileToken,
      fileName,
      folderToken,
      size: info.size,
      url: asString(data.url),
      version: asString(data.version),
    };
  }

  async downloadFile(input: {
    fileToken: string;
    outputPath: string;
    overwrite?: boolean;
  }): Promise<{
    fileToken: string;
    outputPath: string;
    bytes: number;
    contentType?: string;
  }> {
    const outputPath = input.outputPath.trim();
    if (!outputPath) {
      throw new FeishuError("outputPath 不能为空。", { kind: "config" });
    }
    await ensureWritableTarget(outputPath, input.overwrite === true);

    const response = await this.api.getResponse(
      `/open-apis/drive/v1/files/${encodeURIComponent(input.fileToken)}/download`,
      { tokenType: "auto" },
    );
    const buffer = await response.arrayBuffer();
    try {
      await Bun.write(outputPath, buffer);
    } catch (error) {
      throw new FeishuError(
        `写入文件失败：${error instanceof Error ? error.message : String(error)}`,
        { kind: "config", cause: error },
      );
    }

    return {
      fileToken: input.fileToken,
      outputPath,
      bytes: buffer.byteLength,
      contentType: response.headers.get("content-type") ?? undefined,
    };
  }
}

function validateEventType(fileType: DriveEventFileType, eventType: string | undefined): void {
  if (fileType === "folder") {
    if (eventType !== "file.created_in_folder_v1") {
      throw new FeishuError("订阅文件夹事件时 eventType 必须是 file.created_in_folder_v1。", {
        kind: "config",
      });
    }
    return;
  }
  if (eventType) {
    throw new FeishuError("只有文件夹事件（fileType=folder）才需要 eventType。", {
      kind: "config",
    });
  }
}

function normalizeFile(raw: Raw): DriveFile {
  return {
    token: asString(raw.token) ?? "",
    name: asString(raw.name) ?? "",
    type: asString(raw.type) ?? "unknown",
    parentToken: asString(raw.parent_token),
    url: asString(raw.url),
    ownerId: asString(raw.owner_id),
    createdAt: formatTimestamp(asString(raw.created_time)),
    modifiedAt: formatTimestamp(asString(raw.modified_time)),
  };
}

async function ensureWritableTarget(outputPath: string, overwrite: boolean): Promise<void> {
  try {
    await stat(outputPath);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return;
    throw error;
  }
  if (!overwrite) {
    throw new FeishuError(`目标文件已存在：${outputPath}。传 overwrite=true 覆盖。`, {
      kind: "config",
    });
  }
}

async function statFile(filePath: string): Promise<Stats> {
  try {
    return await stat(filePath);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      throw new FeishuError(`文件不存在：${filePath}`, { kind: "config" });
    }
    throw error;
  }
}

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === code;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
