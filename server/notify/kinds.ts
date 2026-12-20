/** 通知の種類と、時刻で送る種類の既定の時刻（日本時間の HH:MM）。時刻の無い種類は null */
export const KINDS: Record<string, { time: string | null }> = {
  event: { time: null },
  car_end: { time: null },
  garbage_evening: { time: '20:00' },
  garbage_morning: { time: '07:00' },
  prep_evening: { time: '21:00' },
}

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** HH:MM を秒に */
export const secOfTime = (t: string) => Number(t.slice(0, 2)) * 3600 + Number(t.slice(3, 5)) * 60
