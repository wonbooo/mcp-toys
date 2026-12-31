import { useEffect, useRef, useState } from "react";
import { invoke, json, type Overview } from "./client";
import { execute, flows, type Outcome, type Step, shouldRetry, summarize } from "./flows";
import { linkedTasks, reviewSteps } from "./results";
export function Workflows({ o, write }: { o: Overview; write: (step: Step) => void }) {
  const [selected, set] = useState(0);
  const flow = flows[selected] ?? flows[0];
  return (
    <>
      <h1>工作流</h1>
      <p>独立读取各项证据。单步失败后继续，可取消或重试未完成的读取。</p>
      <div className="chips">
        {flows.map((f, i) => (
          <button
            type="button"
            key={f.name}
            className={i === selected ? "selected" : ""}
            onClick={() => set(i)}
          >
            {f.name}
          </button>
        ))}
      </div>
      {flow && <Run key={flow.name} o={o} write={write} name={flow.name} steps={flow.steps} />}
    </>
  );
}
function Run({
  o,
  steps,
  name,
  write,
}: {
  o: Overview;
  steps: Step[];
  name: string;
  write: (step: Step) => void;
}) {
  const [inputs, update] = useState(steps.map((s) => json(s.args)));
  const [rows, show] = useState<Record<number, Outcome>>({});
  const [busy, setBusy] = useState(false);
  const [error, report] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function start(retry = false) {
    const run = new AbortController();
    controller.current = run;
    setBusy(true);
    report("");
    try {
      const plan = steps.map((s, i) => ({ ...s, args: JSON.parse(inputs[i] ?? "{}") }));
      if (plan.some(({ args }) => !args || typeof args !== "object" || Array.isArray(args)))
        throw new Error();
      if (!retry) show({});
      await execute(
        plan,
        (s) => invoke(o, s, true, run.signal),
        run.signal,
        (i, out) => show((last) => ({ ...last, [i]: out })),
        retry ? rows : {},
      );
    } catch {
      report("每个步骤的参数都需要填写 JSON 对象。");
    } finally {
      setBusy(false);
    }
  }
  const review = reviewSteps(steps, rows).filter(Boolean).length;
  const summary = `${name}\n${summarize(steps, rows)}`;
  const complete = Object.values(rows).filter((r) => r.status !== "running").length;
  return (
    <section>
      <div className="bar">
        <h2>{name}</h2>
        <span>
          {complete} / {steps.length}
        </span>
        <progress max={steps.length} value={complete} />
        {busy ? (
          <button type="button" onClick={() => controller.current?.abort()}>
            停止
          </button>
        ) : (
          <>
            <button className="primary" type="button" onClick={() => void start()}>
              运行只读步骤
            </button>
            {!!complete && steps.some((_, i) => shouldRetry(rows[i])) && (
              <button type="button" onClick={() => void start(true)}>
                重试未完成项
              </button>
            )}
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {steps.map((s, i) => (
        <details key={s.tool} open={!!rows[i] && rows[i]?.status === "failed"}>
          <summary>
            <b>{String(i + 1).padStart(2, "0")}</b> {s.tool}{" "}
            <small>{rows[i]?.summary ?? "展开编辑参数"}</small>
          </summary>
          <textarea
            aria-label={s.tool}
            value={inputs[i]}
            disabled={busy}
            onChange={(e) => {
              update(inputs.map((v, k) => (k === i ? e.target.value : v)));
              show((last) => {
                const next = { ...last };
                delete next[i];
                return next;
              });
              report("");
            }}
          />
          {rows[i] && <pre>{json(rows[i]?.data)}</pre>}
        </details>
      ))}
      {!!complete && !busy && (
        <>
          <h3>核对摘要</h3>
          <pre>{summary}</pre>
          <div className="bar">
            <button type="button" onClick={() => void navigator.clipboard.writeText(summary)}>
              复制摘要
            </button>
            <button
              type="button"
              onClick={() =>
                write({
                  id: "deskling-control",
                  tool: "deskling_add_todo",
                  args: {
                    text: name + (review ? ` · 请核对 ${review} 个步骤` : " · 整理后续事项"),
                  },
                })
              }
            >
              准备桌宠待办
            </button>
            <button
              type="button"
              onClick={() =>
                write({
                  id: "feishu-work",
                  tool: "feishu_create_task",
                  args: { summary: `${name} · 跟进`, description: summary },
                })
              }
            >
              准备飞书任务
            </button>
            {linkedTasks(steps, rows).map((t, i) => (
              <button type="button" key={json(t)} onClick={() => write(t)}>
                关联待办 {i + 1} · {String(t.args.text).slice(0, 22)}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
