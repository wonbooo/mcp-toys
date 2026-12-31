import { lstat, open, readdir, realpath } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { InputError, pageOf } from "mcp-toys-operations";

export class FileScope {
  constructor(
    private readonly dir: string | undefined,
    private readonly variable: string,
    private readonly types: readonly string[],
  ) {}

  private async root() {
    if (!this.dir || !isAbsolute(this.dir))
      throw new InputError(`请先用 ${this.variable} 设置要开放的目录绝对路径。`);
    const root = await realpath(this.dir);
    if (!(await lstat(root)).isDirectory()) throw new InputError("指定的根目录无效。");
    return root;
  }
  private async locate(name: string, dir = false) {
    const root = await this.root();
    if (dir && !name) return root;
    const parts = name.split(/[\\/]/);
    if (isAbsolute(name) || parts.some((s) => !s || s.startsWith(".") || /[. ]$|:|\p{Cc}/u.test(s)))
      throw new InputError("只能使用根目录内的相对路径，不可访问隐藏文件或父目录。");
    let path = root;
    for (const part of parts) {
      path = resolve(path, part);
      const info = await lstat(path).catch(() => undefined);
      if (!info || info.isSymbolicLink()) throw new InputError("路径不存在或包含软链接。");
    }
    const target = await realpath(path);
    const sub = relative(root, target);
    if (!sub || isAbsolute(sub) || sub === ".." || sub.startsWith(`..${sep}`))
      throw new InputError("路径不在允许的目录中。");
    const info = await lstat(target);
    if (
      dir
        ? !info.isDirectory()
        : !info.isFile() || !this.types.includes(extname(target).toLowerCase())
    )
      throw new InputError("目录或文件类型不支持。");
    return target;
  }

  async walk(directory = "", maxFiles = 300, maxBytes = 12_000_000, maxFileBytes = 2_000_000) {
    const queue = [directory];
    const stamps = new Map<string, string>();
    const files: string[] = [];
    let budget = 500,
      skipped = 0,
      partial = false;
    const ignore = new Set([
      "node_modules",
      "dist",
      "target",
      "build",
      "coverage",
      "out",
      "vendor",
    ]);
    while (queue.length > 0) {
      const dir = queue.shift() ?? "";
      for (let page = 1; ; page++) {
        if (--budget < 0) return { files, stamps, skipped, partial: true };
        const batch = await this.list(dir, page, 200);
        for (const item of batch.items) {
          if (item.kind === "directory") {
            if (!ignore.has(item.path.split("/").pop() ?? "")) queue.push(item.path);
          } else if (files.length >= maxFiles) return { files, stamps, skipped, partial: true };
          else if ((item.bytes ?? 0) > Math.min(maxFileBytes, maxBytes)) {
            skipped++;
            partial = true;
          } else {
            files.push(item.path);
            stamps.set(item.path, `${String(item.bytes)}|${item.modified}`);
            maxBytes -= item.bytes ?? 0;
          }
        }
        if (!batch.hasMore) break;
      }
    }
    return { files, stamps, skipped, partial };
  }

  async list(directory: string, page: number, limit: number) {
    const path = await this.locate(directory, true);
    const entries = await readdir(path, { withFileTypes: true });
    const found = entries.filter(
      (d) =>
        !d.name.startsWith(".") &&
        !d.isSymbolicLink() &&
        (d.isDirectory() || (d.isFile() && this.types.includes(extname(d.name).toLowerCase()))),
    );
    found.sort(
      (a, b) =>
        Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name, "zh-CN"),
    );
    const result = pageOf(found, page, limit);
    return {
      ...result,
      items: await Promise.all(
        result.items.map(async (item) => {
          const name = [directory.replaceAll("\\", "/"), item.name].filter(Boolean).join("/");
          if (item.isDirectory()) return { path: name, kind: "directory" };
          const st = await lstat(resolve(path, item.name));
          return { path: name, kind: "file", bytes: st.size, modified: st.mtime.toISOString() };
        }),
      ),
    };
  }

  async read(name: string, maxBytes: number, tail = false) {
    const target = await this.locate(name);
    const file = await open(target, "r");
    try {
      const before = await file.stat();
      if (!before.isFile() || (!tail && before.size > maxBytes))
        throw new InputError("文件超过读取上限，请缩小范围后重试。");
      const start = Math.max(0, before.size - maxBytes);
      const bytes = Buffer.alloc(before.size - start);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, start + offset);
        if (!bytesRead) throw new InputError("文件在读取时被截断，请重试。");
        offset += bytesRead;
      }
      const after = await file.stat();
      if (
        after.size < before.size ||
        (after.size === before.size && after.mtimeMs !== before.mtimeMs)
      )
        throw new InputError("文件在读取时被修改，请重试。");
      return {
        bytes,
        start,
        size: before.size,
        modified: before.mtime.toISOString(),
        grew: after.size !== before.size,
      };
    } finally {
      await file.close();
    }
  }
}
export type Encoding = "utf-8" | "gb18030" | "utf-16le";
export function decode(bytes: Uint8Array, encoding: Encoding) {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    throw new InputError("文件解码失败，请确认编码后重试。");
  }
}
