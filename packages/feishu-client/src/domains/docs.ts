import { FeishuError } from "../errors.ts";
import { extractToken } from "../ids.ts";
import { collectPages, recordItem } from "../pager.ts";
import { asArray, asNumber, asString, isRecord, type Raw } from "../util.ts";

export interface DocumentContent {
  documentId: string;
  title?: string;
  content: string;
  url?: string;
  /** 当输入是 wiki 链接时，记录原始 wiki token。 */
  resolvedFrom?: string;
}

export interface WikiNode {
  objToken: string;
  objType?: string;
  title?: string;
}

export interface WikiSearchItem {
  nodeToken: string;
  objToken?: string;
  objType?: string;
  title?: string;
  spaceId?: string;
  url?: string;
}

export interface AppendMarkdownResult {
  documentId: string;
  insertedBlockIds: string[];
  mappingIncomplete?: boolean;
  revisionId?: number;
  resolvedFrom?: string;
}

export interface CreatedDocument {
  documentId: string;
  title?: string;
  revisionId?: number;
  url?: string;
}

export interface DocumentSearchItem {
  docsToken: string;
  docsType: string;
  title?: string;
  ownerId?: string;
}

import { clamp, DocumentBlocks } from "./document-blocks.ts";

export type { DeleteBlockResult, DocBlockPage, UpdateBlockResult } from "./document-blocks.ts";
export class DocsApi extends DocumentBlocks {
  async readDocument(input: string): Promise<DocumentContent> {
    const resolved = await this.resolveDocxToken(input);

    const raw = await this.api.get<Raw>(
      `/open-apis/docx/v1/documents/${encodeURIComponent(resolved.documentId)}/raw_content`,
      { tokenType: "auto" },
    );

    let title = resolved.title;
    try {
      const meta = await this.api.get<Raw>(
        `/open-apis/docx/v1/documents/${encodeURIComponent(resolved.documentId)}`,
        { tokenType: "auto" },
      );
      const document = isRecord(meta.document) ? meta.document : meta;
      title = asString(document.title) ?? title;
    } catch {
      // 标题拿不到不影响正文读取。
    }

    return {
      documentId: resolved.documentId,
      title,
      content: asString(raw.content) ?? "",
      url: this.documentUrl(resolved.documentId),
      resolvedFrom: resolved.resolvedFrom,
    };
  }

  async searchDocuments(input: {
    query: string;
    count?: number;
    offset?: number;
    ownerIds?: string[];
    chatIds?: string[];
    docsTypes?: string[];
  }): Promise<{
    items: DocumentSearchItem[];
    hasMore: boolean;
    total?: number;
    nextOffset?: number;
  }> {
    const query = input.query.trim();
    if (!query) {
      throw new FeishuError("搜索关键词不能为空。", { kind: "config" });
    }

    const count = clamp(input.count ?? 20, 1, 50);
    const offset = Math.max(input.offset ?? 0, 0);
    if (offset + count >= 200) {
      throw new FeishuError("offset + count 必须小于 200，请缩小范围或换关键词。", {
        kind: "config",
      });
    }

    // 云文档搜索只支持 user_access_token。
    const data = await this.api.post<Raw>(
      "/open-apis/suite/docs-api/search/object",
      {
        search_key: query,
        count,
        offset,
        owner_ids: input.ownerIds,
        chat_ids: input.chatIds,
        docs_types: input.docsTypes,
      },
      { tokenType: "user" },
    );

    const items = asArray(data.docs_entities)
      .filter(isRecord)
      .map((entity) => ({
        docsToken: asString(entity.docs_token) ?? "",
        docsType: asString(entity.docs_type) ?? "unknown",
        title: asString(entity.title),
        ownerId: asString(entity.owner_id),
      }));
    const hasMore = data.has_more === true;

    return {
      items,
      hasMore,
      total: asNumber(data.total),
      nextOffset: hasMore ? offset + count : undefined,
    };
  }

  async searchWiki(input: {
    query: string;
    spaceId?: string;
    nodeId?: string;
    limit?: number;
    pageToken?: string;
  }): Promise<{
    items: WikiSearchItem[];
    truncated: boolean;
    pages: number;
    nextPageToken?: string;
  }> {
    const query = input.query.trim();
    if (!query) {
      throw new FeishuError("搜索关键词不能为空。", { kind: "config" });
    }

    const limit = clamp(input.limit ?? 20, 1, 100);

    const result = await collectPages<WikiSearchItem>({
      limit,
      pageSize: 50,
      pageToken: input.pageToken,
      key: "items",
      load: async (size, pageToken) => {
        const data = await this.api.request<Raw>("POST", "/open-apis/wiki/v1/nodes/search", {
          query: { page_size: size, page_token: pageToken },
          body: {
            query,
            space_id: input.spaceId,
            node_id: input.nodeId,
          },
          tokenType: "user",
        });

        return data;
      },
      map: (value) => {
        const raw = recordItem(value);
        const node = isRecord(raw.node) ? raw.node : raw;
        return {
          nodeToken: asString(node.node_token) ?? "",
          objToken: asString(node.obj_token),
          objType: asString(node.obj_type),
          title: asString(node.title),
          spaceId: asString(node.space_id),
          url: asString(node.url),
        };
      },
    });
    return result;
  }

