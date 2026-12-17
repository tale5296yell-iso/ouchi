import { useEffect, useState } from 'react'

import { today } from '@/kondate/lib/date'

/*
 * 今日の日付（YYYY-MM-DD）。日付が変わったら（開いたまま0時を越えた・翌朝アプリに戻った）作り直す。
 * 「来週用」の買い物リストが、月曜になったら新しい来週の分に切り替わるように使う。
 */
export function useToday(): string {
  const [value, setValue] = useState(today)
  useEffect(() => {
    const check = () => setValue((prev) => (prev === today() ? prev : today()))
    const timer = window.setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [])
  return value
}
