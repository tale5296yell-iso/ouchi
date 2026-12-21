import {
  DAY,
  dateInput,
  parseDate,
  sameYmd,
  startOfDay,
  WEEKDAYS,
  weekdayOf,
  type Ymd,
  ymdOf,
} from './date'

type ReadDatesResult =
  | { date: string; endDate: string; period: boolean; implicitDate: boolean }
  | { error: string }

const badDate = { error: '日付を確認してください。「明日」「土曜」「12/25」などが使えます。' }
const badPeriod = {
  error: '期間を確認してください。「明後日から3日間」「12/25〜27」のように入力できます。',
}
const mismatch = { error: '日数と期間が合いません。2泊なら3日間のように指定してください。' }
const multiple = { error: '予定は1件ずつ、日付と時間をそれぞれ1つに絞ってください。' }

const datePattern =
  /(?<![\d/])(?:\d{4}-\d{1,2}-\d{1,2}(?!\d)|(?:\d{4}年)?\d{1,2}月\d{1,2}日|(?:\d{4}\/)?\d{1,2}\/\d{1,2}(?![\d/]))(?:\s*[（(][日月火水木金土](?:曜(?:日)?)?[）)])?|明後日|あさって|明日|あした|今日|きょう|本日|あす|(?:(?:今週|来週)の?)?[日月火水木金土]曜(?:日)?/g
const lengthPattern = /(?<![\d./])(?:(\d{1,3})\s*泊\s*(\d{1,3})\s*日(?:間)?|(\d{1,3})\s*日間)/g

