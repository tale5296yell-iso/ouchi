import { DAY, fromInputs } from './date'
import { readDates } from './quickEntryDates'

/** フォーム用の日本時間。終日の endDate は最後の日を含む。 */
export type QuickDraft = {
  title: string
  date: string
  endDate: string
  start: string
  end: string
  allDay: boolean
  car: boolean
  implicitDate: boolean
  suggestedEnd: boolean
}

type Remove = (index: number, size: number) => void
const badTime = '時間を「14-16時」「9:30」「終日」のように指定してください。'
const badCar = '車の利用は「車あり」「車なし」のどちらか1つで指定してください。'
const single = '予定は1件ずつ、日時を1つに絞ってください。'
const clock = /(?:(?:午前|午後)\s{0,3})?\d{1,2}(?::\d{2}|時(?:半|\d{1,2}分)?)/.source
const hour = /(?:(?:午前|午後)\s{0,3})?\d{1,2}/.source
const slot = '(' + clock + '|' + hour + ')'
// 「14-16時」を先に取り、単独の「16時」として拾わない。「1時間」は時刻ではない。
const range = new RegExp(
  '(?<![0-9:/-])' + slot + '\\s*(?:-|から)\\s*' + slot + '(?![0-9:時分間])(?:\\s*まで)?',
  'g',
)
const point = new RegExp(
  '(?<![0-9:/-])(' + clock + ')(?![0-9:時分間])(?:\\s*から)?|終日|一日中',
  'g',
)

function minutes(token: string, afternoon = false) {
  const m = /^(午前|午後)?\s*(\d{1,2})(?:時(?:(半)|(\d{1,2})分)?|:(\d{2}))?$/.exec(token.trim())
  if (!m) return NaN
  let h = Number(m[2])
  const min = m[3] ? 30 : Number(m[4] || m[5] || 0)
  if (h > 23 || min > 59 || (m[1] && h > 12)) return NaN
  if (m[1]) h = (h % 12) + (m[1] === '午後' ? 12 : 0)
  else if (afternoon && h < 12) h += 12
  return h * 60 + min
}

const time = (n: number) =>
  [Math.floor(n / 60), n % 60].map((v) => String(v).padStart(2, '0')).join(':')

function readTime(text: string, period: boolean, remove: Remove) {
  const full = { start: '00:00', end: '00:00', allDay: true, suggestedEnd: false }
  if (period) return full
  const ranges = [...text.matchAll(range)]
  const hits = ranges.length ? ranges : [...text.matchAll(point)]
  if (hits.length > 1) return single
  const m = hits[0]
  if (!m) return badTime
  let stop = m.index + m[0].length
  const erase = () => remove(m.index, stop - m.index + Number(text[stop] === 'に'))
  if (!m[1]) {
    erase()
    return full
  }
  const start = minutes(m[1])
  let end: number
  let suggestedEnd = false
  if (m[2]) {
    // 単位を両方省く場合は、番地などの一部を読まない。
    if (
      !/[:時]/.test(m[0]) &&
      (!/^\s*\d{1,2}\s*-\s*\d{1,2}\s*$/.test(m[0]) ||
        !/(?:^|[\s、,])$/.test(text.slice(0, m.index)) ||
        !/^(?:$|[\s、,])/.test(text.slice(stop)))
    )
      return badTime
    end = minutes(m[2], m[1].includes('午後'))
  } else {
    const tail = text.slice(stop)
    if (/^\s*(?:-|まで|半|前|後)/.test(tail)) return badTime
    const length = /^\s*(?:(\d{1,2})時間(半|\d{1,2}分)?|(\d{1,3})分間?)/.exec(tail)
    if (length) {
      const extra = length[2] === '半' ? 30 : Number(length[2]?.slice(0, -1) || length[3] || 0)
      if (length[1] && extra >= 60) return badTime
      end = start + Number(length[1] || 0) * 60 + extra
      stop += length[0].length
      if (/^[前後]/.test(text.slice(stop))) return badTime
    } else {
      end = start + 60
      suggestedEnd = true
    }
  }
  if (!Number.isFinite(start + end) || end <= start || end >= 1440)
    return '同じ日の中で開始より後の終了時刻を指定してください。日をまたぐ時間は手入力で指定できます。'
  erase()
  return { start: time(start), end: time(end), allDay: false, suggestedEnd }
}

// 「車検」「電車」の車は件名の一部。解析用の文字列だけで隠し、元の文字は維持する。
const compound =
  /(?:洗|電|自転|駐|乗|下|発|停|列|新|機関|救急|消防|貨物|自動|納|代|中古)車|車検|車両|車庫/g
const negative =
  /使わないで|使わない|使いません|利用しない|使わず|いらない|不要|無しで|なしで|無し|なし|無/
