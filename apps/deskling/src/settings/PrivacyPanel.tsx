import { invoke } from '@tauri-apps/api/core';
import { useState } from 'react';

const labels: Record<string, string> = {
  chat: '本机所有宠物的聊天',
  images: '本机聊天图片',
  snapshotChat: '上次恢复快照中的聊天',
  snapshotImages: '快照图片',
  memory: '长期记忆',
  snapshotMemory: '快照中的记忆',
};
export function PrivacyPanel() {
  const [parts, set] = useState(['chat', 'images', 'snapshotChat', 'snapshotImages']);
  const [status, report] = useState('');
  const [busy, setBusy] = useState(false);
  async function clear() {
    if (!window.confirm(`永久清除以下内容？\n${parts.map((k) => labels[k]).join('\n')}`)) return;
    setBusy(true);
    try {
      await invoke('privacy_clear', { parts });
      report(`已清除${parts.map((k) => labels[k]).join('、')}`);
    } catch (e) {
      report(`部分内容可能已清除，请核对。${String(e)}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} className="mt-3 grid grid-cols-2 gap-2 text-xs">
      <legend className="pb-2 font-semibold">按范围清理</legend>
      {Object.entries(labels).map(([key, label]) => (
        <label key={key}>
          <input
            type="checkbox"
            checked={parts.includes(key)}
            onChange={(e) =>
              set(e.target.checked ? [...parts, key] : parts.filter((k) => k !== key))
            }
          />{' '}
          {label}
        </label>
      ))}
      <p className="col-span-2">
        清理本机数据将终止在途回复。手动导出的副本请自行保管。清理图片会同时移除聊天中的图片引用。
      </p>
      <button
        className="cute-btn text-red-700"
        type="button"
        disabled={!parts.length}
        onClick={() => void clear()}
      >
        清除所选 {parts.length} 项
      </button>
      <span role="status">{status}</span>
    </fieldset>
  );
}
