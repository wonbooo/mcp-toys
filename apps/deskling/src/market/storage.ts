export function saveRows<T>(
  key: string,
  rows: readonly T[],
  normalize: (input: unknown) => T[],
  event: string,
  expected?: readonly T[],
): boolean {
  try {
    const before = localStorage.getItem(key);
    if (before !== null) {
      const old = JSON.parse(before);
      if (!Array.isArray(old) || normalize(old).length !== old.length)
        throw new Error('已有清单损坏，请先检查备份');
      if (expected && JSON.stringify(normalize(old)) !== JSON.stringify(expected))
        throw new Error('其他窗口刚刚修改了清单，请核对后再试');
    }
    const valid = normalize(rows);
    if (valid.length !== rows.length) throw new Error('包含重复、无效或超出容量的记录');
    localStorage.setItem(key, JSON.stringify(valid));
    window.dispatchEvent(new Event(event));
    return true;
  } catch (e) {
    if (typeof window !== 'undefined')
      window.dispatchEvent(new CustomEvent('deskling:market-error', { detail: String(e) }));
    return false;
  }
}