  async appendMarkdown(input: {
    document: string;
    markdown: string;
    index?: number;
  }): Promise<AppendMarkdownResult> {
    if (!input.markdown.trim()) {
      throw new FeishuError("markdown 不能为空。", { kind: "config" });
    }

    const resolved = await this.resolveDocxToken(input.document);
    const converted = await this.api.post<Raw>(
      "/open-apis/docx/v1/documents/blocks/convert",
      { content_type: "markdown", content: input.markdown },
      { tokenType: "auto" },
    );

    const firstLevelIds = asArray(converted.first_level_block_ids).filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    );
    const descendants = asArray(converted.blocks).filter(isRecord).map(sanitizeBlock);

    if (firstLevelIds.length === 0 || descendants.length === 0) {
      throw new FeishuError("Markdown 没有转换成任何文档块。", {
        kind: "api",
        detail: converted,
      });
    }
    if (descendants.length > 1000) {
      throw new FeishuError(
        `转换后得到 ${descendants.length} 个块，创建嵌套块单次最多 1000 个，请拆分 Markdown 后分批追加。`,
        { kind: "config" },
      );
    }

    const data = await this.api.post<Raw>(
      `/open-apis/docx/v1/documents/${encodeURIComponent(
        resolved.documentId,
      )}/blocks/${encodeURIComponent(resolved.documentId)}/descendant`,
      {
        children_id: firstLevelIds,
        descendants,
        index: input.index,
      },
      { tokenType: "auto" },
    );

    const ids = new Map<string, string>();
    for (const row of asArray(data.block_id_relations).filter(isRecord)) {
      const temp = asString(row.temporary_block_id),
        real = asString(row.block_id);
      if (temp && real) ids.set(temp, real);
    }
    const insertedBlockIds = firstLevelIds.flatMap((id) => ids.get(id) ?? []);
    return {
      documentId: resolved.documentId,
      insertedBlockIds,
      mappingIncomplete: insertedBlockIds.length !== firstLevelIds.length || undefined,
      revisionId: asNumber(data.document_revision_id),
      resolvedFrom: resolved.resolvedFrom,
    };
  }

  async createDocument(input: { title?: string; folderToken?: string }): Promise<CreatedDocument> {
    const data = await this.api.post<Raw>(
      "/open-apis/docx/v1/documents",
      {
        title: input.title,
        folder_token: input.folderToken,
      },
      { tokenType: "auto" },
    );
    const document = isRecord(data.document) ? data.document : data;
    const documentId = asString(document.document_id);
    if (!documentId) {
      throw new FeishuError("创建文档成功，但响应里没有 document_id。", {
        kind: "api",
        detail: data,
      });
    }

    return {
      documentId,
      title: asString(document.title) ?? input.title,
      revisionId: asNumber(document.revision_id),
      url: this.documentUrl(documentId),
    };
  }

  async createDocumentWithMarkdown(input: {
    title?: string;
    markdown?: string;
    folderToken?: string;
  }): Promise<{
    document: CreatedDocument;
    appended?: AppendMarkdownResult;
    appendError?: string;
  }> {
    const document = await this.createDocument({
      title: input.title,
      folderToken: input.folderToken,
    });
    if (!input.markdown?.trim()) return { document };

    try {
      const appended = await this.appendMarkdown({
        document: document.documentId,
        markdown: input.markdown,
      });
      return { document, appended };
    } catch (error) {
      // 文档已经创建成功，正文写入失败时把两个结果都带回去，避免误以为整次调用没生效。
      return {
        document,
        appendError: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async resolveWikiNode(token: string): Promise<WikiNode> {
    const data = await this.api.get<Raw>("/open-apis/wiki/v2/spaces/get_node", {
      query: { token, obj_type: "wiki" },
      tokenType: "auto",
    });
    const node = isRecord(data.node) ? data.node : data;
    const objToken = asString(node.obj_token);
    if (!objToken) {
      throw new FeishuError(`wiki 节点 ${token} 没有返回 obj_token。`, {
        kind: "api",
        detail: data,
      });
    }
    return {
      objToken,
      objType: asString(node.obj_type),
      title: asString(node.title),
    };
  }

  protected async resolveDocxToken(input: string): Promise<{
    documentId: string;
    resolvedFrom?: string;
    title?: string;
  }> {
    const token = extractToken(input);
    const link = /^https?:\/\//i.test(input.trim());
    if (link ? !/\/wiki\//i.test(new URL(input).pathname) : !token.startsWith("wik"))
      return { documentId: token };
    const node = await this.resolveWikiNode(token);
    if (node.objType && node.objType !== "docx") {
      throw new FeishuError(`wiki 节点 ${input} 的对象类型是 ${node.objType}，不是 docx 文档。`, {
        kind: "config",
      });
    }
    return {
      documentId: node.objToken,
      resolvedFrom: `wiki:${token}`,
      title: node.title,
    };
  }

  private documentUrl(documentId: string): string | undefined {
    return this.api.config.webUrl
      ? `${this.api.config.webUrl}/docx/${encodeURIComponent(documentId)}`
      : undefined;
  }
}

function sanitizeBlock(raw: Raw): Raw {
  const block = { ...raw };
  delete block.parent_id;

  // 表格块里的 merge_info 是只读字段，创建时会报错。
  if (isRecord(block.table)) {
    const table = { ...block.table };
    delete table.merge_info;
    block.table = table;
  }
  return block;
}
