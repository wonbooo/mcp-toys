import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';

type Draft = { base_url: string; model: string; temperature: number; revision: number };
type Result = { models: string[]; available: boolean; revision: number };
const profileKey = 'deskling.model.profiles';
function profiles(): Draft[] {
  try {
    return JSON.parse(localStorage.getItem(profileKey) ?? '[]') as Draft[];
  } catch {
    return [];
  }
}
export function ModelPanel({ visible }: { visible: boolean }) {
  const [draft, setDraft] = useState<Draft>();
  const [active, setActive] = useState<Draft>();
  const [key, setKey] = useState('');
  const [status, setStatus] = useState('');
  const [list, setList] = useState<string[]>([]);
  const [saved, setSaved] = useState(profiles);
  const [testMessage, setTestMessage] = useState(false);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    if (!visible) {
      setKey('');
      return;
    }
    if (draft) return;
    let alive = true;
    void invoke<Draft>('ai_get_settings')
      .then((value) => {
        if (!alive) return;
        setDraft(value);
        setActive(value);
      })
      .catch((e) => setStatus(String(e)));
    return () => {
      alive = false;
    };
  }, [visible, draft]);
  function change(patch: Partial<Draft>) {
    if (!draft) return;
    seq.current++;
    if (patch.base_url !== undefined) {
      setKey('');
      setList([]);
    }
    setStatus('草稿尚未应用');
    setDraft({ ...draft, ...patch });
  }
  async function check(apply: boolean) {
    if (!draft || busy) return;
    const id = ++seq.current;
    const clean = {
      base_url: draft.base_url.trim(),
      model: draft.model.trim(),
      temperature: draft.temperature,
      revision: draft.revision,
    };
    setBusy(true);
    setStatus(apply ? '正在验证并应用…' : '正在验证草稿…');
    try {
      const result = await invoke<Result>(apply ? 'ai_apply' : 'ai_probe', {
        settings: clean,
        key: key.trim() || null,
        testMessage,
      });
      if (seq.current !== id) return;
      setList(result.models);
      if (!apply) {
        setStatus(
          !result.models.length
            ? '连接成功，模型列表为空'
            : !result.available
              ? '连接成功，所选模型未列出'
              : '验证成功，正式配置未改变',
        );
        return;
      }
      const updated = { ...clean, revision: result.revision };
      setActive(updated);
      setDraft(updated);
      setKey('');
      setStatus('已应用');
      const next = [
        updated,
        ...saved.filter((s) => s.base_url !== updated.base_url || s.model !== updated.model),
      ].slice(0, 12);
      setSaved(next);
      try {
        localStorage.setItem(profileKey, JSON.stringify(next));
      } catch {
        setStatus('已应用，未能保存最近使用的服务列表');
      }
    } catch (e) {
      if (seq.current === id) setStatus(String(e));
    } finally {
      setBusy(false);
    }
  }
  if (!draft) return <p>{status || '读取模型配置…'}</p>;
  return (
    <section className="flex max-w-[620px] flex-col gap-3 rounded-xl bg-white p-4 text-sm">
      <strong>模型服务</strong>
      <p>
        当前使用 {active?.base_url} · {active?.model}
      </p>
      <fieldset className="flex flex-col gap-3" disabled={busy}>
        {saved.length > 0 && (
          <select
            aria-label="最近使用的服务"
            value=""
            onChange={(e) => {
              const record = saved[Number(e.target.value)];
              if (record) change({ base_url: record.base_url, model: record.model });
            }}
          >
            <option value="" disabled>
              切换最近使用的服务
            </option>
            {saved.map((s, i) => (
              <option key={s.base_url + s.model} value={i}>
                {s.base_url} · {s.model}
              </option>
            ))}
          </select>
        )}
        <label>
          服务地址
          <input
            className="cute-input w-full"
            value={draft.base_url}
            onChange={(e) => change({ base_url: e.target.value })}
          />
        </label>
        <label>
          模型
          <input
            list="model-list"
            className="cute-input w-full"
            value={draft.model}
            onChange={(e) => change({ model: e.target.value })}
          />
        </label>
        <datalist id="model-list">
          {list.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <label>
          API Key
          <input
            type="password"
            autoComplete="off"
            className="cute-input w-full"
            value={key}
            onChange={(e) => {
              change({});
              setKey(e.target.value);
            }}
            placeholder={
              active?.base_url === draft.base_url ? '留空沿用当前密钥' : '新地址需重新填入密钥'
            }
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={testMessage}
            onChange={(e) => {
              change({});
              setTestMessage(e.target.checked);
            }}
          />{' '}
          用一条 ping 消息验证，适合不支持模型列表的服务，可能产生费用
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="cute-btn" onClick={() => void check(false)}>
            测试连接
          </button>
          <button type="button" className="cute-btn-primary" onClick={() => void check(true)}>
            验证并应用
          </button>
          <button
            type="button"
            className="cute-btn"
            disabled={!active || busy}
            onClick={async () => {
              if (!active || !window.confirm('恢复上一次使用的模型和凭据？')) return;
              setBusy(true);
              try {
                const value = await invoke<Draft>('ai_rollback', { revision: active.revision });
                setDraft(value);
                setActive(value);
                setKey('');
                setList([]);
                setStatus('已恢复上一配置');
              } catch (e) {
                setStatus(String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            恢复上一配置
          </button>
          <button
            type="button"
            className="cute-btn"
            onClick={() => {
              setDraft(undefined);
              setKey('');
              setList([]);
              setStatus('');
            }}
          >
            重新读取
          </button>
          <button
            type="button"
            className="cute-btn"
            onClick={() => {
              if (window.confirm('清除当前使用服务的密钥？'))
                void invoke('ai_set_key', { key: '' })
                  .then(() => {
                    setDraft(undefined);
                    setKey('');
                    setStatus('已清除当前密钥');
                  })
                  .catch((e) => setStatus(String(e)));
            }}
          >
            清除当前密钥
          </button>
        </div>
      </fieldset>
      <p role="status">{status}</p>
    </section>
  );
}
