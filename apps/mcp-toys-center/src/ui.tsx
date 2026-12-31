import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Connection } from "./Connection";
import type { Profile } from "./catalog";
import { api, download, json, type Overview } from "./client";
import type { Step } from "./flows";
import { Workflows } from "./Workflows";

const nav = ["服务目录", "工作流", "调用记录", "项目与环境"];
function Audit({ p }: { p: Profile }) {
  const [rows, set] = useState<Record<string, string>[]>([]);
  const [filter, choose] = useState("");
  const [find, search] = useState("");
  const [count, refresh] = useState(0);
  useEffect(() => {
    void count;
    void api<typeof rows>("audit", { p, filter }).then(set);
  }, [p, filter, count]);
  return (
    <>
      <h1>调用记录</h1>
      <p>当前连接最近 200 次调用。慢调用从 1.5 秒起计，记录不包含参数和正文。</p>
      <div className="bar">
        <select aria-label="过滤调用" value={filter} onChange={(e) => choose(e.target.value)}>
          <option value="">全部操作</option>
          <option value="errors">需核对</option>
          <option value="slow">慢调用</option>
          <option value="writes">写入与预览</option>
        </select>
        <input
          placeholder="查找服务、工具或追踪编号"
          value={find}
          onChange={(e) => search(e.target.value)}
        />
        <button type="button" onClick={() => refresh((v) => v + 1)}>
          刷新
        </button>
      </div>
      <section>
        {!rows.length && <p>尚无匹配的调用。可先到服务目录试运行。</p>}
        {rows
          .filter((r) => json(r).includes(find))
          .map((r) => (
            <details key={r.trace + String(r.time)}>
              <summary>
                {new Date(Number(r.time)).toLocaleString()}　{r.tool}　{r.mode} · {r.status}{" "}
                <small>{r.duration} ms</small>
              </summary>
              <pre>{json(r)}</pre>
            </details>
          ))}
      </section>
    </>
  );
}
function App() {
  const [o, show] = useState<Overview>();
  const [view, go] = useState("服务目录");
  const [initial, prepare] = useState<Step>();
  const [find, search] = useState("");
  const [error, report] = useState("");
  const load = useCallback(async (p?: Profile) => {
    try {
      show(await api<Overview>("list", { p }));
      report("");
    } catch (e) {
      report(String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!o) return <p role="status">{error || "正在加载本机项目…"}</p>;
  const p = o.p;
  function navigate(v: string) {
    prepare(undefined);
    go(v);
    report("");
  }
  return (
    <div className="shell">
      <aside>
        <div className="brand">
          <i>✳</i> MCP 工作台
        </div>
        <label>
          当前项目与连接
          <select
            value={json(p)}
            onChange={(e) => {
              navigate("服务目录");
              void load(JSON.parse(e.target.value));
            }}
          >
            {o.profiles.map((row) => (
              <option key={json(row)} value={json(row)}>
                {row.project} / {row.environment} / {row.name}
              </option>
            ))}
          </select>
        </label>
        <nav>
          {nav.map((title, i) => (
            <button
              key={title}
              className={title === view || (!i && !nav.includes(view)) ? "active" : ""}
              type="button"
              onClick={() => navigate(title)}
            >
              <span>0{i + 1}</span>
              {title}
            </button>
          ))}
        </nav>
        <footer>
          仅限本机 · Bun 1.4.2
          <br />
          密钥保存在系统凭据库
        </footer>
      </aside>
      <main key={json(p)}>
        <header>
          <strong>{p.project}</strong>
          <span className="badge">{p.environment.toUpperCase()}</span>
          {p.name}
          <small>{p.environment === "prod" ? "生产只读" : "逐服务授权"}</small>
        </header>
        {error && <p role="alert">{error}</p>}
        {view === "服务目录" ? (
          <>
            <div className="bar">
              <h1>服务目录</h1>
              <span>{o.services.length} 个服务</span>
              <input
                aria-label="搜索服务"
                placeholder="搜索名称或标识"
                value={find}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <p>选择服务查看工具与参数。已保存配置的服务可做握手诊断和试运行。</p>
            <div className="grid">
              {o.services
                .filter((s) => (s.id + s.label).toLowerCase().includes(find.trim().toLowerCase()))
                .map((s) => {
                  const c = o.configs.find((v) => v.id === s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className="tile"
                      onClick={() => navigate(s.id)}
                    >
                      <small>{c?.revision ? (c.write ? "读写" : "只读") : "待配置"}</small>
                      <strong>{s.label}</strong>
                      <code>{s.id}</code>
                      <span>{c?.revision ? "查看工具 ↗" : "配置连接 ↗"}</span>
                    </button>
                  );
                })}
            </div>
          </>
        ) : view === "工作流" ? (
          <Workflows
            o={o}
            write={(step) => {
              prepare(step);
              go(step.id);
            }}
          />
        ) : view === "调用记录" ? (
          <Audit p={p} />
        ) : view === "项目与环境" ? (
          <>
            <h1>项目与环境</h1>
            <p>每组项目、环境和连接名称均独立保存。新增连接默认无配置，生产环境固定只读。</p>
            <section>
              <h2>新增连接</h2>
              <form
                className="bar"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const data = Object.fromEntries(new FormData(e.currentTarget)) as Profile;
                  try {
                    await api("create", { p: data });
                    await load(data);
                    navigate("服务目录");
                  } catch (e) {
                    report(String(e));
                  }
                }}
              >
                <input name="project" placeholder="项目名称" maxLength={64} required />
                <select aria-label="环境" name="environment">
                  {["dev", "test", "uat", "prod"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <input name="name" placeholder="连接名称" maxLength={64} required />
                <button className="primary" type="submit">
                  创建并切换
                </button>
              </form>
            </section>
            <section>
              <h2>导出本机客户端配置</h2>
              <p>
                已保存 {o.configs.filter((c) => c.revision).length}{" "}
                个服务。导出的入口通过本机网关运行，连接更改后请重新导出。
              </p>
              <button type="button" onClick={() => void api("export", { p }).then(download)}>
                下载 mcp.json
              </button>
            </section>
          </>
        ) : (
          <Connection
            id={view}
            key={view + o.configs.find((c) => c.id === view)?.revision}
            o={o}
            reload={() => load(p)}
            initial={initial}
          />
        )}
      </main>
    </div>
  );
}
const node = document.getElementById("root");
if (node) createRoot(node).render(<App />);
