/** 家族一覧の登録順を保ったまま、対象の人だけを取り出す。 */
export function inFamilyOrder<T extends { id: string }>(
  members: Iterable<T>,
  ids: readonly string[],
): T[] {
  const selected = new Set(ids)
  return Array.from(members).filter((m) => selected.has(m.id))
}
