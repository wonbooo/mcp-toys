import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Entry } from "@napi-rs/keyring";
import { type Config, demo, initial, type Profile, profile, secret, service } from "./catalog";
export const vault = {
  read: (id: string) => new Entry("mcp-toys-center", id).getPassword(),
  write: (id: string, v: string) => new Entry("mcp-toys-center", id).setPassword(v),
  delete: (id: string) => new Entry("mcp-toys-center", id).deleteCredential(),
};
const key = (p: Profile) => JSON.stringify(profile.parse(p));
type Row = { data: string; refs: string; enabled: number; revision: number };
type Audit = {
  service: string;
  tool: string;
  mode: string;
  duration: number;
  status: string;
  trace: string;
  operation: string;
};
export class Store {
  db: Database;
  constructor(
    readonly dir = join(homedir(), ".mcp-toys", "center"),
    private readonly keys = vault,
  ) {
    if (dir !== ":memory:") mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.db = new Database(dir === ":memory:" ? dir : join(dir, "center.sqlite"), {
      create: true,
      strict: true,
    });
    this.db.run("PRAGMA busy_timeout=3000");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS config(scope TEXT,id TEXT,data TEXT,refs TEXT,enabled INTEGER,revision INTEGER,PRIMARY KEY(scope,id)); CREATE TABLE IF NOT EXISTS audit(scope TEXT,time INTEGER,service TEXT,tool TEXT,mode TEXT,duration INTEGER,status TEXT,trace TEXT,operation TEXT);CREATE TABLE IF NOT EXISTS profiles(scope TEXT PRIMARY KEY)",
    );
    if (!this.profiles().length)
      this.db.transaction(() => {
        for (const r of initial()) this.save(demo, r.id, r.values, false, 0);
      })();
  }
  profiles() {
    return this.db
      .query<{ scope: string }, []>("SELECT scope FROM profiles ORDER BY scope")
      .all()
      .map((r) => profile.parse(JSON.parse(r.scope)));
  }
  create(p: Profile) {
    this.db.run("INSERT OR IGNORE INTO profiles VALUES (?)", [key(p)]);
  }
  private row(p: Profile, id: string) {
    return this.db
      .query<Row, [string, string]>("SELECT * FROM config WHERE scope=? AND id=?")
      .get(key(p), id);
  }
  get(p: Profile, id: string): Config {
    const row = this.row(p, id);
    return {
      id,
      values: JSON.parse(row?.data ?? "{}"),
      write: p.environment !== "prod" && !!row?.enabled && service(id).write,
      stored: Object.keys(JSON.parse(row?.refs ?? "{}")),
      revision: row?.revision ?? 0,
    };
  }
  save(
    p: Profile,
    id: string,
    values: Record<string, string>,
    write: boolean,
    revision: number,
    remove: string[] = [],
  ) {
    const item = service(id);
    if (write && (p.environment === "prod" || !item.write)) throw new Error("该环境或服务只读");
    const prev = this.row(p, id);
    if ((prev?.revision ?? 0) !== revision) throw new Error("连接已更新，请刷新");
    const old: Record<string, string> = JSON.parse(prev?.refs ?? "{}");
    const previous: Record<string, string> = JSON.parse(prev?.data ?? "{}");
    // 地址、身份或环境别名改变时，禁止把原连接的凭据自动交给新目标。
    const bindings: Record<string, string[]> = {
      API_TOKENS: ["API_BASES"],
      ZENTAO_PASSWORD: ["ZENTAO_BASE_URL", "ZENTAO_ACCOUNT"],
      ZENTAO_TOKEN: ["ZENTAO_BASE_URL", "ZENTAO_ACCOUNT"],
      GITLAB_TOKEN: ["GITLAB_URL"],
      JENKINS_TOKEN: ["JENKINS_URL", "JENKINS_USER"],
      MAIL_IMAP_PASSWORD: ["MAIL_IMAP_HOST", "MAIL_IMAP_USER"],
      FEISHU_USER_TOKEN: ["FEISHU_BASE_URL", "FEISHU_APP_ID"],
      FEISHU_APP_SECRET: ["FEISHU_BASE_URL", "FEISHU_APP_ID"],
    };
    for (const k of Object.keys(old))
      if (
        !remove.includes(k) &&
        !values[k]?.trim() &&
        bindings[k]?.some((field) => (previous[field] ?? "") !== (values[field]?.trim() ?? ""))
      )
        throw new Error("修改连接目标后必须重新提供或移除凭据");
    const refs = { ...old };
    const data: Record<string, string> = {};
    const created: string[] = [];
    try {
      for (const k of remove) delete refs[k];
      for (const [k, value] of Object.entries(values)) {
        if (!item.keys.some((f) => f.name === k) || value.includes("\0"))
          throw new Error("无效配置项");
        if (!value.trim()) continue;
        if (secret(k)) {
          const reference = randomUUID();
          this.keys.write(reference, value);
          refs[k] = reference;
          created.push(reference);
        } else {
          if (
            /:\/\/[^/\s"]+@|(?:password|secret|token|authorization|api[_-]?key)["']?\s*[:=]/i.test(
              value,
            )
          )
            throw new Error("普通字段不能包含凭据");
          if (
            [
              "API_BASES",
              "API_GET_ALLOW",
              "CI_JOBS",
              "CI_VERSION_URLS",
              "DB_ALLOW",
              "DEV_SERVICES",
              "GIT_DELIVERY_REPOS",
            ].includes(k)
          )
            JSON.parse(value);
          data[k] = value.trim();
        }
      }
      this.db
        .transaction(() => {
          this.create(p);
          const result = this.db.run(
            "INSERT INTO config VALUES(?,?,?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET data=excluded.data,refs=excluded.refs,enabled=excluded.enabled,revision=excluded.revision WHERE config.revision=?",
            [
              key(p),
              id,
              JSON.stringify(data),
              JSON.stringify(refs),
              Number(write),
              revision + 1,
              revision,
            ],
          );
          if (!result.changes) throw new Error("连接已变化");
        })
        .immediate();
    } catch (e) {
      for (const ref of created) this.keys.delete(ref);
      throw e;
    }
    for (const [k, ref] of Object.entries(old)) if (refs[k] !== ref) this.keys.delete(ref);
    return this.get(p, id);
  }
  environment(p: Profile, c: Config) {
    const row = this.row(p, c.id);
    if (!row || row.revision !== c.revision) throw new Error("请先配置服务或更新导出");
    const env: Record<string, string> = { ...JSON.parse(row.data) };
    for (const [k, id] of Object.entries(JSON.parse(row.refs) as Record<string, string>)) {
      const value = this.keys.read(id);
      if (!value) throw new Error("凭据不可用");
      env[k] = value;
    }
    if (["feishu-work", "work-brief"].includes(c.id))
      env.FEISHU_TOKEN_FILE = join(this.dir, "oauth", `${String(Bun.hash(key(p) + c.id))}.json`);
    const enabled = c.write && p.environment !== "prod" && row.enabled ? "1" : "0";
    env.ZENTAO_ENABLE_WRITE = enabled;
    env.FEISHU_ENABLE_WRITE = enabled;
    env.DESKLING_ENABLE_WRITE = enabled;
    return env;
  }
  record(p: Profile, a: Audit) {
    const valid = (v: string) => (/^[A-Za-z0-9-]{1,96}$/.test(v) ? v : "");
    this.db.run("INSERT INTO audit VALUES(?,?,?,?,?,?,?,?,?)", [
      key(p),
      Date.now(),
      a.service,
      a.tool,
      a.mode,
      a.duration,
      a.status,
      valid(a.trace) || randomUUID(),
      valid(a.operation),
    ]);
    this.db.run("DELETE FROM audit WHERE rowid<=(SELECT MAX(rowid)-10000 FROM audit)");
  }
  audit(p: Profile, filter: string) {
    const clause =
      filter === "errors"
        ? " AND status NOT IN ('success','preview')"
        : filter === "slow"
          ? " AND duration>=1500"
          : filter === "writes"
            ? " AND mode IN ('execute','preview')"
            : "";
    return this.db
      .query(`SELECT * FROM audit WHERE scope=?${clause} ORDER BY rowid DESC LIMIT 200`)
      .all(key(p));
  }
}
