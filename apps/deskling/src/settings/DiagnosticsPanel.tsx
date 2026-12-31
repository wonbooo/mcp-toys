import { invoke } from '@tauri-apps/api/core';
import { useState } from 'react';
import { sampleViews } from '../diagnostics';

type NativeSample = { cpu: number; memory: number; processCount: number; visible: number };
type Row = NativeSample & { at: number; requests: number; bootMs: number; views: number };
export function DiagnosticsPanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function sample() {
    setBusy(true);
    setError('');
    try {
      const [native, samples] = await Promise.all([
        invoke<NativeSample>('desktop_diagnostics'),
        sampleViews(),
      ]);
      const row = {
        ...native,
        at: Date.now(),
        requests: samples.reduce((n, s) => n + s.requests, 0),
        bootMs: samples.find((s) => s.view === 'pet')?.bootMs ?? 0,
        views: samples.length,
      };
      setRows((prev) => [row, ...prev.slice(0, 5)]);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-xs">
      <p>
        可分别在单宠物、多宠物、全部隐藏时采样。统计本应用进程树约 1 秒的 CPU（单核为
        100%）与内存总和。请求数为响应窗口自加载以来的 fetch / XHR
        次数，包含本地请求。首屏取主窗口导航至首次内容绘制的时间。
      </p>
      <button type="button" className="cute-btn" disabled={busy} onClick={() => void sample()}>
        {busy ? '采样中…' : '采集运行数据'}
      </button>
      {error && <div role="alert">{error}</div>}
      {!!rows.length && (
        <table className="w-full text-left text-xs">
          <thead>
            <tr>
              {['时间', '可见宠物', '进程', 'CPU', '内存', '首屏', '请求', '窗口'].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.at}>
                <td>{new Date(r.at).toLocaleTimeString()}</td>
                <td>{r.visible}</td>
                <td>{r.processCount}</td>
                <td>{r.cpu.toFixed(1)}%</td>
                <td>{(r.memory / 1048576).toFixed(1)} MiB</td>
                <td>{r.bootMs ? `${r.bootMs} ms` : '—'}</td>
                <td>{r.views ? r.requests : '—'}</td>
                <td>{r.views}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        只保留本页最近六次样本。不会记录窗口内容、请求地址和凭据。切换窗口数量后，请以相同时间间隔的两次采样差值比较请求量。
      </p>
    </div>
  );
}
