import { useState } from 'react';
import {
  type Backup,
  changes,
  combine,
  commitBackup,
  type Mode,
  parseBackup,
  parts,
  previousKey,
  type Section,
  sections,
  snapshot,
} from '../market/backup';
import { DEFAULT_WATCHLIST } from '../market/watchlist';
import { checkAktools, readAktoolsUrl, writeAktoolsUrl } from '../stocks/aktools';
import { DEFAULT_STOCKS } from '../stocks/watchlist';

function PanelSection({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-black/[0.07] bg-white/80 p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <h2 className="mb-3 text-[15px] font-semibold text-[#2b2b2b]">{title}</h2>
      <div className="flex flex-col gap-3">{children}</div>
      {note && (
        <p className="mt-2 text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">{note}</p>
      )}
    </section>
  );
}

/** 设置 → 行情：自选/提醒/持仓备份，以及可选 AKTools 地址。 */
export function MarketSettingsPanel() {
  const [before, setBefore] = useState(snapshot);
  const [incoming, setIncoming] = useState<Backup | null>(null);
  const [modes, setModes] = useState<Partial<Record<Section, Mode>>>({});
  const [address, setAddress] = useState(false);
  const [importText, setImportText] = useState('');
  const [status, setStatus] = useState('');
  const [aktools, setAktools] = useState(readAktoolsUrl);
  const [lastExport, setLastExport] = useState(() => {
    try {
      return localStorage.getItem('deskling.market.exported');
    } catch {
      return null;
    }
  });
  const [testing, setTesting] = useState(false);
  function preview(text: string) {
    setIncoming(null);
    try {
      const data = parseBackup(text);
      setBefore(snapshot());
      setIncoming(data);
      setAddress(false);
      setModes({});
      setStatus('请核对变更，合并时同一 ID 以备份为准');
    } catch (e) {
      setStatus(String(e));
    }
  }
  function commit(current: Backup, next: Backup, message: string) {
    try {
      if (JSON.stringify(snapshot()) !== JSON.stringify(current))
        throw new Error('数据已变动，请重新预览');
      commitBackup(current, next);
      setBefore(snapshot());
      setIncoming(null);
      setImportText('');
      setAktools(readAktoolsUrl());
      setStatus(message);
    } catch (e) {
      setStatus(`保存失败，未应用备份。${String(e)}`);
    }
  }
  function reset(clear: boolean) {
    if (
      !window.confirm(
        clear ? '清空全部自选、持仓和提醒？将保存恢复快照。' : '恢复默认自选？将保留持仓和提醒。',
      )
    )
      return;
    const current = snapshot();
    commit(
      current,
      clear
        ? { ...current, global: [], stocks: [], alerts: [], positions: [] }
        : { ...current, global: DEFAULT_WATCHLIST, stocks: DEFAULT_STOCKS },
      clear ? '已清空，必要时可从上次快照恢复' : '已恢复自选，持仓和提醒已保留',
    );
  }
  function download() {
    const a = document.createElement('a');
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(snapshot(), null, 2)], { type: 'application/json' }),
    );
    a.href = url;
    a.download = `deskling-market-${Date.now()}.json`;
    a.click();
    const at = new Date().toLocaleString();
    setLastExport(at);
    try {
      localStorage.setItem('deskling.market.exported', at);
    } catch {
      setStatus('无法记录导出时间');
    }
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const testAktools = async (): Promise<void> => {
    setTesting(true);
    setStatus('正在连接 AKTools…');
    try {
      await checkAktools(aktools);
      setStatus('AKTools 可用');
    } catch (reason) {
      setStatus(`AKTools 不可用：${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PanelSection
        title="自选、持仓与提醒"
        note="应用变更前自动保留上一次快照。导出文件包含个人数据，请妥善保存。"
      >
        <div className="flex flex-wrap gap-2">
          <small>上次请求导出 {lastExport ?? '暂无记录'}</small>
          <button className="cute-btn-primary" type="button" onClick={download}>
            导出备份文件
          </button>
          <label className="cute-btn cursor-pointer">
            从文件导入
            <input
              className="sr-only"
              type="file"
              accept="application/json,.json"
              onChange={async (e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (!file) return;
                setIncoming(null);
                try {
                  if (file.size > 2_000_000) throw new Error('文件过大');
                  preview(await file.text());
                } catch (err) {
                  setStatus(String(err));
                }
              }}
            />
          </label>
          <button
            className="cute-btn"
            type="button"
            onClick={() => {
              const raw = localStorage.getItem(previousKey);
              if (raw) {
                preview(raw);
                setModes({
                  global: 'replace',
                  stocks: 'replace',
                  positions: 'replace',
                  alerts: 'replace',
                });
              } else setStatus('还没有上次快照');
            }}
          >
            恢复上次快照
          </button>
        </div>
        <details>
          <summary>高级 · 复制或粘贴 JSON</summary>
          <button
            className="cute-btn"
            type="button"
            onClick={() =>
              void navigator.clipboard
                .writeText(JSON.stringify(snapshot()))
                .then(() => setStatus('已复制'))
                .catch((e) => setStatus(String(e)))
            }
          >
            复制当前备份
          </button>
          <textarea
            className="cute-input h-28 w-full"
            value={importText}
            placeholder="粘贴完整备份"
            onChange={(e) => {
              setIncoming(null);
              setImportText(e.target.value);
            }}
          />
          <button className="cute-btn" type="button" onClick={() => preview(importText)}>
            预览
          </button>
        </details>
        {incoming && (
          <>
            <table className="text-sm text-left">
              <thead>
                <tr>
                  {['类别', '当前', '新增', '修改', '删除', '处理方式'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {parts.map((k) => {
                  const diff = changes(before[k], incoming[k]);
                  const mode = modes[k] ?? 'merge';
                  return (
                    <tr key={k}>
                      <td>{sections[k]}</td>
                      <td>{before[k].length}</td>
                      <td>{mode === 'keep' ? 0 : diff.added}</td>
                      <td>{mode === 'keep' ? 0 : diff.modified}</td>
                      <td>{mode === 'replace' ? diff.removed : 0}</td>
                      <td>
                        <select
                          aria-label={sections[k]}
                          value={mode}
                          onChange={(e) => setModes({ ...modes, [k]: e.target.value as Mode })}
                        >
                          <option value="merge">合并</option>
                          <option value="keep">保留</option>
                          <option value="replace">替换</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {incoming.aktools !== before.aktools && (
              <label>
                <input
                  type="checkbox"
                  checked={address}
                  onChange={(e) => setAddress(e.target.checked)}
                />{' '}
                同时切换到 {incoming.aktools}
              </label>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                className="cute-btn-primary"
                onClick={() => {
                  try {
                    const next = combine(before, incoming, modes, address);
                    if (window.confirm('按预览应用变更？替换会删除备份中没有的记录。'))
                      commit(before, next, '已应用备份');
                  } catch (e) {
                    setStatus(String(e));
                  }
                }}
              >
                应用变更
              </button>
              <button className="cute-btn" type="button" onClick={() => setIncoming(null)}>
                取消
              </button>
            </div>
          </>
        )}
        <div role="status" className="text-sm">
          {status}
        </div>
      </PanelSection>
      <PanelSection title="恢复与清理">
        <div className="flex gap-2">
          <button type="button" className="cute-btn" onClick={() => reset(false)}>
            恢复默认自选
          </button>
          <button className="cute-btn text-red-700" type="button" onClick={() => reset(true)}>
            清空自选 / 提醒 / 持仓
          </button>
        </div>
      </PanelSection>
      <PanelSection
        title="AKTools（可选）"
        note="基本面、新闻、板块等数据需要本机另跑 AKTools：pip install aktools 后执行 python -m aktools。Deskling 不内置 Python。"
      >
        <div className="flex gap-2">
          <input
            className="cute-input min-w-0 flex-1"
            value={aktools}
            spellCheck={false}
            onChange={(event) => setAktools(event.target.value)}
          />
          <button
            type="button"
            className="cute-btn"
            onClick={() => {
              writeAktoolsUrl(aktools);
              setAktools(readAktoolsUrl());
              setStatus('已保存 AKTools 地址');
            }}
          >
            保存
          </button>
          <button
            type="button"
            className="cute-btn-primary"
            disabled={testing}
            onClick={() => void testAktools()}
          >
            {testing ? '测试中…' : '测试'}
          </button>
        </div>
      </PanelSection>
    </div>
  );
}
