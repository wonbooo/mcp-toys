import { useEffect, useState } from "react";
import { api, download, type Info, invoke, json, type Overview } from "./client";
import type { Outcome, Step } from "./flows";
export function Connection({
  id,
  o,
  reload,
  initial,
}: {
  id: string;
  o: Overview;
  reload: () => Promise<void>;
  initial?: Step;
}) {
  const desc = o.services.find((s) => s.id === id);
  const c = o.configs.find((v) => v.id === id);
  const [info, show] = useState<Info>();
  const [tool, choose] = useState(initial?.tool ?? "");
  const [args, setArgs] = useState(initial ? json(initial.args) : "{}");
  const [reply, result] = useState<Outcome>();
  const [write, enable] = useState(c?.write ?? false);
  const [status, report] = useState("");
  const [busy, setBusy] = useState(false);
  const p = o.p;
  useEffect(() => {
    let alive = true;
    api<Info>("inspect", { p, id })
      .then((v) => {
        if (alive) {
          show(v);
          choose((t) => t || v.tools[0]?.name || "");
        }
      })
      .catch((e) => {
        if (alive) report(String(e));
      });
    return () => {
      alive = false;
    };
  }, [id, p]);
  if (!desc || !c) return null;
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    report("");
    try {
      await fn();
    } catch (e) {
      report(String(e));
    } finally {
      setBusy(false);
    }
  }
  const current = info?.tools.find((t) => t.name === tool);
  const writable = current?.annotations?.readOnlyHint !== true;
  const previewId =
    reply?.status === "preview" ? (reply.data as Record<string, string>).previewId : undefined;
  function call(confirm = false) {
    void run(async () => {
      const values = JSON.parse(args);
      if (!values || typeof values !== "object" || Array.isArray(values))
        throw new Error("需要 JSON 对象");
      delete values.previewId;
      delete values.confirm;
      if (confirm) {
        if (
          !previewId ||
          !window.confirm(
            "确认在 " +
              p.project +
              " / " +
              p.environment +
              " / " +
              p.name +
              " 执行 " +
              tool +
              " ？",
          )
        )
          return;
        values.confirm = true;
        values.previewId = previewId;
      }
      result(undefined);
      try {
        const out = await invoke(o, { id, tool, args: values }, !writable);
        result(out);
        if (confirm && ["unknown", "partial"].includes(out.status))
          report("部分操作可能已生效，请先核对目标状态，避免重复写入。");
      } catch (e) {
        if (confirm) throw new Error("没有收到完整的写入结果，请先核对目标状态，避免重复写入。");
        throw e;
      }
    });
  }
  return (
    <>
      <div className="bar">
        <h1>{desc.label}</h1>
        <small>{desc.directory}</small>
        <button
          type="button"
          disabled={busy || !c.revision}
          onClick={() =>
            void run(async () => {
              const selected = desc.probe;
              const params = ["data-check", "redis-inspect"].includes(id)
                ? { checkConnection: true }
                : {};
              choose(selected);
              setArgs(json(params));
              result(undefined);
              const res = await invoke(o, { id, tool: selected, args: params }, true);
              result(res);
              report(`${selected} · ${res.summary}`);
            })
          }
        >
          试读 {desc.probe}
        </button>
        <button
          type="button"
          disabled={busy || !c.revision}
          onClick={() =>
            void run(async () => {
              show(await api<Info>("ping", { p, id }));
              report("已完成当前连接的 MCP 握手与 ping。业务可用性需试运行验证。");
            })
          }
        >
          连接诊断
        </button>
        <button
          type="button"
          disabled={!c.revision}
          onClick={() => void run(async () => download(await api("export", { p, id })))}
        >
          导出当前服务
        </button>
      </div>
      <p role="status">
        {status ||
          "工具目录 " +
            (info?.tools.length ?? "…") +
            " 项 · " +
            (info ? `${info.elapsed} ms` : "准备中") +
            " · " +
            (info?.configured ? "当前配置已握手" : "仅加载工具定义")}
      </p>
      <section>
        <details open={!c.revision}>
          <summary>
            连接设置　{c.write ? "允许确认写入" : "只读"} <small>版本 {c.revision}</small>
          </summary>
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              void run(async () => {
                await api("save", {
                  p,
                  id,
                  write,
                  revision: c.revision,
                  values: Object.fromEntries(desc.keys.map((k) => [k.name, data.get(k.name)])),
                  remove: data.getAll("remove"),
                });
                form.reset();
                result(undefined);
                await reload();
                report("配置已保存，请重新导出需要更新的客户端配置。");
              });
            }}
          >
            <div className="fields">
              {desc.keys.map((k) => (
                <div key={k.name}>
                  <label>
                    {k.name}
                    <input
                      name={k.name}
                      type={k.private ? "password" : "text"}
                      autoComplete="off"
                      defaultValue={c.values[k.name] ?? ""}
                      placeholder={
                        k.private
                          ? c.stored.includes(k.name)
                            ? "已保管，留空沿用"
                            : "写入系统凭据库"
                          : "按服务文档填写"
                      }
                    />
                  </label>
                  {c.stored.includes(k.name) && (
                    <label>
                      <input type="checkbox" name="remove" value={k.name} />
                      删除凭据
                    </label>
                  )}
                </div>
              ))}
            </div>
            <div className="bar">
              <button className="primary" type="submit" disabled={busy}>
                保存连接
              </button>
              {desc.write && (
                <label>
                  <input
                    type="checkbox"
                    checked={write}
                    disabled={p.environment === "prod"}
                    onChange={(e) => enable(e.target.checked)}
                  />
                  允许写工具，执行需再次确认
                </label>
              )}
            </div>
          </form>
        </details>
      </section>
      {info && (
        <section>
          <div className="bar">
            <h2>工具试运行</h2>
            <select
              disabled={busy}
              aria-label="选择工具"
              value={tool}
              onChange={(e) => {
                choose(e.target.value);
                result(undefined);
                setArgs("{}");
              }}
            >
              {info.tools.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.annotations?.readOnlyHint ? "读" : "写"} · {t.name}
                </option>
              ))}
            </select>
          </div>
          <p>{current?.description}</p>
          <details>
            <summary>参数定义</summary>
            <pre>{json(current?.inputSchema)}</pre>
          </details>
          <textarea
            aria-label="工具参数"
            disabled={busy}
            value={args}
            onChange={(e) => {
              setArgs(e.target.value);
              result(undefined);
            }}
          />
          <div className="bar">
            <button
              type="button"
              className="primary"
              disabled={busy || !c.revision || !current || (writable && !c.write)}
              onClick={() => call()}
            >
              {busy ? "处理中…" : writable ? "生成预览" : "试运行"}
            </button>
            {previewId && (
              <button className="danger" disabled={busy} type="button" onClick={() => call(true)}>
                确认执行
              </button>
            )}
            <small>
              {!c.revision ? "需先保存配置" : writable && !c.write ? "该连接只读" : reply?.summary}
            </small>
          </div>
          {reply && <pre>{json(reply.data)}</pre>}
        </section>
      )}
    </>
  );
}
