import { WEEKDAYS, weekdayOf, type Ymd } from './date'

/*
 * 繰り返しの選び方（画面）と、RRULE の文字列（server/events/rrule.ts の形）の行き来。
 * 規則は始まりの日から作るので、始まりの日を動かすと曜日・第何週も一緒に変わる。
 */
export type RepeatKind =
  | 'none'
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthlyDay'
  | 'monthlyNth'
  | 'monthlyLast'
  | 'yearly'
  /** 画面で作れない形（そのまま保つ） */
  | 'custom'

const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const

function nthOf(day: Ymd): number {
  return Math.ceil(day.d / 7)
}

function isLastWeek(day: Ymd): boolean {
  return day.d + 7 > new Date(Date.UTC(day.y, day.m, 0)).getUTCDate()
}

/** 始まりの日に合わせた選択肢（毎月の第5週は「第5」を出さず、最終だけ） */
export function repeatOptions(day: Ymd): { kind: RepeatKind; label: string }[] {
  const w = WEEKDAYS[weekdayOf(day)]
  const n = nthOf(day)
  const opts: { kind: RepeatKind; label: string }[] = [
    { kind: 'none', label: 'なし' },
    { kind: 'daily', label: '毎日' },
    { kind: 'weekly', label: `毎週（${w}曜日）` },
    { kind: 'biweekly', label: `隔週（${w}曜日）` },
    { kind: 'monthlyDay', label: `毎月（${day.d}日）` },
  ]
  if (n <= 4) opts.push({ kind: 'monthlyNth', label: `毎月（第${n}${w}曜日）` })
  if (isLastWeek(day)) opts.push({ kind: 'monthlyLast', label: `毎月（最終${w}曜日）` })
  opts.push({ kind: 'yearly', label: `毎年（${day.m}月${day.d}日）` })
  return opts
}

/** 規則の文字列を作る。until は「YYYY-MM-DD」か空 */
export function buildRule(kind: RepeatKind, day: Ymd, until: string, custom = ''): string | null {
  const code = CODES[weekdayOf(day)]
  const base: Record<Exclude<RepeatKind, 'none' | 'custom'>, string> = {
    daily: 'FREQ=DAILY',
    weekly: 'FREQ=WEEKLY',
    biweekly: 'FREQ=WEEKLY;INTERVAL=2',
    monthlyDay: 'FREQ=MONTHLY',
    monthlyNth: `FREQ=MONTHLY;BYDAY=${nthOf(day)}${code}`,
    monthlyLast: `FREQ=MONTHLY;BYDAY=-1${code}`,
    yearly: 'FREQ=YEARLY',
  }
  if (kind === 'none') return null
  if (kind === 'custom') return custom || null
  return until ? `${base[kind]};UNTIL=${until.replaceAll('-', '')}` : base[kind]
}

/** 保存した規則を、選び方と終わりの日に戻す。画面で作れない形は custom */
export function readRule(rule: string | null | undefined): { kind: RepeatKind; until: string } {
  if (!rule) return { kind: 'none', until: '' }
  const m = /;UNTIL=(\d{4})(\d{2})(\d{2})$/.exec(rule)
  const until = m ? `${m[1]}-${m[2]}-${m[3]}` : ''
  const body = m ? rule.slice(0, m.index) : rule
  const kind: RepeatKind =
    body === 'FREQ=DAILY'
      ? 'daily'
      : body === 'FREQ=WEEKLY'
        ? 'weekly'
        : body === 'FREQ=WEEKLY;INTERVAL=2'
          ? 'biweekly'
          : body === 'FREQ=MONTHLY'
            ? 'monthlyDay'
            : /^FREQ=MONTHLY;BYDAY=[1-4][A-Z]{2}$/.test(body)
              ? 'monthlyNth'
              : /^FREQ=MONTHLY;BYDAY=-1[A-Z]{2}$/.test(body)
                ? 'monthlyLast'
                : body === 'FREQ=YEARLY'
                  ? 'yearly'
                  : 'custom'
  return { kind, until: kind === 'custom' ? '' : until }
}

/** 一覧などに出す短い説明 */
export function describeRule(rule: string | null | undefined, day: Ymd): string {
  const { kind, until } = readRule(rule)
  if (kind === 'none') return ''
  const label =
    kind === 'custom'
      ? '繰り返し'
      : (repeatOptions(day).find((o) => o.kind === kind)?.label ?? '繰り返し')
  return until ? `${label}・${until.replaceAll('-', '/')}まで` : label
}
