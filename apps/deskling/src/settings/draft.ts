/** 只把确实改过的字段覆盖到刚收到的设置上。数组按一次完整编辑处理。 */
export function rebase<T>(base: T, edited: T, live: T): T {
  if (JSON.stringify(base) === JSON.stringify(edited)) return live;
  if (
    !base ||
    !edited ||
    !live ||
    typeof base !== 'object' ||
    typeof edited !== 'object' ||
    typeof live !== 'object' ||
    Array.isArray(edited)
  )
    return edited;
  const merged = { ...live };
  for (const key of Object.keys(edited) as (keyof T)[])
    merged[key] = rebase(base[key], edited[key], live[key]);
  return merged;
}

export function edits(
  base: unknown,
  local: unknown,
  live: unknown,
  path = '',
): { path: string; mine: unknown; theirs: unknown; conflict: boolean }[] {
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (equal(base, local) || equal(local, live)) return [];
  if (
    local &&
    base &&
    live &&
    typeof local === 'object' &&
    typeof base === 'object' &&
    typeof live === 'object' &&
    !Array.isArray(local)
  ) {
    return Object.entries(local).flatMap(([key, value]) =>
      edits(
        (base as Record<string, unknown>)[key],
        value,
        (live as Record<string, unknown>)[key],
        path ? `${path}.${key}` : key,
      ),
    );
  }
  return [{ path, mine: local, theirs: live, conflict: !equal(base, live) }];
}