const positive = /使います|使う|利用する|利用|有り|あり|有|必要|で行く|で/
const carWord = /(?:車|くるま|🚗\ufe0f?)/u.source
const carUse = new RegExp(
  carWord +
    '\\s*(?:[をもは]\\s*)?(' +
    negative.source +
    '|' +
    positive.source +
    ')(?:予定)?(?=$|[\\s,、。!！])',
  'u',
)

function readCar(text: string, remove: Remove) {
  let check = text.replace(compound, (s) => '＿'.repeat(s.length))
  for (const wrapped of check.matchAll(/[（(]\s*(?:車|くるま|🚗)[^()（）]{0,14}[）)]/gu)) {
    const last = wrapped.index + wrapped[0].length - 1
    remove(wrapped.index, 1)
    remove(last, 1)
    check =
      check.slice(0, wrapped.index) +
      ' ' +
      check.slice(wrapped.index + 1, last) +
      ' ' +
      check.slice(last + 1)
  }
  const use = carUse.exec(check)
  const match =
    use ??
    /(?<![^\s,、])(?:車|くるま)で(?=買い物|お出かけ|おでかけ|病院|通院|送迎|ドライブ|旅行|帰省|出勤|通勤|通学|美容院|歯医者)|(?<![^\s,、])(?:車|くるま)(?=$|[\s,、。!！])|🚗\ufe0f?/u.exec(
      check,
    )
  if (!match) return /車|くるま/.test(check) ? badCar : false
  const rest = check.slice(0, match.index) + ' ' + check.slice(match.index + match[0].length)
  if (
    /車|くるま|🚗|かも|[?？]|[❌✕×❎]|無し|なし|無理|要ら|不要|使わ|しない|いらな|やめ|未定|じゃな|ではな|でない|なく|行かない|はない|不使用|利用しな|行きません|使いません/u.test(
      rest,
    ) ||
    /(?:^|[\s、,])(?:有り|あり|無|有|必要|利用)(?=$|[\s、,])/.test(rest)
  )
    return badCar
  remove(match.index, match[0].length)
  return !use || !negative.test(use[1])
}

export function parseSentence(
  raw: string,
  baseYmd: string,
  selectedYmd = baseYmd,
): QuickDraft | { error: string } {
  if (!raw.trim()) return { error: '件名と、時間または期間を入力してください。' }
  if (raw.length > 300) return { error: '文章は300文字以内にしてください。' }
  if (/[;；]/.test(raw)) return { error: single }
  // 同じ長さの文字に置換して、認識した範囲だけを元の件名から取り除く。
  let text = raw
    .replace(/[０-９：，／～－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
    .replace(/[〜~–—−‐﹣]/g, '-')
    .replace(/[🚙🚘]/gu, '🚗')
  let subject = raw
  function remove(index: number, size: number) {
    text = text.slice(0, index) + ' '.repeat(size) + text.slice(index + size)
    subject = subject.slice(0, index) + '\0'.repeat(size) + subject.slice(index + size)
  }
  const dates = readDates(text, baseYmd, selectedYmd, remove)
  if ('error' in dates) return dates
  const times = readTime(text, dates.period, remove)
  if (typeof times === 'string') return { error: times }
  if (
    /\d\s*(?:時|:|分|日間)|午前|午後|終日|一日中|まで|から|くらい|すぎ|頃|ごろ|未定|(?:^|\s)-(?:\s|\d)/.test(
      text,
    )
  )
    return { error: badTime }
  const car = readCar(text, remove)
  if (typeof car === 'string') return { error: car }
  const title = subject
    .split(/\0+/)
    .map((s) => s.replace(/^[\s、,，。!！]+|[\s、,，。!！]+$/g, ''))
    .filter(Boolean)
    .join(' ')
  if (!title || /^[\s、,，。!！のにでをは]+$/.test(title))
    return { error: '件名を入力してください。' }
  if (/[。\n\r]/.test(title)) return { error: single }
  if (title.length > 100) return { error: '件名は100文字以内で入力してください。' }
  const { date, endDate, implicitDate } = dates
  const first = fromInputs(date, times.start)
  const last = fromInputs(endDate, times.end)
  if (first === null || last === null) return { error: '日付を確認してください。' }
  const until = last + (times.allDay ? DAY : 0)
  const margin = car && !times.allDay ? 1800 : 0
  if (first - margin < 946684800 || until + margin > 4102444800)
    return { error: '予定と車の日時が登録できる範囲を超えています。' }
  if (car && until - first + margin * 2 > 7 * DAY)
    return { error: '車の予約は7日間までです。期間を短くするか、車なしで入力してください。' }
  return { title, date, endDate, implicitDate, ...times, car }
}
