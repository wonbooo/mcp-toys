import { createHash } from "node:crypto";
import { mask, options, paging, required, server, short, tool } from "mcp-toys-kit";
import { FileScope } from "mcp-toys-local";
import { InputError, pageOf, sensitive } from "mcp-toys-operations";
import PostalMime from "postal-mime";
import { z } from "zod";

const maxSize = 1_000_000;
type Source = { id: string; bytes: Uint8Array; sent: boolean; remote?: boolean };
async function local() {
  const scope = new FileScope(process.env.MAIL_ROOT, "MAIL_ROOT", [".eml"]);
  const scan = await scope.walk("", 200, 20_000_000, maxSize);
  const sources: Source[] = [];
  for (const file of scan.files) {
    try {
      sources.push({ id: file, bytes: (await scope.read(file, maxSize)).bytes, sent: false });
    } catch {
      scan.partial = true;
    }
  }
  return { sources, partial: scan.partial };
}
type Inbox = Pick<import("imapflow").ImapFlow, "mailboxOpen" | "fetch">;
function mailId(id: string) {
  return createHash("sha256").update(id).digest("hex").slice(0, 24);
}
export async function readFolders(
  client: Inbox,
  folders: string[],
  mode: "headers" | "body" = "body",
  target?: string,
) {
  const sources: Source[] = [];
  let partial = false,
    budget = 20_000_000;
  if (folders[0] === folders[1]) throw new InputError("收件箱与发件箱不能相同。");
  for (const [index, folder] of folders.entries()) {
    const box = await client.mailboxOpen(folder, { readOnly: true });
    if (!box.exists) continue;
    if (box.exists > 50) partial = true;
    const ids: number[] = [];
    const range = `${String(Math.max(1, box.exists - 49))}:*`;
    // 先按 UID 和大小筛选，再读取原文，避免把超限附件下载到进程内。
    for await (const entry of client.fetch(range, {
      uid: true,
      size: true,
      ...(mode === "headers"
        ? {
            headers: [
              "Subject",
              "From",
              "To",
              "Reply-To",
              "Message-ID",
              "Date",
              "References",
              "In-Reply-To",
            ],
          }
        : {}),
    })) {
      const id = [index, box.uidValidity, entry.uid].join("-");
      if (target && mailId(id) !== target) continue;
      if (mode === "headers") {
        if (!entry.headers || entry.headers.length > 64000) {
          partial = true;
          continue;
        }
        sources.push({ id, bytes: entry.headers, sent: index === 1, remote: true });
        continue;
      }
      if (!entry.size || entry.size > maxSize || entry.size > budget) {
        partial = true;
        continue;
      }
      ids.push(entry.uid);
      budget -= entry.size;
    }
    if (!ids.length) continue;
    const pending = new Set(ids);
    for await (const entry of client.fetch(
      ids,
      { uid: true, size: true, source: { maxLength: maxSize + 1 } },
      { uid: true },
    )) {
      if (
        !pending.delete(entry.uid) ||
        !entry.source ||
        entry.source.length > maxSize ||
        entry.source.length !== entry.size
      ) {
        partial = true;
        continue;
      }
      sources.push({
        id: [index, box.uidValidity, entry.uid].join("-"),
        bytes: entry.source,
        remote: true,
        sent: index === 1,
      });
    }
    if (pending.size) partial = true;
  }
  return { sources, partial };
}
async function imap(mode: "headers" | "body", target?: string) {
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow({
    host: required("MAIL_IMAP_HOST"),
    port: 993,
    secure: true,
    auth: { user: required("MAIL_IMAP_USER"), pass: required("MAIL_IMAP_PASSWORD") },
    logger: false,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
    disableAutoIdle: true,
  });
  client.on("error", () => client.close());
  const folders = [process.env.MAIL_INBOX ?? "INBOX", required("MAIL_SENT_FOLDER")];
  try {
    await client.connect();
    return await readFolders(client, folders, mode, target);
  } finally {
    client.close();
  }
}
async function parseSource(src: Source, own: string[]) {
  const mail = await PostalMime.parse(src.bytes);
  const from = mail.from?.address ?? "";
  const sent = src.sent || own.includes(from.toLowerCase());
  const text = (
    mail.text ??
    mail.html?.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]*>/g, " ") ??
    ""
  ).trim();
  const id = src.remote
    ? mailId(src.id)
    : createHash("sha256").update(src.id).update(src.bytes).digest("hex").slice(0, 24);
  return {
    id,
    from,
    recipients: mail.to?.map((v) => v.address?.toLowerCase()) ?? [],
    sent,
    to: mail.replyTo?.[0]?.address ?? from,
    date: mail.date,
    subject: mail.subject ?? "",
    messageId: mail.messageId,
    references: [mail.inReplyTo, mail.references].filter(Boolean).join(" "),
    text,
  };
}
type Message = Awaited<ReturnType<typeof parseSource>>;
let headers: { at: number; scope: string; data: Awaited<ReturnType<typeof collect>> } | undefined;
async function messages(mode: "headers" | "body" = "headers", refresh = false, target?: string) {
  const scope = JSON.stringify(
    ["MAIL_IMAP_HOST", "MAIL_IMAP_USER", "MAIL_INBOX", "MAIL_SENT_FOLDER", "MAIL_SELF"].map(
      (k) => process.env[k],
    ),
  );
  if (refresh) headers = undefined;
  const cacheable = process.env.MAIL_SOURCE === "imap" && mode === "headers";
  if (cacheable && headers && headers.scope === scope && Date.now() - headers.at < 20000)
    return headers.data;
  const data = await collect(mode, target);
  if (cacheable) headers = { scope, data, at: Date.now() };
  return data;
}
async function collect(mode: "headers" | "body", target?: string) {
  const own = process.env.MAIL_SELF ? options("MAIL_SELF").map((s) => s.toLowerCase()) : [];
  const remote = process.env.MAIL_SOURCE === "imap";
  const { sources, partial } = await (remote ? imap(mode, target) : local());
  const rows: Message[] = [];
  let failed = 0;
  for (const source of sources) {
    try {
      rows.push(await parseSource(source, own));
    } catch {
      failed++;
    }
  }
  rows.sort((a, b) => (Date.parse(b.date ?? "") || 0) - (Date.parse(a.date ?? "") || 0));
  return {
    rows,
    meta: {
      source: remote ? "imap" : "eml",
      scanned: rows.length,
      headersOnly: remote && mode === "headers",
      partial: partial || failed > 0,
      failed,
    },
  };
}
function contact(key: string, value: string) {
  if (sensitive(key) || sensitive("email")) return "[邮箱]";
  return /^[^\s@<>]+@[^\s@<>]+$/.test(value) ? value : mask(value);
}
function summary(m: Message) {
  return {
    id: m.id,
    date: m.date,
    sent: m.sent,
    from: contact("from", m.from),
    subject: mask(m.subject).slice(0, 400),
  };
}
export function actions(text: string) {
  const lines = text.split(/\r?\n/);
  const found: string[] = [];
  for (const line of lines) {
    if (/^(?:On .+wrote:|[-]{2,}\s*(?:Original Message|原始邮件)|发件人[:：])/i.test(line)) break;
    if (
      !line.trim().startsWith(">") &&
      /请|麻烦|截止|待办|务必|需要|确认|TODO|please|could you|by (?:today|tomorrow)|deadline|action required/i.test(
        line,
      )
    )
      found.push(mask(line.trim()).slice(0, 400));
    if (found.length === 10) break;
  }
  return found;
}
export function candidates(
  m: Pick<Message, "subject" | "date" | "from">,
  sent: Pick<Message, "id" | "subject" | "recipients" | "date">[],
) {
  const subject = (v: string) =>
    v
      .trim()
      .replace(/^(?:(?:re|回复|答复|fw|fwd)\s*[:：]\s*)+/i, "")
      .toLowerCase();
  const topic = subject(m.subject);
  if (!topic || !m.from || !m.date) return [];
  return sent
    .filter((s) => {
      const gap = Date.parse(s.date ?? "") - Date.parse(m.date ?? "");
      return (
        subject(s.subject) === topic &&
        s.recipients.includes(m.from.toLowerCase()) &&
        gap >= 0 &&
        gap < 30 * 86400000
      );
    })
    .slice(0, 3)
    .map((s) => ({
      id: s.id,
      date: s.date,
      evidence: ["主题相同", "收件人匹配", "30 天内晚于来信"],
      verified: false,
    }));
}
export function createServer() {
  const mcp = server("mail-review-mcp");
  const query = z.string().trim().max(256).default("");
  tool(
    mcp,
    "mail_search",
    "在授权的 EML 或 IMAP 近期范围按主题、发件人检索。IMAP 仅在 includeBody=true 时扫描正文。",
    {
      ...paging,
      query,
      refresh: z.boolean().default(false),
      includeBody: z.boolean().default(false),
    },
    async (a) => {
      const { rows, meta } = await messages(a.includeBody ? "body" : "headers", a.refresh);
      const items = rows
        .filter((r) =>
          [r.from, r.subject, r.text].some((v) => v.toLowerCase().includes(a.query.toLowerCase())),
        )
        .map((m) => ({ ...summary(m), snippet: mask(m.text).slice(0, 220) }));
      return { ...meta, ...pageOf(items, a.page, a.limit) };
    },
    "remote",
  );
  tool(
    mcp,
    "mail_read",
    "按搜索结果 ID 查看邮件正文，不读取附件内容。",
    { id: short, offset: z.int().min(0).default(0) },
    async (a) => {
      const { rows } = await messages("body", true, a.id);
      const msg = rows.find((m) => m.id === a.id);
      if (!msg) throw new InputError("找不到邮件，请重新搜索。");
      const body = mask(msg.text);
      return {
        ...summary(msg),
        text: body.slice(a.offset, a.offset + 5000),
        nextOffset: body.length > a.offset + 5000 ? a.offset + 5000 : undefined,
      };
    },
    "remote",
  );
  tool(
    mcp,
    "mail_actions",
    "按常见中英文指令词提取收件正文中的待办候选。",
    { ...paging },
    async (a) => {
      const { rows, meta } = await messages("body");
      const items = rows
        .filter((m) => !m.sent)
        .flatMap((m) => actions(m.text).map((task) => ({ ...summary(m), task })));
      return { ...meta, ...pageOf(items, a.page, a.limit) };
    },
    "remote",
  );
  tool(
    mcp,
    "mail_unanswered",
    "根据已发邮件的引用头筛选可能未回复的邮件，结果限于当前范围。",
    { ...paging, heuristic: z.boolean().default(false), refresh: z.boolean().default(false) },
    async (a) => {
      if (!process.env.MAIL_SELF) throw new InputError("请用 MAIL_SELF 标识自己的发件地址。");
      const { rows, meta } = await messages("headers", a.refresh);
      const sent = rows.filter((m) => m.sent);
      const refs = new Set(sent.flatMap((s) => s.references.split(/\s+/)).filter(Boolean));
      const items = rows
        .filter((m) => !m.sent && (!m.messageId || !refs.has(m.messageId)))
        .map((m) => ({
          ...summary(m),
          candidates: a.heuristic ? candidates(m, sent) : undefined,
          reason: m.messageId ? "noReplyInScope" : "missingMessageId",
        }));
      return { ...meta, sentScanned: sent.length, ...pageOf(items, a.page, a.limit) };
    },
    "remote",
  );
  tool(
    mcp,
    "mail_draft",
    "用主题、待办和拟答复要点生成本地回复草稿。不会发送或写回邮箱。",
    { id: short, notes: z.string().trim().max(3000).optional() },
    async (a) => {
      const { rows } = await messages("body", true, a.id);
      const msg = rows.find((m) => m.id === a.id && !m.sent);
      if (!msg) throw new InputError("请指定一封收件。");
      const points = actions(msg.text)
        .slice(0, 4)
        .map((t) => `- ${t}\n  [填写答复]`)
        .join("\n");
      return {
        draftOnly: true,
        to: contact("to", msg.to),
        subject: mask(`Re: ${msg.subject.replace(/^re:\s*/i, "")}`),
        body: `你好，\n\n已收到关于「${mask(msg.subject)}」的邮件。\n\n${a.notes || points || "[填写答复和后续安排]"}\n\n谢谢！`,
      };
    },
    "remote",
  );
  return mcp;
}
