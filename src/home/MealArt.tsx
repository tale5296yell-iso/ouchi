import { useId } from 'react'

/** 献立を決める入口。料理が決まった後は各料理の表示に譲る。 */
export function MealArt() {
  const id = useId()
  return (
    <svg className="meal-pot" viewBox="0 0 140 104" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-body`} x2=".93" y2=".15">
          <stop stopColor="#bb4e20" />
          <stop offset=".16" stopColor="#f28635" />
          <stop offset=".37" stopColor="#ffaf58" />
          <stop offset=".78" stopColor="#ee692b" />
          <stop offset="1" stopColor="#ac4223" />
        </linearGradient>
        <linearGradient id={`${id}-lid`} x2=".13" y2="1">
          <stop stopColor="#ffe6a3" />
          <stop offset=".55" stopColor="#ffab49" />
          <stop offset="1" stopColor="#eb6d2c" />
        </linearGradient>
        <linearGradient id={`${id}-tomato`} x2=".5" y2="1">
          <stop stopColor="#ff9563" />
          <stop offset="1" stopColor="#cc3623" />
        </linearGradient>
        <pattern id={`${id}-cloth`} width="12" height="12" patternUnits="userSpaceOnUse">
          <rect width="12" height="12" fill="#f6e6bc" />
          <path d="M0 3h12M3 0v12" stroke="#659b86" opacity=".54" strokeWidth="6" />
        </pattern>
      </defs>
      <ellipse cx="70" cy="85" rx="63" ry="9" fill="#683410" opacity=".18" />
      <path d="M13 77 78 62l49 21-63 16Z" fill="#578875" />
      <path d="M13 75 78 60l49 21-63 16Z" fill={`url(#${id}-cloth)`} />
      <ellipse cx="71" cy="78" rx="45" ry="10" opacity=".23" fill="#462311" />
      <g fill="none" strokeLinecap="round">
        <path
          d="M27 58H17c-6 0-8-11-3-11h15m76 10h14c6 0 9-10 4-10h-14"
          stroke="#b74825"
          strokeWidth="6"
        />
        <path d="M11 48q0-2 5-2h10m86 0h10" stroke="#ffbf6a" strokeWidth="3" />
        <path
          d="M52 24C44 17 57 13 51 5M71 18c-6-5 5-9 1-15M87 23q-4-4 1-10"
          stroke="currentColor"
          opacity=".72"
          strokeWidth="3"
        />
      </g>
      <path d="M25 43q2 30 7 34c11 11 64 11 73-1q5-6 6-33Z" fill={`url(#${id}-body)`} />
      <path d="M30 70q7 12 39 12t39-13q-2 18-39 18T30 70" fill="#9a3921" opacity=".4" />
      <path
        d="M36 57l2 10m6-9 1 6"
        stroke="#ffe2a0"
        strokeWidth="3"
        opacity=".63"
        strokeLinecap="round"
      />
      <ellipse cx="68" cy="43" rx="44" ry="11" fill="#9b4228" />
      <ellipse cx="68" cy="41" rx="45" ry="11" fill="#ee7f34" />
      <path d="M25 41q1-8 9-8c12-16 57-16 68 0q9 0 10 8-3 9-44 9T25 41" fill={`url(#${id}-lid)`} />
      <ellipse cx="68" cy="34" rx="31" ry="7" fill="none" stroke="#d97d29" strokeWidth="1.6" />
      <ellipse cx="68" cy="32" rx="30" ry="6" fill="none" stroke="#fff5c3" opacity=".7" />
      <ellipse cx="68" cy="30" rx="13" ry="3.5" fill="#9e5328" />
      <rect x="60" y="21" width="16" height="10" rx="4" fill="#573329" />
      <ellipse cx="68" cy="21" rx="12" ry="5.5" fill="#4f3328" />
      <ellipse cx="67" cy="19" rx="10" ry="3.5" fill="#90634d" />
      <path
        d="M61 19q4-3 10-1M29 40q9 6 42 6"
        fill="none"
        stroke="#fff3bc"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <g transform="translate(109 77)">
        <path d="M-4-4q-16-11-6-23Q1-25 1-12Q0-31 11-30T12-9Q25-26 29-16T8 0" fill="#6caa57" />
        <path d="M6-6l4-19M10-8l13-8" stroke="#c6db7d" strokeWidth="2" />
        <circle cx="7" cy="2" r="10" fill={`url(#${id}-tomato)`} />
        <circle cx="-9" cy="5" r="11" fill={`url(#${id}-tomato)`} />
        <path
          d="M-9-6l-7-1 5 4-2 4 5-3 6 2-3-5 3-4-6 2-2-4ZM7-7l-5-4 2 6-4 2 7-1 6 3-3-5 4-3-5 1-2-5Z"
          fill="#387d4e"
        />
        <ellipse cx="-16" cy="4" rx="2" ry="3" fill="#ffccc0" />
      </g>
    </svg>
  )
}
