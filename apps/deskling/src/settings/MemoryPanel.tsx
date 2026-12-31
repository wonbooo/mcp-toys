import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useState } from 'react';
import type { MemoryEntry } from '../ui/chat/types';
export function MemoryPanel() {
  const [rows, setRows] = useState<MemoryEntry[]>([]),
    [query, setQuery] = useState(''),
    [error, setError] = useState('');
  const reload = useCallback(async () => {
    try {
      setRows(await invoke<MemoryEntry[]>('memory_list'));
      setError('');
    } catch (e) {
      setError(String(e));
    }
  }, []);
  useEffect(() => {
    void reload();
    if (!('__TAURI_INTERNALS__' in window)) return;
    const sub = listen('history-invalidated', () => {
      setRows([]);
      void reload();
    });
    return () => {
      void sub.then((dispose) => dispose());
    };
  }, [reload]);
  function remove(id?: string) {
    if (!window.confirm(id ? '删除这条记忆？' : '清空全部长期记忆？此操作不可撤销。')) return;
    void invoke(id ? 'memory_delete' : 'memory_clear', { id })
      .then(reload)
      .catch((e) => setError(String(e)));
  }
  return (
    <div className="text-sm">
      <input
        className="cute-input"
        placeholder="搜索已保存的记忆"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <button className="cute-btn" type="button" onClick={() => void reload()}>
        刷新
      </button>
      <button className="cute-btn" type="button" onClick={() => remove()}>
        清空 {rows.length} 条
      </button>
      <div className="max-h-48 overflow-y-auto">
        {rows
          .filter((m) => m.text.toLowerCase().includes(query.trim().toLowerCase()))
          .map((m) => (
            <div key={m.id} className="flex items-center gap-2 border-b py-2">
              <span className="flex-1">{m.text}</span>
              <time>{new Date(m.createdAt).toLocaleDateString()}</time>
              <button type="button" onClick={() => remove(m.id)}>
                删除
              </button>
            </div>
          ))}
      </div>
      <p role="alert">{error}</p>
    </div>
  );
}
