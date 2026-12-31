import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import type { Schedule, Todo, TodoMeta, TodoStore } from '../../types';
import { DuePicker } from './DuePicker';
import { Calendar, filterTodos, TaskDetail, TaskFields } from './TaskFields';
import { dueLabel, metaLabel, type TodoUrgency, todoUrgency } from './todo-format';
import { nextReminderAt, parseDue } from './todo-policy';

const URGENCY_CLASS: Record<TodoUrgency, string> = {
  overdue: 'text-[#d94f3d]',
  soon: 'text-[#d9822b]',
  today: 'text-[#b8860b]',
  later: 'text-[rgba(43,43,43,0.5)]',
  undated: 'text-[rgba(43,43,43,0.35)]',
};

const ARM_DELETE_MS = 2500;

/** 待办面板：正文 + 到期；未完成在前；支持编辑、拖动手动排序、两段删除。 */
export function TodoView({ store, active }: { store: TodoStore; active: boolean }) {
  const [mode, filter] = useState('open');
  const [query, search] = useState('');
  const [day, setDay] = useState('');
  const [limit, more] = useState(60);
  const [editMeta, change] = useState<TodoMeta>();
  const [schedule, setSchedule] = useState<Schedule>({});
  const [text, setText] = useState('');
  const [dueAt, setDueAt] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState('');
  const [armedId, setArmedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editDue, setEditDue] = useState<number | null>(null);
  const [editPicker, setEditPicker] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<{ id: string; after: boolean } | null>(null);

  const rows = filterTodos(store.items, query, mode, day, now);
  const bulk = (action: 'remove' | 'finish' | 'reopen') => {
    if (
      window.confirm(
        '确认' +
          { remove: '永久删除', finish: '完成', reopen: '恢复' }[action] +
          '筛选结果中的 ' +
          rows.length +
          ' 项？',
      )
    )
      store.bulk(
        rows.map((t) => t.id),
        action,
      );
  };
  const inputRef = useRef<HTMLInputElement>(null);
  const dueBtnRef = useRef<HTMLButtonElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const editDueRef = useRef<HTMLButtonElement>(null);
  const armTimer = useRef<number | null>(null);

  useEffect(() => {
    if (active) requestAnimationFrame(() => inputRef.current?.focus());
  }, [active]);

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (active) return;
    setPickerOpen(false);
    setEditPicker(false);
    setError('');
    setArmedId(null);
    setEditingId(null);
    setDraggingId(null);
    setDragOver(null);
    if (armTimer.current !== null) {
      window.clearTimeout(armTimer.current);
      armTimer.current = null;
    }
  }, [active]);

  useEffect(() => {
    if (editingId && !store.items.some((todo) => todo.id === editingId)) {
      setEditingId(null);
      setEditPicker(false);
    }
  }, [store.items, editingId]);

  useEffect(
    () => () => {
      if (armTimer.current !== null) window.clearTimeout(armTimer.current);
    },
    [],
  );

  const submit = (): void => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('先写一件要做的事');
      inputRef.current?.focus();
      return;
    }
    if (dueAt !== null && dueAt < Date.now()) {
      setError('这个时间已经过去了，换一个吧');
      return;
    }
    const parsed = dueAt === null ? parseDue(trimmed) : null;
    if (parsed && parsed.dueAt <= Date.now()) {
      setError('识别的时间已过，请重新选择');
      return;
    }
    if (schedule.meta?.source && !schedule.meta.source.id.trim()) {
      setError('请填写来源编号');
      return;
    }
    if (!store.add(parsed?.text ?? trimmed, parsed?.dueAt ?? dueAt, schedule)) return;
    setSchedule({});
    setText('');
    setDueAt(null);
    setPickerOpen(false);
    setError('');
    inputRef.current?.focus();
  };

  const armDelete = (id: string): void => {
    if (armTimer.current !== null) window.clearTimeout(armTimer.current);
    if (armedId === id) {
      store.remove(id);
      setArmedId(null);
      return;
    }
    setArmedId(id);
    armTimer.current = window.setTimeout(() => {
      armTimer.current = null;
      setArmedId(null);
    }, ARM_DELETE_MS);
  };

  const startEdit = (todo: Todo): void => {
    setEditingId(todo.id);
    setEditText(todo.text);
    change(todo.meta);
    setEditDue(todo.dueAt);
    setEditPicker(false);
    setError('');
    requestAnimationFrame(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    });
  };

  const saveEdit = (): void => {
    if (!editingId) return;
    const trimmed = editText.trim();
    if (!trimmed) {
      setError('待办正文不能为空');
      editInputRef.current?.focus();
      return;
    }
    if (editMeta?.source && !editMeta.source.id.trim()) {
      setError('请填写来源编号');
      return;
    }
    if (
      editDue !== null &&
      editDue < Date.now() &&
      store.items.find((t) => t.id === editingId)?.dueAt !== editDue
    ) {
      setError('这个时间已经过去了，换一个吧');
      return;
    }
    store.update(editingId, { meta: editMeta, text: trimmed, dueAt: editDue });
    setEditingId(null);
    setEditPicker(false);
    setError('');
  };

  const pendingIds = store.items.filter((todo) => !todo.done).map((todo) => todo.id);
  const manual = store.items.some(
    (todo) => !todo.done && todo.order !== null && todo.order !== undefined,
  );

  const moveTo = (sourceId: string, targetId: string, placeAfter: boolean): void => {
    if (sourceId === targetId) return;
    const from = pendingIds.indexOf(sourceId);
    const to = pendingIds.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const next = [...pendingIds];
    next.splice(from, 1);
    const insertAt = placeAfter ? (from < to ? to - 1 : to) + 1 : from < to ? to - 1 : to;
    next.splice(Math.max(0, Math.min(next.length, insertAt)), 0, sourceId);
    store.reorder(next);
  };

  // 透明窗里 HTML5 拖放经常不派发 drop，所以用手势拖动。
  const startDrag = (id: string, event: ReactPointerEvent<HTMLElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const origin = event.clientY;
    setDraggingId(id);
    setDragOver(null);
    const move = (pointer: PointerEvent): void => {
      const rows = [...document.querySelectorAll<HTMLElement>('#todo-list [data-todo-id]')];
      const hit = rows.find((row) => {
        const rect = row.getBoundingClientRect();
        return pointer.clientY >= rect.top && pointer.clientY <= rect.bottom;
      });
      if (!hit || hit.dataset.todoId === id) {
        setDragOver(null);
        return;
      }
      const rect = hit.getBoundingClientRect();
      setDragOver({
        id: hit.dataset.todoId ?? '',
        after: pointer.clientY > rect.top + rect.height / 2,
      });
    };
    const end = (pointer: PointerEvent): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      const rows = [...document.querySelectorAll<HTMLElement>('#todo-list [data-todo-id]')];
      const hit = rows.find((row) => {
        const rect = row.getBoundingClientRect();
        return pointer.clientY >= rect.top && pointer.clientY <= rect.bottom;
      });
      const moved = Math.abs(pointer.clientY - origin) > 6;
      if (moved && hit?.dataset.todoId && hit.dataset.todoId !== id) {
        const rect = hit.getBoundingClientRect();
        moveTo(id, hit.dataset.todoId, pointer.clientY > rect.top + rect.height / 2);
      }
      setDraggingId(null);
      setDragOver(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2 px-4 pb-2.5 pt-2.5">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input
          id="todo-input"
          ref={inputRef}
          className="cute-input"
          placeholder="记一件要做的事…"
          maxLength={200}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (error === '先写一件要做的事') setError('');
          }}
        />
        <button
          id="todo-due"
          ref={dueBtnRef}
          type="button"
          className={`cute-btn max-w-[130px] truncate ${
            dueAt !== null ? 'text-[#2b2b2b]' : 'text-[rgba(43,43,43,0.5)]'
          }`}
          title={dueAt !== null ? dueLabel(dueAt, now) : '设置到期时间'}
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((open) => !open)}
        >
          {dueAt !== null ? dueLabel(dueAt, now) : '无期限'}
        </button>
        <button id="todo-add" type="submit" className="cute-btn-primary">
          添加
        </button>
      </form>
      <details className="text-xs mb-1">
        <summary className="cursor-pointer">
          {dueAt
            ? new Date(dueAt).toLocaleString()
            : parseDue(text)
              ? `已识别 ${new Date(parseDue(text)?.dueAt ?? 0).toLocaleString()}`
              : '分类、子任务与提醒设置'}
        </summary>
        <TaskFields value={schedule.meta} change={(meta) => setSchedule({ ...schedule, meta })} />
        <div className="flex flex-wrap items-center gap-2 py-1">
          <button type="button" onClick={() => setDueAt(Date.now() + 600000)}>
            10 分钟后
          </button>
          <button type="button" onClick={() => setDueAt(new Date().setHours(18, 0, 0, 0))}>
            今天 18 点
          </button>
          <button type="button" onClick={() => setDueAt(new Date().setHours(33, 0, 0, 0))}>
            明早 9 点
          </button>
          <select
            aria-label="提前提醒"
            value={schedule.aheadMinutes ?? 0}
            onChange={(e) => setSchedule({ ...schedule, aheadMinutes: Number(e.target.value) })}
          >
            <option value="0">准时</option>
            <option value="5">提前 5 分钟及准时</option>
            <option value="30">提前半小时及准时</option>
          </select>
          <select
            aria-label="逾期提醒"
            value={schedule.repeatMinutes ?? -1}
            onChange={(e) =>
              setSchedule({
                ...schedule,
                repeatMinutes: Number(e.target.value) < 0 ? null : Number(e.target.value),
              })
            }
          >
            <option value="-1">逾期逐渐减少</option>
            <option value="0">逾期不重复</option>
            <option value="60">每小时提醒</option>
          </select>
          <select
            aria-label="重复任务"
            value={schedule.recurrence ?? ''}
            onChange={(e) =>
              setSchedule({
                ...schedule,
                recurrence: (e.target.value || null) as Schedule['recurrence'],
              })
            }
          >
            <option value="">仅一次</option>
            <option value="daily">每天</option>
            <option value="weekly">每周</option>
            <option value="monthly">每月</option>
          </select>
        </div>
      </details>

      {pickerOpen && (
        <DuePicker
          initial={dueAt}
          triggerRef={dueBtnRef}
          onConfirm={(at) => {
            setDueAt(at);
            setPickerOpen(false);
            setError('');
          }}
          onClear={() => {
            setDueAt(null);
            setPickerOpen(false);
            setError('');
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {editPicker && editingId && (
        <DuePicker
          initial={editDue}
          triggerRef={editDueRef}
          onConfirm={(at) => {
            setEditDue(at);
            setEditPicker(false);
          }}
          onClear={() => {
            setEditDue(null);
            setEditPicker(false);
          }}
          onClose={() => setEditPicker(false)}
        />
      )}

      <div className="flex gap-1 text-xs">
        <input
          className="cute-input min-w-0 flex-1"
          placeholder="搜索待办、分类、来源"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="待办视图"
          value={mode}
          onChange={(e) => {
            filter(e.target.value);
            more(60);
          }}
        >
          <option value="open">进行中 {store.pending}</option>
          <option value="high">高优先</option>
          <option value="priority">按优先级</option>
          <option value="overdue">已逾期</option>
          <option value="archive">归档 {store.items.length - store.pending}</option>
        </select>
        <button
          type="button"
          disabled={!rows.length}
          onClick={() => bulk(mode === 'archive' ? 'reopen' : 'finish')}
        >
          {mode === 'archive' ? '恢复' : '完成'} {rows.length} 项
        </button>
      </div>
      <Calendar rows={filterTodos(store.items, query, mode, '', now)} day={day} set={setDay} />
      {(error || store.error) && (
        <div
          id="todo-error"
          className="truncate text-[12px] text-[#d94f3d]"
          title={error || store.error}
        >
          {error || store.error}
        </div>
      )}

      <div
        id="todo-list"
        className="cute-scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto"
      >
        {rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-black/10 px-4 py-3 text-[14px] text-[rgba(43,43,43,0.4)]">
            当前视图没有匹配的待办。
          </div>
        ) : (
          rows.slice(0, limit).map((todo) => {
            const urgency = todoUrgency(todo.dueAt, now);
            const armed = armedId === todo.id;
            const editing = editingId === todo.id;
            const marker = dragOver?.id === todo.id;
            return (
              <div
                key={todo.id}
                data-todo-id={todo.id}
                className={`relative flex items-start gap-2 rounded-xl px-2 py-1.5 ${
                  draggingId === todo.id
                    ? 'bg-[rgba(74,125,255,0.08)] opacity-60'
                    : 'hover:bg-black/[0.04]'
                }`}
              >
                {marker && (
                  <span
                    className={`pointer-events-none absolute inset-x-2 h-0.5 rounded bg-[#4a7dff] ${
                      dragOver.after ? 'bottom-0' : 'top-0'
                    }`}
                  />
                )}
                <span
                  title={todo.done ? undefined : '拖动排序'}
                  className={`mt-0.5 w-3 shrink-0 select-none text-center text-[13px] leading-none ${
                    todo.done || editing
                      ? 'cursor-default text-transparent'
                      : 'cursor-grab touch-none text-[rgba(43,43,43,0.22)] hover:text-[rgba(43,43,43,0.5)] active:cursor-grabbing'
                  }`}
                  onPointerDown={(event) => {
                    if (todo.done || editing) return;
                    startDrag(todo.id, event);
                  }}
                >
                  ⋮⋮
                </span>
                <button
                  type="button"
                  aria-label={(todo.done ? '标记未完成：' : '标记完成：') + todo.text}
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[12px] leading-none ${
                    todo.done
                      ? 'border-[#4a7dff] bg-[#4a7dff] text-white'
                      : 'border-black/25 text-transparent hover:border-[#4a7dff]'
                  }`}
                  onClick={() => store.toggle(todo.id)}
                >
                  ✓
                </button>

                {editing ? (
                  <div className="min-w-0 flex-1">
                    <div className="flex gap-1.5">
                      <input
                        ref={editInputRef}
                        className="cute-input min-w-0 flex-1 !py-1 text-[14px]"
                        maxLength={200}
                        value={editText}
                        onChange={(event) => setEditText(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
                            return;
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            saveEdit();
                          } else if (event.key === 'Escape') {
                            event.stopPropagation();
                            setEditingId(null);
                            setEditPicker(false);
                          }
                        }}
                      />
                      <button
                        ref={editDueRef}
                        type="button"
                        className="cute-btn max-w-[110px] truncate !px-2 !py-1 text-[11px]"
                        aria-expanded={editPicker}
                        onClick={() => setEditPicker((open) => !open)}
                      >
                        {editDue !== null ? dueLabel(editDue, now) : '无期限'}
                      </button>
                    </div>
                    <TaskFields value={editMeta} change={change} />
                    <div className="mt-1 flex gap-1.5">
                      <button
                        type="button"
                        className="cute-btn-primary !px-2 !py-0.5 text-[11px]"
                        onClick={saveEdit}
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        className="cute-btn !px-2 !py-0.5 text-[11px]"
                        onClick={() => {
                          setEditingId(null);
                          setEditPicker(false);
                          setError('');
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-[15px] ${
                        todo.done ? 'text-[rgba(46,158,79,0.65)] line-through' : 'text-[#2b2b2b]'
                      }`}
                      title={todo.text}
                      onDoubleClick={() => {
                        if (!todo.done) startEdit(todo);
                      }}
                    >
                      {todo.text}
                    </div>
                    <div
                      className={`truncate text-[12px] ${
                        todo.done ? 'text-[rgba(46,158,79,0.5)]' : URGENCY_CLASS[urgency]
                      }`}
                    >
                      {metaLabel(todo, now)}
                      {todo.reminders?.length ? (
                        <span
                          title={todo.reminders
                            .map(
                              (r) =>
                                `${{ ahead: '提前', deadline: '到期', snooze: '稍后', overdue: '逾期' }[r.kind]} · ${new Date(r.deliveredAt).toLocaleString()}`,
                            )
                            .join('\n')}
                        >
                          {' '}
                          · 已提醒 {todo.reminders.length} 次
                        </span>
                      ) : null}
                      {nextReminderAt(todo, now)
                        ? ` · 提醒 ${new Date(nextReminderAt(todo, now) ?? 0).toLocaleString()}`
                        : null}
                    </div>
                    <TaskDetail todo={todo} change={(meta) => store.update(todo.id, { meta })} />
                    {!todo.done && todo.dueAt !== null && todo.dueAt <= now && (
                      <div className="flex gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            store.update(todo.id, { snoozeUntil: Date.now() + 600000 })
                          }
                        >
                          稍后 10 分钟
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            store.update(todo.id, { snoozeUntil: new Date().setHours(24, 0, 0, 0) })
                          }
                        >
                          今天不再提醒
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!editing && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    {!todo.done && (
                      <button
                        type="button"
                        aria-label={`编辑：${todo.text}`}
                        title="编辑"
                        className="rounded-md px-1 py-0.5 text-[12px] leading-none text-[rgba(43,43,43,0.28)] hover:bg-black/[0.05] hover:text-[#4a7dff]"
                        onClick={() => startEdit(todo)}
                      >
                        ✎
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`删除：${todo.text}`}
                      className={`rounded-md px-1.5 py-0.5 text-[12px] leading-none ${
                        armed
                          ? 'bg-[rgba(217,79,61,0.12)] text-[#d94f3d]'
                          : 'text-[rgba(43,43,43,0.28)] hover:text-[#d94f3d]'
                      }`}
                      onClick={() => armDelete(todo.id)}
                    >
                      {armed ? '确认' : '×'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 text-[12px]">
        {rows.length > limit && (
          <button type="button" onClick={() => more((v) => v + 60)}>
            显示更多
          </button>
        )}
        {manual ? (
          <button
            type="button"
            className="rounded px-2 py-0.5 text-[rgba(43,43,43,0.45)] hover:bg-black/[0.05] hover:text-[#2b2b2b]"
            title="清掉手动顺序，恢复按到期时间"
            onClick={store.clearManualOrder}
          >
            按到期排序
          </button>
        ) : (
          <span className="text-[rgba(43,43,43,0.35)]">拖动 ⋮⋮ 可手动排序</span>
        )}
        <span className="flex-1" />
        <button
          id="todo-clear-done"
          type="button"
          className="rounded px-2 py-0.5 text-[rgba(43,43,43,0.45)] hover:bg-black/[0.05] hover:text-[#2b2b2b]"
          disabled={!rows.length}
          onClick={() => bulk('remove')}
        >
          删除筛选项
        </button>
      </div>
    </div>
  );
}
