import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { collectPages, recordItem } from "../pager.ts";
import { asArray, asNumber, asString, isRecord, type Raw } from "../util.ts";
export interface DocBlockPage {
  documentId: string;
  items: Raw[];
  truncated: boolean;
  pages: number;
  nextPageToken?: string;
  resolvedFrom?: string;
}

export interface UpdateBlockResult {
  documentId: string;
  blockId: string;
  revisionId?: number;
  resolvedFrom?: string;
}

export interface DeleteBlockResult {
  documentId: string;
  blockId: string;
  parentBlockId: string;
  index: number;
  revisionId?: number;
  resolvedFrom?: string;
}

export abstract class DocumentBlocks {
  constructor(protected readonly api: FeishuHttpClient) {}
  protected abstract resolveDocxToken(
    input: string,
  ): Promise<{ documentId: string; resolvedFrom?: string }>;
  async listBlocks(input: {
    document: string;
    limit?: number;
    pageToken?: string;
    revisionId?: number;
  }): Promise<DocBlockPage> {
    const resolved = await this.resolveDocxToken(input.document);
    const limit = clamp(input.limit ?? 100, 1, 500);

    const result = await collectPages<Raw>({
      limit,
      pageSize: 500,
      pageToken: input.pageToken,
      key: "items",
      load: async (size, pageToken) => {
        const data = await this.api.get<Raw>(
          `/open-apis/docx/v1/documents/${encodeURIComponent(resolved.documentId)}/blocks`,
          {
            query: {
              page_size: size,
              page_token: pageToken,
              document_revision_id: input.revisionId,
              user_id_type: "open_id",
            },
            tokenType: "auto",
          },
        );

        return data;
      },
      map: recordItem,
    });
    return { ...result, documentId: resolved.documentId, resolvedFrom: resolved.resolvedFrom };
  }

  async updateBlockText(input: {
    document: string;
    blockId: string;
    text: string;
  }): Promise<UpdateBlockResult> {
    if (!input.text.trim()) {
      throw new FeishuError("text 不能为空。", { kind: "config" });
    }
    const blockId = input.blockId.trim();
    if (!blockId) {
      throw new FeishuError("blockId 不能为空。", { kind: "config" });
    }

    const resolved = await this.resolveDocxToken(input.document);
    const data = await this.api.patch<Raw>(
      `/open-apis/docx/v1/documents/${encodeURIComponent(
        resolved.documentId,
      )}/blocks/${encodeURIComponent(blockId)}`,
      {
        update_text_elements: {
          elements: [{ text_run: { content: input.text } }],
        },
      },
      { tokenType: "auto" },
    );

    return {
      documentId: resolved.documentId,
      blockId,
      revisionId: asNumber(data.document_revision_id),
      resolvedFrom: resolved.resolvedFrom,
    };
  }

  async planDelete(input: { document: string; blockId: string; revisionId?: number }) {
    const blockId = input.blockId.trim();
    if (!blockId) {
      throw new FeishuError("blockId 不能为空。", { kind: "config" });
    }

    const resolved = await this.resolveDocxToken(input.document);
    if (blockId === resolved.documentId) {
      throw new FeishuError("不能删除文档根块。", { kind: "config" });
    }

    const metadata = await this.api.get<Raw>(
      `/open-apis/docx/v1/documents/${encodeURIComponent(resolved.documentId)}`,
    );
    const version = asNumber(
      isRecord(metadata.document) ? metadata.document.revision_id : metadata.revision_id,
    );
    if (
      !version ||
      version < 1 ||
      !Number.isSafeInteger(version) ||
      (input.revisionId !== undefined && version !== input.revisionId)
    )
      throw new FeishuError("文档版本不可用或已变化，请重新预览。", { kind: "api" });
    const parent = await this.findParentBlock(resolved.documentId, blockId, version);
    return { ...resolved, ...parent, revisionId: version, blockId };
  }
  async deleteBlock(input: {
    document: string;
    blockId: string;
    revisionId?: number;
    clientToken?: string;
  }): Promise<DeleteBlockResult> {
    const parent = await this.planDelete(input);
    const resolved = parent;
    const blockId = parent.blockId;
    const data = await this.api.request<Raw>(
      "DELETE",
      `/open-apis/docx/v1/documents/${encodeURIComponent(
        resolved.documentId,
      )}/blocks/${encodeURIComponent(parent.parentBlockId)}/children/batch_delete`,
      {
        query: {
          document_revision_id: parent.revisionId,
          client_token: input.clientToken ?? crypto.randomUUID(),
        },
        body: { start_index: parent.index, end_index: parent.index + 1 },
        tokenType: "auto",
      },
    );

    return {
      documentId: resolved.documentId,
      blockId,
      parentBlockId: parent.parentBlockId,
      index: parent.index,
      revisionId: asNumber(data.document_revision_id),
      resolvedFrom: resolved.resolvedFrom,
    };
  }

  private async findParentBlock(
    documentId: string,
    blockId: string,
    revisionId: number,
  ): Promise<{ parentBlockId: string; index: number }> {
    let pageToken: string | undefined;

    for (let page = 1; page <= 20; page += 1) {
      const data = await this.api.get<Raw>(
        `/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/blocks`,
        {
          query: {
            document_revision_id: revisionId,
            page_size: 500,
            page_token: pageToken,
            user_id_type: "open_id",
          },
          tokenType: "auto",
        },
      );

      for (const raw of asArray(data.items)) {
        if (!isRecord(raw)) continue;
        const parentBlockId = asString(raw.block_id);
        if (!parentBlockId) continue;
        const index = asArray(raw.children).indexOf(blockId);
        if (index >= 0) return { parentBlockId, index };
      }

      const next = asString(data.page_token);
      if (data.has_more !== true || !next) break;
      pageToken = next;
    }

    throw new FeishuError(
      `在文档 ${documentId} 里找不到块 ${blockId} 的父块，可能 blockId 不存在或文档块过多。`,
      { kind: "config" },
    );
  }
}
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
