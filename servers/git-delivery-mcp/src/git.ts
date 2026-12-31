import { lstat, realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { InputError, pageOf } from "mcp-toys-operations";

export type Repos = Record<string, string>;
const invalid =
  "请用 GIT_DELIVERY_REPOS 设置仓库别名和绝对路径的 JSON 对象，或设置 GIT_DELIVERY_ROOT。";
export function repositories(env: Record<string, string | undefined> = process.env): Repos {
  if (!env.GIT_DELIVERY_REPOS)
    return env.GIT_DELIVERY_ROOT ? { default: env.GIT_DELIVERY_ROOT } : {};
  try {
    const entries = JSON.parse(env.GIT_DELIVERY_REPOS);
    if (
      !entries ||
      typeof entries !== "object" ||
      Array.isArray(entries) ||
      Object.entries(entries).some(
        ([key, dir]) => !key.trim() || typeof dir !== "string" || !isAbsolute(dir),
      )
    )
      return {};
    return entries;
  } catch {
    return {};
  }
}

const gitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    /^(path|pathext|systemroot|windir|tmp|temp|home|userprofile|localappdata|lang)$/i.test(name),
  ),
);
async function run(cwd: string, args: string[], allowed = [0]) {
  const p = Bun.spawn(
    [
      "git",
      "--no-pager",
      "--no-replace-objects",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "log.showSignature=false",
      "-c",
      "color.ui=false",
      ...args,
    ],
    {
      cwd,
      env: {
        ...gitEnv,
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
        GIT_NO_LAZY_FETCH: "1",
        GIT_ALLOW_PROTOCOL: "",
        LC_ALL: "C",
      },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    },
  );
  let expired = false;
  const timeout = setTimeout(() => {
    expired = true;
    p.kill();
  }, 12000);
  try {
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of p.stdout) {
      size += chunk.byteLength;
      if (size > 4 * 1024 * 1024) {
        p.kill();
        throw new InputError("Git 输出超过 4 MiB，请缩小查询范围。");
      }
      parts.push(chunk);
    }
    const code = await p.exited;
    if (expired) throw new InputError("Git 查询超时，请缩小范围。");
    if (!allowed.includes(code))
      throw new InputError("Git 查询失败，请确认仓库可访问、引用存在且本地历史完整。");
    return { code, text: Buffer.concat(parts).toString("utf8") };
  } finally {
    clearTimeout(timeout);
  }
}
const split = (text: string) => text.split("\0").filter(Boolean);
function commits(raw: string) {
  return split(raw).map((record) => {
    const [id, author, at, ...subject] = record.split("\x1f");
    return { id, author: author?.slice(0, 130), at, subject: subject.join(" ").slice(0, 550) };
  });
}
const fmt = "--format=%H%x1f%an%x1f%aI%x1f%s";
export class Repository {
  private constructor(
    readonly name: string,
    private cwd: string,
    readonly shallow: boolean,
  ) {}
  static async open(repos: Repos, alias?: string) {
    const keys = Object.keys(repos);
    if (!keys.length) throw new InputError(invalid);
    const key = alias ?? (keys.length === 1 ? keys[0] : undefined);
    if (!key || !Object.hasOwn(repos, key)) throw new InputError("请选择已配置的仓库别名。");
    const dir = repos[key];
    if (!dir || !isAbsolute(dir)) throw new InputError(invalid);
    const cwd = await realpath(dir);
    if (!(await lstat(cwd)).isDirectory()) throw new InputError("仓库目录无效。");
    if ((await run(cwd, ["rev-parse", "--show-prefix"])).text.trim())
      throw new InputError("请配置仓库根目录。");
    const shallow =
      (await run(cwd, ["rev-parse", "--is-shallow-repository"])).text.trim() === "true";
    return new Repository(key, cwd, shallow);
  }
  private async git(...args: string[]) {
    return (await run(this.cwd, args)).text;
  }
  async resolve(ref: string) {
    if (
      !/^(?:HEAD|[\p{L}\p{N}_@][\p{L}\p{N}_@./+-]*)$/u.test(ref) ||
      ref === "@" ||
      ref.includes("..") ||
      ref.includes("//") ||
      ref.endsWith("/")
    )
      throw new InputError("请使用普通分支名、完整引用或提交哈希。");
    const answer = await run(
      this.cwd,
      ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`],
      [0, 1, 128],
    );
    if (answer.code !== 0 || !/^[a-f0-9]{40,64}$/.test(answer.text.trim()))
      throw new InputError("本地没有找到对应提交，请检查引用名称。");
    if (ref !== "HEAD" && !ref.startsWith("refs/") && !/^[a-f0-9]{40,64}$/i.test(ref)) {
      const matches = await this.git(
        "for-each-ref",
        "--format=%(refname)",
        `refs/heads/${ref}`,
        `refs/tags/${ref}`,
        `refs/remotes/${ref}`,
      );
      const candidates = matches
        .trim()
        .split("\n")
        .filter((r) =>
          [`refs/heads/${ref}`, `refs/tags/${ref}`, `refs/remotes/${ref}`].includes(r),
        );
      if (candidates.length > 1)
        throw new InputError(
          "分支和标签同名，请指定 refs/heads/、refs/tags/ 或 refs/remotes/ 前缀。",
        );
    }
    return answer.text.trim();
  }
  async overview() {
    const raw = await this.git(
      "status",
      "--porcelain=v2",
      "--branch",
      "--untracked-files=normal",
      "--ignore-submodules=all",
      "--no-renames",
      "-z",
    );
    const fields = split(raw);
    const get = (key: string) =>
      fields.find((f) => f.startsWith(`# branch.${key} `))?.slice(10 + key.length);
    const ab = get("ab")?.match(/\+(\d+) -(\d+)/);
    return {
      repo: this.name,
      branch: get("head"),
      commit: get("oid"),
      upstream: get("upstream"),
      ahead: ab ? Number(ab[1]) : undefined,
      behind: ab ? Number(ab[2]) : undefined,
      staged: fields.filter((l) => l.startsWith("1 ") && l[2] !== ".").length,
      modified: fields.filter((l) => l.startsWith("1 ") && l[3] !== ".").length,
      conflicts: fields.filter((l) => l.startsWith("u ")).length,
      untrackedEntries: fields.filter((l) => l.startsWith("? ")).length,
      shallow: this.shallow,
    };
  }
  async issue(a: {
    ticket: string;
    ref?: string;
    refs: string[];
    checkPatch: boolean;
    page: number;
    limit: number;
  }) {
    const matches = await this.history({ ...a, includeMerges: false });
    const ids = matches.items.flatMap((row) => (row.id ? [row.id] : []));
    const verified = await this.verify(ids, a.refs, a.checkPatch);
    return {
      ...verified,
      ticket: a.ticket,
      page: matches.page,
      nextPage: matches.nextPage,
      partial: verified.partial || matches.partial,
      shallow: matches.shallow,
      items: verified.items.map((item, index) => ({ ...matches.items[index], ...item })),
      notice: "编号按提交说明匹配，可能有同号工单或未写编号的提交。请按标题核对。",
    };
  }
  async references(filter: string, page: number, limit: number) {
    const raw = await this.git(
      "for-each-ref",
      "--sort=refname",
      "--format=%(refname)%09%(objectname)%09%(committerdate:iso-strict)",
      "refs/heads",
      "refs/remotes",
      "refs/tags",
    );
    const rows = raw
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const [ref, objectId, committedAt] = l.split("\t");
        return { ref, objectId, committedAt };
      })
      .filter((r) => r.ref?.toLowerCase().includes(filter.toLowerCase()));
    return {
      repo: this.name,
      ...pageOf(rows, page, limit),
      basis: "本地引用快照，未执行 fetch。提交时间不代表部署时间。",
    };
  }
  async history(a: {
    ref?: string;
    keyword?: string;
    ticket?: string;
    from?: string;
    until?: string;
    author?: string;
    page: number;
    limit: number;
    includeMerges: boolean;
  }) {
    if (a.from && a.until && Date.parse(a.from) >= Date.parse(a.until))
      throw new InputError("开始时间应早于结束时间。");
    if (a.ticket && a.keyword) throw new InputError("工单号与关键词请二选一。");
    const tip = a.ref ? await this.resolve(a.ref) : undefined;
    const args = [
      "log",
      fmt,
      "-z",
      "--date-order",
      "-i",
      `--max-count=${a.limit + 1}`,
      `--skip=${(a.page - 1) * a.limit}`,
    ];
    if (!a.includeMerges) args.push("--no-merges");
    if (a.from) args.push(`--since-as-filter=${a.from}`);
    if (a.until) args.push(`--until=${a.until}`);
    if (a.ticket) {
      args.push("--extended-regexp", `--grep=(^|[^0-9])${a.ticket}([^0-9]|$)`);
      if (a.author) args.push(`--author=${a.author.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")}`);
    } else {
      args.push("--fixed-strings");
      if (a.keyword) args.push(`--grep=${a.keyword}`);
      if (a.author) args.push(`--author=${a.author}`);
    }
    args.push(...(tip ? [tip] : ["--branches", "--remotes", "--tags"]), "--");
    const rows = commits(await this.git(...args));
    return {
      repo: this.name,
      tip,
      shallow: this.shallow,
      partial: this.shallow,
      items: rows.slice(0, a.limit),
      page: a.page,
      nextPage: rows.length > a.limit ? a.page + 1 : undefined,
    };
  }
  async verify(ids: string[], refs: string[], checkPatch: boolean) {
    const targets = await Promise.all(
      refs.map(async (ref) => ({ ref, tip: await this.resolve(ref).catch(() => null) })),
    );
    const items = [];
    for (const value of ids) {
      const id = await this.resolve(value);
      const parents =
        checkPatch && !this.shallow
          ? (await this.git("rev-list", "--parents", "-n", "1", id)).trim().split(" ").slice(1)
          : [];
      const branches = [];
      for (const { ref, tip } of targets) {
        if (!tip) {
          branches.push({ ref, status: "unknown", reason: "本地引用不存在或不明确" });
          continue;
        }
        const isAncestor = await run(this.cwd, ["merge-base", "--is-ancestor", id, tip], [0, 1]);
        if (!isAncestor.code) {
          branches.push({ ref, tip, status: "contained" });
          continue;
        }
        if (this.shallow) {
          branches.push({ ref, tip, status: "unknown", reason: "浅克隆历史不完整" });
          continue;
        }
        if (checkPatch && parents.length === 1 && parents[0]) {
          const comparison = await this.git("cherry", tip, id, parents[0]);
          if (comparison.startsWith("- ")) {
            branches.push({ ref, tip, status: "equivalent_patch" });
            continue;
          }
        }
        branches.push({
          ref,
          tip,
          status: "not_contained",
          patchChecked: checkPatch && parents.length === 1,
        });
      }
      items.push({ id, branches });
    }
    return {
      repo: this.name,
      items,
      partial: items.some((i) => i.branches.some((b) => b.status === "unknown")),
      basis:
        "仅检查本地提交图。等价补丁可能来自 cherry-pick。包含提交无法证明未被回滚、已发布或已部署。",
    };
  }
  async compare(base: string, head: string, page: number, limit: number) {
    const [left, right] = await Promise.all([this.resolve(base), this.resolve(head)]);
    const [behind, ahead] = (
      await this.git("rev-list", "--left-right", "--count", `${left}...${right}`)
    )
      .trim()
      .split(/\s+/)
      .map(Number);
    const raw = split(
      await this.git(
        "diff",
        "--no-textconv",
        "--no-ext-diff",
        "--no-renames",
        "--numstat",
        "-z",
        left,
        right,
        "--",
      ),
    );
    const paths = raw.map((record) => {
      const [plus, minus, ...name] = record.split("\t");
      return {
        path: name.join("\t"),
        added: plus === "-" ? null : Number(plus),
        removed: minus === "-" ? null : Number(minus),
      };
    });
    const latest = commits(await this.git("log", fmt, "-z", "-n", "12", `${left}..${right}`, "--"));
    return {
      repo: this.name,
      baseId: left,
      headId: right,
      ahead,
      behind,
      partial: this.shallow,
      shallow: this.shallow,
      latest,
      ...pageOf(paths, page, limit),
      basis:
        "文件比较使用两个端点的完整快照，重命名按删除和新增统计。latest 只显示 head 独有的最近 12 条提交。",
    };
  }
}
