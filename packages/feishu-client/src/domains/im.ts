import type { FeishuHttpClient } from "../http.ts";
import { formatTimestamp, toEpochSeconds } from "../time.ts";
import { asArray, asNumber, asString, isRecord, type Raw } from "../util.ts";

export type ReceiveIdType = "open_id" | "chat_id" | "email" | "user_id" | "union_id";
export type MessageType = "text" | "post" | "interactive";

export interface ChatSummary {
  chatId: string;
  name?: string;
  description?: string;
  ownerId?: string;
  memberCount?: number;
  chatMode?: string;
  chatType?: string;
  external?: boolean;
}

export interface MessageSummary {
  messageId: string;
  chatId?: string;
  msgType: string;
  createTime?: string;
  senderId?: string;
  senderType?: string;
  text: string;
  parentId?: string;
  threadId?: string;
}

export interface SentMessage {
  messageId?: string;
  chatId?: string;
  createTime?: string;
}

export class ImApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async listChats(options: { limit?: number; pageToken?: string } = {}): Promise<{
    items: ChatSummary[];
    truncated: boolean;
    nextPageToken?: string;
  }> {
    const result = await this.api.getAll<Raw>("/open-apis/im/v1/chats", {
      query: { sort_type: "ByCreateTimeAsc" },
      tokenType: "auto",
      pageSize: 100,
      maxItems: clamp(options.limit ?? 100, 1, 200),
      pageToken: options.pageToken,
    });
    return {
      items: result.items.map(normalizeChat),
      truncated: result.truncated,
      nextPageToken: result.nextPageToken,
    };
  }

  async listMessages(options: {
    chatId: string;
    startTime?: string | number;
    endTime?: string | number;
    limit?: number;
    pageToken?: string;
  }): Promise<{ items: MessageSummary[]; truncated: boolean; nextPageToken?: string }> {
    const limit = clamp(options.limit ?? 50, 1, 200);
    const end = toEpochSeconds(options.endTime, Math.floor(Date.now() / 1000));
    const start = toEpochSeconds(options.startTime, end - 7 * 24 * 3600);

    const result = await this.api.getAll<Raw>("/open-apis/im/v1/messages", {
      query: {
        container_id_type: "chat",
        container_id: options.chatId,
        start_time: start,
        end_time: end,
        sort_type: "ByCreateTimeDesc",
      },
      // 该接口只支持 tenant_access_token，机器人必须在群里。
      tokenType: "tenant",
      pageSize: Math.min(limit, 50),
      maxItems: limit,
      pageToken: options.pageToken,
    });
    return {
      items: result.items.map(normalizeMessage),
      truncated: result.truncated,
      nextPageToken: result.nextPageToken,
    };
  }

  async sendMessage(input: {
    receiveId: string;
    receiveIdType: ReceiveIdType;
    msgType: MessageType;
    content: string;
    uuid?: string;
  }): Promise<SentMessage> {
    const data = await this.api.post<Raw>(
      "/open-apis/im/v1/messages",
      {
        receive_id: input.receiveId,
        msg_type: input.msgType,
        content: input.content,
        ...(input.uuid ? { uuid: input.uuid } : {}),
      },
      { query: { receive_id_type: input.receiveIdType }, tokenType: "tenant" },
    );
    return {
      messageId: asString(data.message_id),
      chatId: asString(data.chat_id),
      createTime: formatTimestamp(asString(data.create_time)),
    };
  }

  async replyMessage(input: {
    messageId: string;
    msgType: MessageType;
    content: string;
    replyInThread?: boolean;
    uuid?: string;
  }): Promise<SentMessage> {
    const data = await this.api.post<Raw>(
      `/open-apis/im/v1/messages/${encodeURIComponent(input.messageId)}/reply`,
      {
        msg_type: input.msgType,
        content: input.content,
        reply_in_thread: input.replyInThread,
        ...(input.uuid ? { uuid: input.uuid } : {}),
      },
      { tokenType: "tenant" },
    );
    return {
      messageId: asString(data.message_id),
      chatId: asString(data.chat_id),
      createTime: formatTimestamp(asString(data.create_time)),
    };
  }
}

function normalizeChat(raw: Raw): ChatSummary {
  return {
    chatId: asString(raw.chat_id) ?? "",
    name: asString(raw.name),
    description: asString(raw.description),
    ownerId: asString(raw.owner_id),
    memberCount: asNumber(raw.member_count),
    chatMode: asString(raw.chat_mode),
    chatType: asString(raw.chat_type),
    external: raw.external === true,
  };
}

function normalizeMessage(raw: Raw): MessageSummary {
  const sender = isRecord(raw.sender) ? raw.sender : undefined;
  const body = isRecord(raw.body) ? raw.body : {};
  const msgType = asString(raw.msg_type) ?? "unknown";
  return {
    messageId: asString(raw.message_id) ?? "",
    chatId: asString(raw.chat_id),
    msgType,
    createTime: formatTimestamp(asString(raw.create_time)),
    senderId: sender ? asString(sender.id) : undefined,
    senderType: sender ? asString(sender.sender_type) : undefined,
    text: extractMessageText(msgType, asString(body.content)),
    parentId: asString(raw.parent_id),
    threadId: asString(raw.thread_id),
  };
}

function extractMessageText(msgType: string, content: string | undefined): string {
  if (!content) return "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return content;
  }

  switch (msgType) {
    case "text":
      return isRecord(parsed) ? (asString(parsed.text) ?? "") : "";
    case "post":
      return extractPostText(parsed);
    case "interactive":
      return "[卡片消息]";
    case "image":
      return "[图片]";
    case "file":
      return "[文件]";
    case "audio":
      return "[音频]";
    case "media":
      return "[视频]";
    case "sticker":
      return "[表情]";
    case "share_chat":
      return "[群名片]";
    case "share_user":
      return "[个人名片]";
    case "system":
      return isRecord(parsed) ? (asString(parsed.text) ?? "") : "";
    default:
      return content;
  }
}

function extractPostText(parsed: unknown): string {
  const root = isRecord(parsed) && isRecord(parsed.zh_cn) ? parsed.zh_cn : parsed;
  if (!isRecord(root)) return "[富文本]";

  const title = asString(root.title) ?? "";
  const lines = asArray(root.content)
    .map((line) => {
      if (!Array.isArray(line)) return "";
      return line
        .map((segment) => {
          if (!isRecord(segment)) return "";
          if (segment.tag === "text" || segment.tag === "a") return asString(segment.text) ?? "";
          if (segment.tag === "at") {
            return `@${asString(segment.user_name) ?? asString(segment.user_id) ?? ""}`;
          }
          if (segment.tag === "img") return "[图片]";
          if (segment.tag === "media") return "[视频]";
          if (segment.tag === "emotion") return "[表情]";
          return "";
        })
        .join("");
    })
    .filter(Boolean);

  return [title, ...lines].filter(Boolean).join("\n");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
