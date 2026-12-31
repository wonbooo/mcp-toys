import { readDoc } from "mcp-toys-documents";

type Scope = Parameters<typeof readDoc>[0];
type Entry = Awaited<ReturnType<typeof extract>>;
async function extract(scope: Scope, file: string, stamp: string | undefined) {
  const doc = await readDoc(scope, file);
  let size = 0;
  const lines = doc.lines.map((row) => {
    size += row.text.length + row.heading.length + 1;
    return { ...row, body: row.text.toLowerCase(), title: row.heading.toLowerCase() };
  });
  return { stamp, lines, size };
}
export class Index {
  private readonly entries = new Map<string, Entry>();
  private size = 0;
  private folder = "";
  clear() {
    this.entries.clear();
    this.size = 0;
  }
  begin(directory: string, files: string[], refresh: boolean) {
    if (refresh || directory !== this.folder) this.clear();
    this.folder = directory;
    const current = new Set(files);
    for (const k of this.entries.keys()) if (!current.has(k)) this.remove(k);
  }
  private remove(k: string) {
    this.size -= this.entries.get(k)?.size ?? 0;
    this.entries.delete(k);
  }
  async load(scope: Scope, file: string, stamp: string | undefined) {
    const cached = this.entries.get(file);
    if (cached && cached.stamp === stamp && stamp) return { lines: cached.lines, hit: true };
    this.remove(file);
    const item = await extract(scope, file, stamp);
    this.remove(file);
    if (this.size + item.size <= 4000000 && this.entries.size < 200) {
      this.entries.set(file, item);
      this.size += item.size;
    }
    return { lines: item.lines, hit: false };
  }
  status() {
    return { indexed: this.entries.size, characters: this.size };
  }
}
