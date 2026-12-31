import { useState } from 'react';
import type { Todo, TodoMeta } from '../../types';

const origins = { manual: '手动', feishu: '飞书', zentao: '禅道', mail: '邮件' };
export function TaskFields({
  value = {},
  change,
}: {
  value?: TodoMeta;
  change: (m: TodoMeta) => void;
}) {
  const [text, set] = useState('');
  const tasks = value.subtasks ?? [];
  return (
    <div className="my-1 flex flex-wrap gap-1 text-xs">
      <input
        className="cute-input w-24"
        aria-label="分类"
        placeholder="分类"
        maxLength={32}
        value={value.category ?? ''}
        onChange={(e) => change({ ...value, category: e.target.value })}
      />
      <select
        aria-label="优先级"
        value={value.priority ?? 0}
        onChange={(e) => change({ ...value, priority: Number(e.target.value) })}
      >
        {['普通', '低', '中', '高'].map((v, i) => (
          <option key={v} value={i}>
            {v}
          </option>
        ))}
      </select>
      <select
        aria-label="来源"
        value={value.source?.kind ?? 'manual'}
        onChange={(e) =>
          change({
            ...value,
            source:
              e.target.value === 'manual'
                ? null
                : { kind: e.target.value as keyof typeof origins, id: '' },
          })
        }
      >
        {Object.entries(origins).map(([k, v]) => (
          <option value={k} key={k}>
            {v}
          </option>
        ))}
      </select>
      {value.source && (
        <input
          aria-label="来源编号"
          className="cute-input min-w-0 flex-1"
          placeholder="来源编号"
          maxLength={256}
          value={value.source.id}
          onChange={(e) =>
            value.source &&
            change({ ...value, source: { kind: value.source.kind, id: e.target.value } })
          }
        />
      )}
      <div className="flex w-full gap-1">
        <input
          className="cute-input min-w-0 flex-1"
          aria-label="新子任务"
          maxLength={200}
          placeholder="子任务"
          value={text}
          onChange={(e) => set(e.target.value)}
        />
        <button
          disabled={!text.trim() || tasks.length >= 32}
          type="button"
          onClick={() => {
            change({ ...value, subtasks: [...tasks, { text: text.trim(), done: false }] });
            set('');
          }}
        >
          ＋ 加入
        </button>
      </div>
      {tasks.map((v, i) => (
        <button
          className="truncate"
          type="button"
          key={i}
          onClick={() => change({ ...value, subtasks: tasks.filter((_, k) => i !== k) })}
        >
          {v.text} ×
        </button>
      ))}
    </div>
  );
}
export function TaskDetail({ todo, change }: { todo: Todo; change: (v: TodoMeta) => void }) {
  const m = todo.meta,
    source = m?.source,
    parts = m?.subtasks ?? [];
  return (
    <div className="break-all text-xs text-slate-600">
      {!!m?.priority && <b>{['', '低', '中', '高'][m.priority]}优先 · </b>}
      {m?.category}
      {source && (
        <span>
          {' '}
          · {origins[source.kind]} #{source.id} {source.status}
        </span>
      )}
      {todo.failedReminderAt && !todo.done && (
        <div className="text-orange-700">
          提醒未送达 · {new Date(todo.failedReminderAt).toLocaleString()} · 等待重试
        </div>
      )}
      {!!parts.length && (
        <details>
          <summary>
            子任务 {parts.filter((v) => v.done).length}/{parts.length}
          </summary>
          {parts.map((s, i) => (
            <label className="block" key={i}>
              <input
                type="checkbox"
                checked={s.done}
                disabled={todo.done}
                onChange={() =>
                  change({
                    ...m,
                    subtasks: parts.map((v, k) => (k === i ? { ...v, done: !v.done } : v)),
                  })
                }
              />{' '}
              {s.text}
            </label>
          ))}
        </details>
      )}
    </div>
  );
}
export function dayOf(ms: number) {
  const d = new Date(ms);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
export function filterTodos(items: Todo[], query: string, mode: string, day: string, now: number) {
  const list = items.filter((t) => {
    if (
      (mode === 'archive') !== t.done ||
      (mode === 'overdue' && (!t.dueAt || t.dueAt >= now)) ||
      (mode === 'high' && t.meta?.priority !== 3)
    )
      return false;
    if (day && (!t.dueAt || dayOf(t.dueAt) !== day)) return false;
    return [
      t.text,
      t.meta?.category,
      t.meta?.source?.id,
      t.meta?.source?.kind,
      t.meta?.source && origins[t.meta.source.kind],
      ...(t.meta?.subtasks?.map((v) => v.text) ?? []),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  });
  return mode === 'priority'
    ? list.sort((a, b) => (b.meta?.priority ?? 0) - (a.meta?.priority ?? 0))
    : list;
}
export function Calendar({
  rows,
  day,
  set,
}: {
  rows: Todo[];
  day: string;
  set: (value: string) => void;
}) {
  const [month, select] = useState(dayOf(Date.now()).slice(0, 7));
  const start = new Date(`${month}-01T12:00:00`);
  const n = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.dueAt) {
      const d = dayOf(row.dueAt);
      counts.set(d, 1 + (counts.get(d) ?? 0));
    }
  }
  return (
    <details className="shrink-0 text-xs">
      <summary>日历 · {day || '全部日期'}</summary>
      <input
        type="month"
        value={month}
        onChange={(e) => {
          if (e.target.value) select(e.target.value);
        }}
      />
      <button type="button" onClick={() => set('')}>
        全部日期
      </button>
      <div className="grid grid-cols-7 text-center">
        {Array.from('日一二三四五六').map((v) => (
          <b key={v}>{v}</b>
        ))}
        {Array.from({ length: start.getDay() + n }, (_, i) => {
          const date = i + 1 - start.getDay();
          const key = `${month}-${String(date).padStart(2, '0')}`;
          return date <= 0 ? (
            <span key={i} />
          ) : (
            <button
              key={key}
              className={day === key ? 'bg-blue-200' : counts.has(key) ? 'bg-amber-100' : ''}
              type="button"
              onClick={() => set(day === key ? '' : key)}
            >
              {date}
              {counts.has(key) && <sup> {counts.get(key)}</sup>}
            </button>
          );
        })}
      </div>
    </details>
  );
}
