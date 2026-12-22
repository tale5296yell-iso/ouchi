import type { ShoppingSectionId } from '@/kondate/api/schema'
import { addDays, startOfWeek } from '@/kondate/lib/date'
import { normalizeFoodName } from '@/kondate/lib/foodCatalog'
import { type PlannedEntry, planShoppingItems } from '@/kondate/lib/planIngredients'

/*
 * 「来週用」の買い物リスト。来週（今日から見た次の月〜日）の献立に入っているレシピの材料を、
 * その場で計算して並べる。献立を変えれば（どの端末で・AI で変えても）すぐ追従し、週が変われば入れ替わる。
 * 端末とサーバーに残すのは「買った」の印（NextMark）だけ。
 * - 献立にある材料: 印があればチェック済み
 * - 献立から外れた材料: 買った印があれば「購入済み」として残す。まだ買っていなければ消える
 * - 家にあるものも入れる（画面で「在庫あり」を付ける）
 * 手で足した品目（手動追加、2026-11-29）も同じ表に置く（manual: true、week は MANUAL_WEEK）。
 * - 編集・削除できるのは手動追加だけ（献立の材料は献立から決まるので、手では変えない）
 * - 週が変わっても、まだ買っていなければ新しい来週用に残す。買った分は、今週の月曜より前に買ったものを消す
 * 毎週買うもの（手動追加の「毎週入れる」、2026-12-13）は、登録と「その週に買った印」を別の行に分けて置く。
 * - 登録（id は next|w|…、week は WEEKLY）がある限り、どの週の来週用にも1行ずつ並ぶ
 * - 買った印は週ごと（id は next|w|…|週）。週が変わると前の週の印は使わないので、また未チェックで並ぶ
 * - 「購入済みを消す」で消したら、その週だけ出さない（id は next|w|…|週|x）
 * この id は古い版の画面が読み飛ばすので、古い版の端末が週の切り替えで消してしまうことはない
 */

export type NextMarkLike = {
  id: string
  week: string
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
  forRecipes: string[]
  checked: boolean
  checkedBy: string | null
  checkedAt: number | null
  createdAt: number
  /** 手で足した品目（古い端末の印には無い） */
  manual?: boolean
}

/** 画面の1行（買い物リストの行と同じ形） */
export type NextListItem = {
  id: string
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
  forRecipes: string[]
  /** 手で足した品目（毎週のものも含む）。編集・削除でき、「手動追加」か「毎週」と出す */
  manual: boolean
  /** 毎週買うもの */
  weekly: boolean
  checked: boolean
  checkedBy: string | null
  checkedAt: number | null
  createdAt: number
  /** いまの来週の献立の材料か（false は献立から外れたが、買った印が残っているもの） */
  inPlan: boolean
}

/** 献立から計算した材料（オフライン用に端末に写しを置く形） */
export type NextIngredient = {
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
  forRecipes: string[]
}

/** 今日から見た「来週」の月曜 */
export function nextWeekStart(today: string): string {
  return addDays(startOfWeek(today), 7)
}

const MARK_PREFIX = 'next|'
/** 手で足した品目の id の頭と、その week の値（週に属さず、新しい来週へ引き継ぐ） */
const MANUAL_PREFIX = 'next|m|'
export const MANUAL_WEEK = 'manual'

export function manualNextId(id: string): string {
  return `${MANUAL_PREFIX}${id}`
}

export function markId(week: string, name: string): string {
  return `${MARK_PREFIX}${week}|${normalizeFoodName(name)}`
}

/** 毎週買うものの登録の id の頭と、その week の値 */
const WEEKLY_PREFIX = 'next|w|'
export const WEEKLY = 'weekly'
const WEEKLY_ID = /^(next\|w\|[^|]+)(?:\|(\d{4}-\d{2}-\d{2})(?:\|x)?)?$/

/** 手で足した品目の id（next|m|…）と、毎週の登録の id（next|w|…）を入れ替える */
export function toWeeklyId(manualId: string): string {
  return WEEKLY_PREFIX + manualId.slice(MANUAL_PREFIX.length)
}
export function toManualId(weeklyId: string): string {
  return MANUAL_PREFIX + weeklyId.slice(WEEKLY_PREFIX.length)
}

/** 毎週買うものを、その週に買った印の id（画面の行の id も同じ） */
export function weeklyMarkId(weeklyId: string, week: string): string {
  return `${weeklyId}|${week}`
}

