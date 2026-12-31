import type { Stats } from "node:fs";
import { link, lstat, open, realpath, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { extractToken } from "../ids.ts";
import { collectPages, recordItem } from "../pager.ts";
import { formatTimestamp } from "../time.ts";
import { asString, type Raw } from "../util.ts";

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

    const result = await collectPages<DriveFile>({
      limit,
      pageSize: 200,
      pageToken: options.pageToken,
      key: "files",
      tokenKey: "next_page_token",
      load: async (size, pageToken) => {
        const data = await this.api.get<Raw>("/open-apis/drive/v1/files", {
          query: {
            folder_token: folderToken,
            page_size: size,
            page_token: pageToken,
            order_by: options.orderBy,
            direction: options.direction,
            user_id_type: "open_id",
          },
          tokenType: "auto",
        });

        return data;
      },
      map: (value) => normalizeFile(recordItem(value)),
    });
    return result;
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

  async planDownload(path: string, overwrite = false) {
    let outputPath = path.trim();
    if (!outputPath) {
      throw new FeishuError("outputPath 不能为空。", { kind: "config" });
    }
    const root = await realpath(process.env.FEISHU_DOWNLOAD_ROOT ?? process.cwd());
    const target = resolve(root, outputPath);
    outputPath = join(await realpath(dirname(target)), basename(target));
    const sub = relative(root, outputPath);
    if (!sub || sub === ".." || sub.startsWith("../") || sub.startsWith("..\\") || isAbsolute(sub))
      throw new FeishuError("目标必须在 FEISHU_DOWNLOAD_ROOT 内，默认是当前工作目录。", {
        kind: "config",
      });
    const existing = await ensureWritableTarget(outputPath, overwrite);

    return { outputPath, existing };
  }

  async downloadFile(input: {
    expectedTarget?: string;
    fileToken: string;
    outputPath: string;
    overwrite?: boolean;
    exported?: boolean;
  }): Promise<{
    fileToken: string;
    outputPath: string;
    bytes: number;
    contentType?: string;
  }> {
    const target = await this.planDownload(input.outputPath, input.overwrite);
    if (input.expectedTarget !== undefined && JSON.stringify(target) !== input.expectedTarget)
      throw new Error("下载目标已变化，请重新预览");
    const { outputPath } = target;
    const response = await this.api.getResponse(
      input.exported
        ? `/open-apis/drive/v1/export_tasks/file/${encodeURIComponent(input.fileToken)}/download`
        : `/open-apis/drive/v1/files/${encodeURIComponent(input.fileToken)}/download`,
      { tokenType: "auto" },
    );
    const tmp = `${outputPath}.${crypto.randomUUID()}.part`;
    const max = Number(process.env.FEISHU_DOWNLOAD_MAX_BYTES ?? 104857600);
    const reader = response.body?.getReader();
    if (!reader) throw new Error("下载内容缺失");
    let bytes = 0;
    try {
      if (
        !Number.isSafeInteger(max) ||
        max < 1 ||
        Number(response.headers.get("content-length")) > max
      )
        throw new Error("下载超过限额或限额无效");
      const file = await open(tmp, "wx", 0o600);
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.length;
          if (bytes > max) throw new Error("下载超过限额");
          await file.writeFile(value);
        }
        await file.sync();
      } finally {
        await file.close();
      }
      if (input.overwrite && target.existing) {
        const latest = await this.planDownload(input.outputPath, true);
        if (JSON.stringify(latest) !== JSON.stringify(target))
          throw new Error("下载期间目标已变化，请重新预览");
        await rename(tmp, outputPath);
      } else await link(tmp, outputPath);
    } finally {
      await reader.cancel().catch(() => {});
      await rm(tmp, { force: true });
    }
    return {
      fileToken: input.fileToken,
      outputPath,
      bytes,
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

async function ensureWritableTarget(outputPath: string, overwrite: boolean) {
  let file: Stats;
  try {
    file = await lstat(outputPath);
    if (!file.isFile()) throw new Error("下载目标必须是普通文件");
  } catch (error) {
    if (isErrno(error, "ENOENT")) return;
    throw error;
  }
  if (!overwrite) {
    throw new FeishuError(`目标文件已存在：${outputPath}。传 overwrite=true 覆盖。`, {
      kind: "config",
    });
  }
  return { bytes: file.size, modified: file.mtimeMs, changed: file.ctimeMs, inode: file.ino };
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
