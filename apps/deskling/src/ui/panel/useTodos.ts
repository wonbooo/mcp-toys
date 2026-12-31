import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Schedule, Todo, TodoStore } from '../../types';
import { recordDelivery, sortTodos } from './todo-policy';

let idSeq = 0;

function newTodoId(): string {
  idSeq += 1;
  return `todo-${Date.now().toString(36)}-${idSeq.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/** 待办：前端持有列表，变更后整份交给 Rust 校验/排序/落盘。 */
export function useTodos(isDesktop: boolean): TodoStore {
  const [items, setItems] = useState<Todo[]>([]);
  const [error, setError] = useState('');
  const current = useRef(items);
  const pendingWrites = useRef(0);

  /** 保存串行队列：连续修改按顺序落盘，最后一份快照为准。 */
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** 本地修改序号：旧保存的返回值不能覆盖新状态。 */
  const revision = useRef(0);

  useEffect(() => {
    if (!isDesktop) return;
    let alive = true;
    void (async () => {
      try {
        const list = await invoke<Todo[]>('todos_get');
        if (!alive || revision.current > 0) return;
        current.current = list;
        setItems(list);
      } catch (reason) {
        if (alive) setError(String(reason));
      }
    })();
    return () => {
      alive = false;
    };
  }, [isDesktop]);

  // 多宠物/设置窗口共享一份待办：别的窗口保存后刷新本窗口。
  useEffect(() => {
    if (!isDesktop) return;
    let unlisten: UnlistenFn | undefined;
    let alive = true;
    void listen<Todo[]>('todos-changed', (event) => {
      if (!alive || pendingWrites.current) return;
      revision.current += 1;
      const list = Array.isArray(event.payload) ? event.payload : [];
      current.current = list;
      setItems(list);
      setError('');
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [isDesktop]);

  const enqueueSave = useCallback(
    (next: Todo[], expected: Todo[]) => {
      if (!isDesktop) return;
      pendingWrites.current++;
      const mine = revision.current;
      queue.current = queue.current.then(async () => {
        try {
          const saved = await invoke<Todo[]>('todos_save', { todos: next, expected });
          if (mine === revision.current) {
            current.current = saved;
            setItems(saved);
          }
          setError('');
        } catch (reason) {
          setError(String(reason));
          if (mine === revision.current) {
            const saved = await invoke<Todo[]>('todos_get').catch(() => expected);
            current.current = saved;
            setItems(saved);
          }
        } finally {
          pendingWrites.current--;
        }
      });
    },
    [isDesktop],
  );

  const commit = useCallback(
    (next: Todo[]) => {
      const sorted = sortTodos(next);
      revision.current += 1;
      const expected = current.current;
      current.current = sorted;
      setItems(sorted);
      enqueueSave(sorted, expected);
    },
    [enqueueSave],
  );

  const refresh = useCallback(async () => {
    if (!isDesktop) return;
    const v = revision.current;
    await queue.current;
    try {
      const list = await invoke<Todo[]>('todos_get');
      if (revision.current !== v) return;
      revision.current += 1;
      current.current = list;
      setItems(list);
      setError('');
    } catch (reason) {
      setError(String(reason));
    }
  }, [isDesktop]);

  const add = useCallback(
    (text: string, dueAt: number | null, schedule: Schedule = {}) => {
      const trimmed = text.trim().slice(0, 200);
      if (!trimmed) return false;
      if (current.current.filter((t) => !t.done).length >= 200) {
        setError('最多 200 条进行中待办，请先完成部分任务');
        return false;
      }
      const now = Date.now();
      const manual = current.current.some(
        (todo) => todo.order !== null && todo.order !== undefined,
      );
      const maxOrder = current.current.reduce((max, todo) => Math.max(max, todo.order ?? -1), -1);
      commit([
        ...current.current,
        {
          ...schedule,
          id: newTodoId(),
          text: trimmed,
          dueAt,
          done: false,
          createdAt: now,
          updatedAt: now,
          completedAt: null,
          lastRemindedAt: null,
          order: manual ? maxOrder + 1 : null,
        },
      ]);
      return true;
    },
    [commit],
  );

  const update = useCallback(
    (id: string, patch: Schedule & { text?: string; dueAt?: number | null }) => {
      const now = Date.now();
      commit(
        current.current.map((todo) => {
          if (todo.id !== id) return todo;
          const text = patch.text === undefined ? todo.text : patch.text.trim().slice(0, 200);
          if (!text) return todo;
          const dueAt = patch.dueAt === undefined ? todo.dueAt : patch.dueAt;
          const changed =
            dueAt !== todo.dueAt ||
            (patch.aheadMinutes !== undefined && patch.aheadMinutes !== todo.aheadMinutes) ||
            (patch.repeatMinutes !== undefined && patch.repeatMinutes !== todo.repeatMinutes) ||
            (patch.snoozeUntil !== undefined && patch.snoozeUntil !== todo.snoozeUntil);
          return {
            ...todo,
            ...patch,
            scheduleVersion: (todo.scheduleVersion ?? 0) + (changed ? 1 : 0),
            snoozeUntil: dueAt !== todo.dueAt ? null : (patch.snoozeUntil ?? todo.snoozeUntil),
            text,
            dueAt,
            updatedAt: now,
            failedReminderAt: changed ? null : todo.failedReminderAt,
            lastRemindedAt: dueAt !== todo.dueAt ? null : todo.lastRemindedAt,
          };
        }),
      );
    },
    [commit],
  );

  /** 拖动排序：传入当前展示顺序；只给未完成项写 order，已完成保持完成时间排序。 */
  const reorder = useCallback(
    (ids: string[]) => {
      const positions = new Map(ids.map((id, index) => [id, index]));
      const now = Date.now();
      commit(
        current.current.map((todo) =>
          todo.done
            ? todo
            : {
                ...todo,
                order: positions.get(todo.id) ?? ids.length + 1000,
                updatedAt: now,
              },
        ),
      );
    },
    [commit],
  );

  const clearManualOrder = useCallback(() => {
    commit(
      current.current.map((todo) =>
        todo.order === null || todo.order === undefined ? todo : { ...todo, order: null },
      ),
    );
  }, [commit]);

  const toggle = useCallback(
    (id: string) => {
      const now = Date.now();
      commit(
        current.current.map((todo) =>
          todo.id === id
            ? {
                ...todo,
                done: !todo.done,
                completedAt: todo.done ? null : now,
                updatedAt: now,
                scheduleVersion: (todo.scheduleVersion ?? 0) + (todo.done ? 1 : 0),
                snoozeUntil: null,
                lastRemindedAt: todo.done ? null : todo.lastRemindedAt,
              }
            : todo,
        ),
      );
    },
    [commit],
  );

  const remove = useCallback(
    (id: string) => {
      commit(current.current.filter((todo) => todo.id !== id));
    },
    [commit],
  );

  const clearDone = useCallback(() => {
    commit(current.current.filter((todo) => !todo.done));
  }, [commit]);

  const markReminded = useCallback(
    (ids: string | string[], at: number) => {
      const selected = new Set(Array.isArray(ids) ? ids : [ids]);
      commit(
        current.current.map((todo) => (selected.has(todo.id) ? recordDelivery(todo, at) : todo)),
      );
    },
    [commit],
  );

  return {
    items,
    pending: items.filter((todo) => !todo.done).length,
    error,
    add,
    update,
    toggle,
    remove,
    clearDone,
    failed(ids, at) {
      const set = new Set(ids);
      const next = current.current.map((t) =>
        !set.has(t.id) || t.done || t.failedReminderAt ? t : { ...t, failedReminderAt: at },
      );
      if (next.some((t, i) => t !== current.current[i])) commit(next);
    },
    bulk(ids, action) {
      const set = new Set(ids);
      const now = Date.now();
      if (action === 'remove') {
        commit(current.current.filter((t) => !set.has(t.id)));
        return;
      }
      const done = action === 'finish';
      const next = current.current.map((t) =>
        set.has(t.id) && t.done !== done
          ? {
              ...t,
              done,
              updatedAt: now,
              completedAt: done ? now : null,
              lastRemindedAt: null,
              failedReminderAt: null,
              snoozeUntil: null,
              scheduleVersion: (t.scheduleVersion ?? 0) + (done ? 0 : 1),
            }
          : t,
      );
      if (next.filter((t) => !t.done).length > 200) {
        setError('恢复后会超过 200 条进行中待办');
        return;
      }
      commit(next);
    },
    reorder,
    clearManualOrder,
    markReminded,
    refresh,
  };
}
