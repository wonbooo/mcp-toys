import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../../settings/types';
import type { Todo } from '../../types';
import { planContext } from '../chat/context';
import { describe } from '../chat/preview';
import { dayOf, filterTodos } from './TaskFields';
import { recordDelivery } from './todo-policy';

test('日历和归档使用相同筛选，提醒送达清理失败状态', () => {
  const at = Date.now();
  const item: Todo = {
    id: 'a',
    createdAt: 1,
    updatedAt: 1,
    text: '核验',
    done: false,
    dueAt: at - 1000,
    lastRemindedAt: null,
    completedAt: null,
    failedReminderAt: at - 1,
    meta: { category: '回归', priority: 3, source: { kind: 'zentao', id: '123' } },
  };
  const list = [item, { ...item, id: 'b', done: true }];
  expect(filterTodos(list, '禅道', 'high', dayOf(at - 1000), at)).toEqual([item]);
  expect(filterTodos(list, '回归', 'archive', '', at)).toHaveLength(1);
  expect(recordDelivery(item, at).failedReminderAt).toBeNull();
});
test('发送预览包含历史正文和真实图片数', () => {
  const value = describe(
    {
      history: [{ role: 'user', content: '历史正文' }],
      images: 2,
      revision: '1',
      settings: 0,
      model: 1,
    },
    '提示',
    planContext(DEFAULT_SETTINGS, false),
    '新消息',
    1,
  );
  expect(value).toContain('历史正文');
  expect(value).toContain('2 张图片');
  expect(value).toContain('1 张图片');
});
