import { useEffect, useMemo, useState } from 'react'

import { api } from '@/lib/api'
import { DAY, hhmm, startOfDay, type Ymd, ymdOf } from '@/schedule/date'
import type { CarView, Member } from '@/schedule/types'
import { carStatus, useFresh, useRefreshTick } from './useHomeData'
import { WeatherCanvas } from './WeatherCanvas'
import { iconOf, iconSrc, isNightHour, jstHour, sceneLabel, sceneOf, skyOf } from './weatherScene'

/*
 * ホームのジオラマ（PR 2-6、requirements.md の 4.10。見た目は段階U の U-2 で見本 01・05 に合わせた）。
 * - 左に車の状態（今の予約の有無と、次の使用）、右に家と車の絵
 * - 家と車の画像は home（車あり）と away（予約中）の2枚だけを、比率（3:2）を保って切り替える
 * - 今の時刻にかかる確定の車の予約があれば away。時刻は1分ごとに見直し、予約は別に取り直す（U2-0：画面に戻ったとき・
 *   通信が戻ったとき・日付が変わったとき・3分ごと）。取得中・失敗のときは「空いています」と言わない
 * - 画像はログインの後だけ API から読む（/api/assets/home-image）。読めないときは同じ比率の無地の枠
 * - 時刻と天気は背景の色と動きで表す（段階U の U-8。今の天気は /api/weather。地域が未設定なら時刻だけ）
 * - 文言は「予約」の話にとどめ、実際に車が家にあるかは書かない（requirements.md の 4.3）
 */

const nowSec = () => Math.floor(Date.now() / 1000)

export function HomeDiorama() {
  const [members, setMembers] = useState<Member[]>([])
  const [now, setNow] = useState(nowSec)
  const [broken, setBroken] = useState<Record<string, boolean>>({})
  const [weather, setWeather] = useState<{ code: number; isDay: boolean } | null>(null)
  const today: Ymd = ymdOf(now)
  const from = startOfDay(today)

  useEffect(() => {
    const id = setInterval(() => setNow(nowSec()), 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    let alive = true
    api<{ members: Member[] }>('/family')
      .then((r) => alive && setMembers(r.members))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    api<{ current: { code: number; isDay: boolean } | null }>('/weather')
      .then((r) => alive && setWeather(r.current ?? null))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  // 車の予約は、時刻の更新（1分ごと）とは別に取り直す（U2-0。home-u2.md の 7章）
  const { tick } = useRefreshTick(String(from))
  const carsFresh = useFresh<{ reservations: CarView[] }>(
    `/car?from=${from}&to=${from + DAY}`,
    tick,
  )
  const car = carStatus(
    carsFresh.status === 'ok'
      ? { status: 'ok', value: carsFresh.value.reservations, at: carsFresh.at }
      : {
          status: carsFresh.status,
          last: carsFresh.last && {
            value: carsFresh.last.value.reservations,
            at: carsFresh.last.at,
          },
        },
    now,
  )
  const current = car.current
  const state = current ? 'away' : 'home'
  const name = (r: CarView) =>
    (r.reservedBy && members.find((m) => m.id === r.reservedBy)?.displayName) || ''
  const next = car.kind === 'ok' ? car.next : undefined
  const hour = jstHour(now)
  // 夜かどうかは時刻で決める（天気の is_day は日の入りで変わるが、家の欄の色は時刻の区切りにそろえる）
  const night = isNightHour(hour)
  const scene = useMemo(() => sceneOf(weather?.code, night), [weather?.code, night])

  return (
    <section
      aria-labelledby="diorama-title"
      className={`relative isolate min-h-40 overflow-hidden rounded-[1.3rem] border px-4 py-5 ${
        night ? 'border-[#3c4d6a] text-[#f4f1e6]' : 'border-[#dce7dc]'
      }`}
      style={{ background: skyOf(scene, hour) }}
    >
      <h2 id="diorama-title" className="sr-only">
        家と車{weather ? `（今の天気：${sceneLabel(scene)}）` : ''}
      </h2>
      <WeatherCanvas scene={scene} />
      <div
        aria-hidden={broken[state] ? true : undefined}
        className="-right-[4%] -translate-y-1/2 absolute top-1/2 -z-10 aspect-[3/2] w-[58%]"
      >
        {!broken[state] && (
          <img
            key={state}
            src={`/api/assets/home-image?state=${state}`}
            alt={state === 'away' ? '家の絵（車は出かけています）' : '家の絵（車は家にあります）'}
            className="size-full object-contain drop-shadow-[0_5px_4px_#45432c26]"
            onError={() => setBroken((b) => ({ ...b, [state]: true }))}
          />
        )}
      </div>
      <div className="relative z-10 flex max-w-[52%] flex-col gap-4">
        {weather && (
          <p
            aria-hidden
            className={`-my-1 flex items-center gap-1 font-semibold text-sm ${
              night ? 'text-[#e6e3d8]' : 'text-ink/70'
            }`}
          >
            <img
              src={iconSrc(iconOf(scene))}
              alt=""
              className="ui-art size-9"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
            {sceneLabel(scene)}
          </p>
        )}
        <p className="flex items-center gap-1.5 font-bold text-[0.95rem]">
          <span
            aria-hidden
            className={`inline-block size-2 shrink-0 rounded-full ${current ? 'bg-[#bd6d20]' : 'bg-[#208355]'}`}
          />
          {current
            ? `車の予約あり（使用中）${name(current) ? `　${name(current)}` : ''}`
            : car.kind === 'checking'
              ? '車の状況を確かめています'
              : car.kind === 'error'
                ? `車の状況を確かめられません${car.lastAt ? `（最後の確認 ${hhmm(Math.floor(car.lastAt / 1000))}）` : ''}`
                : '車は空いています'}
        </p>
        {(car.kind === 'ok' || current) && (
          <div className="flex flex-col gap-0.5">
            {current ? (
              <>
                <span className={`text-sm ${night ? 'text-[#d6d9e0]' : 'text-ink/65'}`}>
                  戻りの予定
                </span>
                <b className="text-[1.1rem] tracking-wide">
                  {hhmm(current.startAt)} – {hhmm(current.endAt)}
                </b>
              </>
            ) : next ? (
              <>
                <span className={`text-sm ${night ? 'text-[#d6d9e0]' : 'text-ink/65'}`}>
                  次の使用　{name(next)}
                </span>
                <b className="text-[1.1rem] tracking-wide">
                  {hhmm(next.startAt)} – {hhmm(next.endAt)}
                </b>
              </>
            ) : (
              <span className={`text-sm ${night ? 'text-[#d6d9e0]' : 'text-ink/65'}`}>
                今日は車の予約はありません。
              </span>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
