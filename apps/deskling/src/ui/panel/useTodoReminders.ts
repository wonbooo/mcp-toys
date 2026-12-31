import { type RefObject, useEffect, useRef } from 'react';
import type { Pet } from '../../engine/pet';
import type { Todo } from '../../types';
import type { BubbleApi } from '../contracts';
import { nextReminderAt, pickReminder, reminderText } from './todo-policy';

type ReminderOptions = {
  enabled: boolean;
  todos: Todo[];
  failed: (ids: string[], at: number) => void;
  markReminded: (ids: string[], at: number) => void;
  petRef: RefObject<Pet | null>;
  bubble: BubbleApi;
  panelOpen: boolean;
  menuOpen: boolean;
  onLog: (tag: string, data: Record<string, unknown>) => void;
  /** 可选：把提醒念出来（语音开关由调用方判断）。 */
  speak?: (text: string) => void;
  /** 可选：窗口失焦时弹系统通知。 */
  notify?: (title: string, body: string) => Promise<boolean>;
};

/** 提醒气泡停留 15 秒，与 dsh-pet 一致。 */
const REMINDER_HOLD_MS = 15 * 1000;
const TICK_MS = 60 * 1000;

/** 主窗口以最近的提醒时间为准，最多每分钟重新校时一次。 */
export function useTodoReminders(options: ReminderOptions): void {
  const current = useRef(options);
  current.current = options;

  const sending = useRef(false);
  const { enabled, todos: items } = options;
  useEffect(() => {
    if (!enabled) return;
    let timer: number | null = null;

    let disposed = false;
    const tick = async (): Promise<void> => {
      if (sending.current) return;
      const { todos, petRef, bubble, panelOpen, menuOpen, onLog } = current.current;
      const now = Date.now();
      const due = todos.filter((item) => pickReminder([item], now) !== null);
      const first = due[0];
      if (!first) return;
      const text =
        due.length === 1
          ? reminderText(first, now)
          : `有 ${due.length} 条待办需要处理，包括「${first.text.slice(0, 15)}」`;
      const canShow =
        document.visibilityState === 'visible' &&
        !panelOpen &&
        !menuOpen &&
        petRef.current?.canSpeak();
      const failed = () => {
        if (!disposed)
          current.current.failed(
            due.map((t) => t.id),
            now,
          );
      };
      if (canShow) {
        bubble.show(text, REMINDER_HOLD_MS);
        current.current.speak?.(text);
      }
      if (!canShow || !document.hasFocus()) {
        const notify = current.current.notify;
        if (!canShow && !notify) return failed();
        if (notify) {
          sending.current = true;
          try {
            const delivered = await notify('待办提醒', text).catch(() => false);
            if (!canShow && !delivered) return failed();
          } finally {
            sending.current = false;
          }
        }
      }
      const active = due.filter((d) =>
        current.current.todos.some(
          (t) =>
            t.id === d.id &&
            t.dueAt === d.dueAt &&
            (t.scheduleVersion ?? 0) === (d.scheduleVersion ?? 0) &&
            t.snoozeUntil === d.snoozeUntil &&
            !t.done,
        ),
      );
      if (active.length)
        current.current.markReminded(
          active.map((t) => t.id),
          now,
        );
      for (const item of active)
        onLog('todo-remind', { id: item.id, dueAt: item.dueAt, count: active.length });
    };
    const schedule = (immediate = false) => {
      if (disposed) return;
      if (timer !== null) window.clearTimeout(timer);
      const now = Date.now();
      let delay = TICK_MS;
      for (const item of items) {
        const at = nextReminderAt(item, now);
        if (at !== null) delay = Math.min(delay, at > now ? at - now : immediate ? 100 : 15000);
      }
      timer = window.setTimeout(
        () => {
          void tick().finally(() => schedule());
        },
        Math.max(50, delay),
      );
    };
    const recheck = () => schedule(true);
    recheck();
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      disposed = true;
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [enabled, items]);
}