/** 毎週買うものを、その週は出さない印の id（「購入済みを消す」で消した） */
export function weeklyHiddenId(weeklyId: string, week: string): string {
  return `${weeklyId}|${week}|x`
}

/** 行や印の id から、毎週の登録の id を読む。毎週買うものでなければ null */
export function weeklyIdOf(id: string): string | null {
  return WEEKLY_ID.exec(id)?.[1] ?? null
}

/**
 * 印の id から週を読む（手で足した品目は MANUAL_WEEK、毎週の登録は WEEKLY）。
 * 来週用の印でなければ null
 */
export function parseMarkId(id: string): string | null {
  if (id.startsWith(MANUAL_PREFIX)) return MANUAL_WEEK
  const weekly = WEEKLY_ID.exec(id)
  if (weekly) return weekly[2] ?? WEEKLY
  const m = /^next\|(\d{4}-\d{2}-\d{2})\|/.exec(id)
  return m ? m[1] : null
}

/** 来週の献立の材料を集める（同じ名前は1つ、同じ単位なら数を足す） */
export function nextIngredients(entries: PlannedEntry[], week: string): NextIngredient[] {
  return planShoppingItems(entries, { from: week, to: addDays(week, 6) }, [], []).items.map(
    (i) => ({
      name: i.name,
      quantity: i.quantity,
      unit: i.unit,
      section: i.aisle ?? i.section,
      forRecipes: i.forRecipes ?? [],
    }),
  )
}

/**
 * 週が変わったときに消す、手で足した品目か（買った品目のうち、今週の月曜より前に買ったもの）。
 * thisMonday は今週の月曜 0時（ローカル）のミリ秒
 */
export function isStaleManual(mark: NextMarkLike, thisMonday: number): boolean {
  return mark.checked && (mark.checkedAt ?? 0) < thisMonday
}

export function buildNextList(
  week: string,
  ingredients: NextIngredient[],
  marks: NextMarkLike[],
  /** 手で足した品目（足した順に、献立の材料のあとへ並べる） */
  manual: NextMarkLike[] = [],
  /** 毎週買うものの登録（手で足した品目と一緒に、足した順に並べる） */
  weekly: NextMarkLike[] = [],
): NextListItem[] {
  const byId = new Map(marks.filter((m) => m.week === week).map((m) => [m.id, m]))
  const rows: NextListItem[] = []
  const seen = new Set<string>()
  for (const ing of ingredients) {
    const id = markId(week, ing.name)
    if (seen.has(id)) continue
    seen.add(id)
    const mark = byId.get(id)
    rows.push({
      id,
      ...ing,
      manual: false,
      weekly: false,
      checked: mark?.checked ?? false,
      checkedBy: mark?.checked ? mark.checkedBy : null,
      checkedAt: mark?.checked ? mark.checkedAt : null,
      createdAt: 0,
      inPlan: true,
    })
  }
  for (const mark of byId.values()) {
    // 毎週買うものの印は、下で登録と合わせて並べる（登録を消したら、印が残っていても出さない）
    if (seen.has(mark.id) || !mark.checked || weeklyIdOf(mark.id)) continue
    rows.push({
      id: mark.id,
      name: mark.name,
      quantity: mark.quantity,
      unit: mark.unit,
      section: mark.section,
      forRecipes: mark.forRecipes,
      manual: false,
      weekly: false,
      checked: true,
      checkedBy: mark.checkedBy,
      checkedAt: mark.checkedAt,
      createdAt: mark.createdAt,
      inPlan: false,
    })
  }
  for (const m of [...manual, ...weekly].sort((a, b) => a.createdAt - b.createdAt)) {
    const isWeekly = weeklyIdOf(m.id) !== null
    if (isWeekly && byId.has(weeklyHiddenId(m.id, week))) continue
    const id = isWeekly ? weeklyMarkId(m.id, week) : m.id
    // 買ったかどうかは、手で足した品目は自分の行、毎週買うものはその週の印で見る
    const mark = isWeekly ? byId.get(id) : m
    const checked = mark?.checked ?? false
    rows.push({
      id,
      name: m.name,
      quantity: m.quantity,
      unit: m.unit,
      section: m.section,
      forRecipes: [],
      manual: true,
      weekly: isWeekly,
      checked,
      checkedBy: checked ? (mark?.checkedBy ?? null) : null,
      checkedAt: checked ? (mark?.checkedAt ?? null) : null,
      createdAt: m.createdAt,
      inPlan: false,
    })
  }
  return rows
}
