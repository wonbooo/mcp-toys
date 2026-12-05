import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { extractToken } from "../ids.ts";
import { formatTimestamp } from "../time.ts";
import { asArray, asString, isRecord, type Raw } from "../util.ts";

/** 评论列表、回复、解决评论支持的云文档类型。 */
export type CommentFileType = "doc" | "docx" | "sheet" | "file" | "slides";

/** 新建全文评论只支持 doc/docx。 */
export type CommentCreateFileType = "doc" | "docx";

export interface CommentElement {
  type: string;
  text?: string;
  url?: string;
  userId?: string;
}

export interface CommentReply {
  replyId: string;
  userId?: string;
  createTime?: string;
  updateTime?: string;
  elements: CommentElement[];
}

export interface CommentItem {
  commentId: string;
  userId?: string;
  createTime?: string;
  updateTime?: string;
  isSolved?: boolean;
  solvedTime?: string;
  solverUserId?: string;
  isWhole?: boolean;
  quote?: string;
  replies: CommentReply[];
}

export class CommentsApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async list(input: {
    fileToken: string;
    fileType: CommentFileType;
    isWhole?: boolean;
    isSolved?: boolean;
    limit?: number;
    pageToken?: string;
  }): Promise<{
    items: CommentItem[];
    truncated: boolean;
    pages: number;
    nextPageToken?: string;
  }> {
    const limit = clamp(input.limit ?? 50, 1, 100);
    const path = commentPath(input.fileToken);
    const items: CommentItem[] = [];
    let pageToken: string | undefined = input.pageToken;
    let nextPageToken: string | undefined;
    let pages = 0;
    let truncated = false;
    let hasMore = false;

    for (let page = 1; page <= 20; page += 1) {
      const data = await this.api.get<Raw>(path, {
        query: {
          file_type: input.fileType,
          is_whole: input.isWhole,
          is_solved: input.isSolved,
          page_size: Math.min(limit, 100),
          page_token: pageToken,
          user_id_type: "open_id",
        },
        tokenType: "auto",
      });
      pages = page;
      const batch = asArray(data.items);
      let consumedAll = true;
      for (let index = 0; index < batch.length; index += 1) {
        const raw = batch[index];
        if (isRecord(raw)) items.push(normalizeComment(raw));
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
    return { items, truncated, pages, nextPageToken };
  }

  async create(input: {
    fileToken: string;
    fileType: CommentCreateFileType;
    text: string;
  }): Promise<{ commentId: string; comment: CommentItem }> {
    const data = await this.api.post<Raw>(
      commentPath(input.fileToken),
      {
        reply_list: {
          replies: [{ content: { elements: textElements(input.text) } }],
        },
      },
      { query: { file_type: input.fileType }, tokenType: "auto" },
    );

    return {
      commentId: asString(data.comment_id) ?? "",
      comment: normalizeComment(data),
    };
  }

  async reply(input: {
    fileToken: string;
    fileType: CommentFileType;
    commentId: string;
    text: string;
  }): Promise<CommentReply> {
    const commentId = requireText(input.commentId, "commentId");
    const data = await this.api.post<Raw>(
      `${commentPath(input.fileToken)}/${encodeURIComponent(commentId)}/replies`,
      { content: { elements: textElements(input.text) } },
      { query: { file_type: input.fileType }, tokenType: "auto" },
    );
    return normalizeReply(data);
  }

  async setSolved(input: {
    fileToken: string;
    fileType: CommentFileType;
    commentId: string;
    isSolved: boolean;
  }): Promise<{ commentId: string; isSolved: boolean }> {
    const commentId = requireText(input.commentId, "commentId");
    await this.api.patch<Raw>(
      `${commentPath(input.fileToken)}/${encodeURIComponent(commentId)}`,
      { is_solved: input.isSolved },
      { query: { file_type: input.fileType }, tokenType: "auto" },
    );
    return { commentId, isSolved: input.isSolved };
  }
}

function commentPath(fileToken: string): string {
  return `/open-apis/drive/v1/files/${encodeURIComponent(extractToken(fileToken))}/comments`;
}

function textElements(text: string): Raw[] {
  if (!text.trim()) {
    throw new FeishuError("评论内容不能为空。", { kind: "config" });
  }
  return [{ type: "text_run", text_run: { text } }];
}

function requireText(value: string, field: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new FeishuError(`${field} 不能为空。`, { kind: "config" });
  }
  return trimmed;
}

function normalizeComment(raw: Raw): CommentItem {
  return {
    commentId: asString(raw.comment_id) ?? "",
    userId: asString(raw.user_id),
    createTime: timeOf(raw.create_time),
    updateTime: timeOf(raw.update_time),
    isSolved: booleanOf(raw.is_solved),
    solvedTime: timeOf(raw.solved_time),
    solverUserId: asString(raw.solver_user_id),
    isWhole: booleanOf(raw.is_whole),
    quote: asString(raw.quote),
    replies: normalizeReplies(raw.reply_list),
  };
}

function normalizeReplies(replyList: unknown): CommentReply[] {
  if (!isRecord(replyList)) return [];
  return asArray(replyList.replies).filter(isRecord).map(normalizeReply);
}

function normalizeReply(raw: Raw): CommentReply {
  return {
    replyId: asString(raw.reply_id) ?? "",
    userId: asString(raw.user_id),
    createTime: timeOf(raw.create_time),
    updateTime: timeOf(raw.update_time),
    elements: normalizeElements(raw.content),
  };
}

function normalizeElements(content: unknown): CommentElement[] {
  if (!isRecord(content)) return [];
  return asArray(content.elements)
    .filter(isRecord)
    .map((element) => ({
      type: asString(element.type) ?? "unknown",
      text: isRecord(element.text_run) ? asString(element.text_run.text) : undefined,
      url: isRecord(element.docs_link) ? asString(element.docs_link.url) : undefined,
      userId: isRecord(element.person) ? asString(element.person.user_id) : undefined,
    }));
}

function timeOf(value: unknown): string | undefined {
  return typeof value === "string" || typeof value === "number"
    ? formatTimestamp(value)
    : undefined;
}

function booleanOf(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
