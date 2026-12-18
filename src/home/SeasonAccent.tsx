import { ymdOf } from '@/schedule/date'
import './season.css'

const leaves = {
  spring: ['#dc8390', '#f4a6ad', '#ffd4cf'],
  summer: ['#43856f', '#69a675', '#add77e'],
  autumn: ['#b8583c', '#df8043', '#f9bd58'],
}

/** 日本時間の月で庭木の装いだけを変える。天気・予定・家の状態には依存しない。 */
export function SeasonAccent({ now, night }: { now: number; night: boolean }) {
  const { m } = ymdOf(now)
  const season = m < 3 || m === 12 ? 'winter' : m < 6 ? 'spring' : m < 9 ? 'summer' : 'autumn'
  const palette = season === 'winter' ? null : leaves[season]
  return (
    <svg
      className={night ? 'season-garden is-night' : 'season-garden'}
      data-season={season}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 80 104"
    >
      <ellipse cx="45" cy="96" rx="32" ry="5" fill="#284944" opacity=".18" />
      <path d="M45 96l2-57h4l2 57z" fill="#916c50" />
      <g className="season-crown">
        {palette ? (
          <>
            <path
              fill={palette[0]}
              d="M17 52Q9 39 23 31Q22 17 36 17Q47 2 61 19Q76 17 75 37Q86 56 70 62Q62 74 43 67Q24 72 17 52Z"
            />
            <path
              fill={palette[1]}
              d="M17 52Q9 39 23 31Q22 17 36 17Q47 2 61 19Q74 22 66 40Q69 49 55 53Q44 64 33 56Q21 60 17 52Z"
            />
            <path fill={palette[2]} d="M23 31Q22 17 36 17Q47 2 61 19Q47 16 44 28Q34 26 31 36Z" />
            <path
              stroke="#89634a"
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
              d="M49 79V50m0 16L36 53m13 7 11-13"
            />
            {season === 'spring' && (
              <g fill="#fff2dd">
                <circle cx="35" cy="37" r="3" />
                <circle cx="42" cy="34" r="2" />
                <circle cx="59" cy="29" r="3" />
                <circle cx="28" cy="48" r="2" />
              </g>
            )}
          </>
        ) : (
          <>
            <path
              fill="#266152"
              d="M49 5L29 43l8-1-14 20 8-1-14 19q32 9 62 0L66 61l9 1-14-20 8 1Z"
            />
            <path
              fill="#3b8169"
              d="M49 5L29 43l8-1-14 20 8-1-14 19q11 2 26-1l11-19-9 1 12-20-9 1 8-24Z"
            />
            <path
              fill="#70a482"
              d="M49 5L29 43l11-3 12-27ZM37 42 23 62l12-5 8-14ZM31 61 17 80l12-5 9-13Z"
            />
          </>
        )}
      </g>
    </svg>
  )
}