// 「4/31」が5月に繰り上がったり、「12/25（木）」の曜日が違ったりしたら止める。
function checkedDay(day: Ymd, token: string): number | null {
  const time = startOfDay(day)
  if (day.y < 1000 || day.y > 9999 || !sameYmd(day, ymdOf(time))) return null
  const weekday = /[（(](.)/.exec(token)?.[1]
  return weekday && WEEKDAYS[weekdayOf(day)] !== weekday ? null : time
}

function resolveDate(token: string, today: Ymd, begin?: number): number | null {
  const from = begin === undefined ? today : ymdOf(begin)
  const digits = token.match(/\d+/g)?.map(Number)
  if (digits) {
    const [m, d] = digits.slice(-2)
    let y = from.y
    if (digits.length === 3) y = digits[0]
    else if (begin === undefined) {
      if (m < today.m || (m === today.m && d < today.d)) y++
    } else if (from.m === 12 && m === 1) y++
    return checkedDay({ y, m, d }, token)
  }
  if (token.includes('曜')) {
    const target = WEEKDAYS.findIndex((day) => token.includes(`${day}曜`))
    if (token.includes('週')) {
      // 今週・来週は月曜始まり。曜日だけなら初日（または今日）以降で最初の該当日。
      const offset = ((target + 6) % 7) - ((weekdayOf(today) + 6) % 7)
      return startOfDay(today) + (offset + (token.startsWith('来') ? 7 : 0)) * DAY
    }
    return startOfDay(from) + ((7 + target - weekdayOf(from)) % 7) * DAY
  }
  const offset = /明後日|あさって/.test(token) ? 2 : /明日|あした|あす/.test(token) ? 1 : 0
  return startOfDay(today) + offset * DAY
}

/** 時刻を読む前に日付と期間を取り出す。最終日も利用日に含める。 */
export function readDates(
  input: string,
  baseYmd: string,
  selectedYmd: string,
  remove: (index: number, size: number) => void,
): ReadDatesResult {
  let text = input
  function consume(index: number, size: number) {
    remove(index, size)
    text = text.slice(0, index) + ' '.repeat(size) + text.slice(index + size)
  }

  const today = parseDate(baseYmd)
  if (!today || today.y < 1000) return badDate
  if (
    /毎週|毎日|毎月|隔週|隔日|毎年|繰り返し|翌日|翌朝|来月|来年|昨日|先週|一昨日|再来週|週末|明々後日|しあさって/.test(
      text,
    )
  )
    return multiple
  if (/今夜|今晩|夕方|昼過ぎ|お昼|深夜|朝方/.test(text))
    return { error: '時間を24時間表記か午前・午後で入れてください。' }

  const [first, second, extra] = text.matchAll(datePattern)
  if (extra) return multiple
  const selected = parseDate(selectedYmd)
  const begin = first ? resolveDate(first[0], today) : selected && startOfDay(selected)
  if (begin === null || ymdOf(begin).y < 1000 || ymdOf(begin).y > 9999) return badDate
  let last: number | null = null
  if (first) {
    let stop = first.index + first[0].length
    if (second) {
      if (!/^\s*(?:から|-)\s*$/.test(text.slice(stop, second.index))) return multiple
      last = resolveDate(second[0], today, begin)
      if (last === null) return badPeriod
      stop = second.index + second[0].length
    } else if (/^\d/.test(first[0])) {
      // 「12/25〜27」は最終日を補う。「12/25から3日間」「12/25 14-16時」は後で読む。
      const tail =
        /^\s*(?:-|から)\s*(\d{1,2})(?!\s*(?:日間|泊|時|分|:))日?(?:\s*[（(][日月火水木金土][）)])?(?=\s|まで|の|[,、。]|$|[（(])/.exec(
          text.slice(stop),
        )
      if (tail) {
        last = checkedDay({ ...ymdOf(begin), d: Number(tail[1]) }, tail[0])
        if (last === null) return badPeriod
        stop += tail[0].length
      }
    }
    if (last !== null) {
      if (last < begin) return badPeriod
      stop += /^\s*まで/.exec(text.slice(stop))?.[0].length ?? 0
      if (text[stop] === 'の') stop++
    }
    if (/^[のに](?=\s*(?:午前|午後|\d|終日))/.test(text.slice(stop))) stop++
    consume(first.index, stop - first.index)
  }

  const [length, another] = text.matchAll(lengthPattern)
  if (another) return badPeriod
  if (length) {
    const nights = Number(length[1])
    const days = Number(length[2] ?? length[3])
    if (days < 1) return badPeriod
    if (length[1] && (nights < 1 || nights + 1 !== days)) return mismatch
    const end = begin + (days - 1) * DAY
    if (last !== null && last !== end) return mismatch
    last = end
    let start = length.index
    const before = /(?:から|-)\s*$/.exec(text.slice(0, start))
    if (before) {
      if (!first || first.index > before.index || text.slice(first.index, before.index).trim())
        return badPeriod
      start = before.index
    }
    const stop = length.index + length[0].length
    consume(start, stop - start + Number(text[stop] === 'の'))
  }

  // 読み残した不完全な日付を件名に混ぜ、選択日で登録するのを防ぐ。
  if (/\d+\s*(?:月|日(?!間)|年(?!生)|\/)|今週|来週|[年月日]後|[昨明]晩|\d{4}[-.]/.test(text))
    return badDate
  if (/(?:\d|[一二三四五六七八九十])\s*(?:泊|日間)/.test(text)) return badPeriod
  if (last !== null) {
    if (ymdOf(last).y > 9999) return badPeriod
    if (last - begin >= 366 * DAY) return { error: '期間は366日以内で指定してください。' }
    const [full, duplicate] = text.matchAll(/終日|一日中/g)
    if (duplicate) return multiple
    if (full) consume(full.index, full[0].length)
    if (/\d\s*[:時分]|午前|午後|\d\s*-\s*\d|から|まで/.test(text)) {
      return { error: '期間は終日で読み取ります。時刻を指定する場合は手入力で確認してください。' }
    }
    if (/^\s*-|-\s*$/.test(text)) return badPeriod
  }
  return {
    date: dateInput(begin),
    endDate: dateInput(last ?? begin),
    period: last !== null,
    implicitDate: !first,
  }
}
