// 목록을 날짜·반처럼 머리글 아래로 묶는 계산

/** 이어진 같은 묶음끼리 모은다. 목록이 이미 묶음 순서로 정렬돼 있다고 보고 순서를 바꾸지 않는다 */
export function groupRuns<T, K>(items: T[], keyOf: (item: T) => K): { key: K; rows: T[] }[] {
  const groups: { key: K; rows: T[] }[] = [];
  for (const item of items) {
    const key = keyOf(item);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.rows.push(item);
    else groups.push({ key, rows: [item] });
  }
  return groups;
}

/** 묶음마다 몇 개인지. 목록을 나눠 그려도 머리글에는 전체 수를 적을 때 쓴다 */
export function countBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, number> {
  const counts = new Map<K, number>();
  for (const item of items) {
    const key = keyOf(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
