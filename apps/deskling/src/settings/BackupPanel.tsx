import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';

const labels = {
  settings: '偏好',
  todos: '待办',
  memory: '长期记忆',
  chat: '聊天记录',
  images: '聊天图片',
};
type Part = keyof typeof labels;
type Archive = { version: number; files: Record<string, string> };
type Plan = {
  revision: string;
  counts: Partial<Record<Part, number>>;
  overwritten: number;
  files: number;
};
export function BackupPanel() {
  const [parts, setParts] = useState<Part[]>(['settings', 'todos']);
  const [preview, setPreview] = useState<{ archive: Archive; plan: Plan } | null>(null);
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    const sub = listen('privacy-cleared', () => {
      setPreview(null);
      setStatus('清理后请重新核对导入范围');
    });
    return () => {
      void sub.then((dispose) => dispose());
    };
  }, []);
  async function perform(fn: () => Promise<string>) {
    setBusy(true);
    setStatus('处理中…');
    try {
      setStatus(await fn());
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function inspect(archive: Archive) {
    setPreview(null);
    const plan = await invoke<Plan>('backup_restore', { archive, parts, expected: null });
    setPreview({ plan, archive });
    return '请核对覆盖范围';
  }
  return (
    <fieldset className="flex flex-col gap-2 text-sm" disabled={busy}>
      <p>
        分项导出与替换。排除模型密钥和登录信息，聊天、图片及记忆默认不导出。文件为明文，请妥善保管。行情请在行情页单独备份。
      </p>
      <div className="flex flex-wrap gap-3">
        {(Object.keys(labels) as Part[]).map((p) => (
          <label key={p}>
            <input
              type="checkbox"
              checked={parts.includes(p)}
              disabled={p === 'images' && !parts.includes('chat')}
              onChange={(e) => {
                setParts(
                  e.target.checked
                    ? [...parts, p]
                    : parts.filter((k) => k !== p && (p !== 'chat' || k !== 'images')),
                );
                setPreview(null);
              }}
            />{' '}
            {labels[p]}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="cute-btn"
          onClick={() =>
            void perform(async () => {
              const archive = await invoke<Archive>('backup_export', { parts });
              const link = document.createElement('a');
              const url = URL.createObjectURL(
                new Blob([JSON.stringify(archive)], { type: 'application/json' }),
              );
              link.href = url;
              link.download = `deskling-${Date.now()}.json`;
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 30000);
              return '已请求浏览器导出备份';
            })
          }
        >
          导出所选
        </button>
        <label className="cute-btn">
          选择备份预览
          <input
            type="file"
            className="sr-only"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file)
                void perform(async () => {
                  if (file.size > 80 * 1024 * 1024) throw new Error('文件过大');
                  return inspect(JSON.parse(await file.text()));
                });
            }}
          />
        </label>
        <button
          type="button"
          className="cute-btn"
          onClick={() =>
            void perform(async () => inspect(await invoke<Archive>('backup_previous')))
          }
        >
          预览上次覆盖前的记录
        </button>
      </div>
      {preview && (
        <div className="rounded-lg bg-amber-50 p-3">
          <p>
            {Object.entries(preview.plan.counts)
              .map(([k, v]) => `${labels[k as Part]} ${v}`)
              .join(' · ')}
          </p>
          <p>
            将写入 {preview.plan.files} 个文件，包括替换 {preview.plan.overwritten}{' '}
            个已有文件。所选会话按宠物覆盖。取消图片项会移除导入记录中的图片引用。
          </p>
          <button
            type="button"
            className="cute-btn-primary"
            onClick={() =>
              void perform(async () => {
                await invoke('backup_restore', {
                  archive: preview.archive,
                  parts,
                  expected: preview.plan.revision,
                });
                setPreview(null);
                return '导入成功。重新打开对话查看历史。';
              })
            }
          >
            确认替换
          </button>
          <button
            type="button"
            className="cute-btn"
            onClick={() => {
              setPreview(null);
              setStatus('');
            }}
          >
            取消
          </button>
        </div>
      )}
      <p role="status">{status}</p>
    </fieldset>
  );
}
