import { memo, useId } from 'react'
import { AutumnScene } from './AutumnScene'
import { SpringScene } from './SpringScene'
import { SummerScene } from './SummerScene'
import { WinterScene } from './WinterScene'

/** 開いた月の空、地平線、山、地面の色。時計や現在地には依存しない。 */
const colors = [
  ['#ffab83', '#ffeabe', '#d38169', '#fff8e7'],
  ['#68a5d0', '#e8f4ff', '#658cac', '#f6fcff'],
  ['#9fd6e6', '#fff5df', '#78aba2', '#d3df91'],
  ['#92ceed', '#fff4e3', '#92afaa', '#cfe497'],
  ['#70c4ef', '#ebfff6', '#539e96', '#a5d472'],
  ['#8fadc6', '#d7ebe9', '#547f87', '#65a691'],
  ['#172957', '#7876b3', '#293362', '#214b53'],
  ['#48b6e7', '#d9faff', '#338b9e', '#7abb5e'],
  ['#243963', '#aa91b9', '#3d4263', '#746653'],
  ['#685886', '#ffbf8a', '#65536c', '#594145'],
  ['#ffddab', '#fff3ca', '#c26d3b', '#e8a144'],
  ['#173766', '#80afda', '#295777', '#deedfa'],
]

/** 日付を選ぶたびに細かな絵を描き直さない。 */
export const MonthLandscape = memo(function MonthLandscape({ month }: { month: number }) {
  const id = useId()
  const [sky, horizon, peaks, earth] = colors[month - 1]
  const Scene =
    month === 12 || month <= 2
      ? WinterScene
      : month <= 5
        ? SpringScene
        : month <= 8
          ? SummerScene
          : AutumnScene
  return (
    <svg
      key={month}
      className="month-view"
      data-month={month}
      aria-hidden="true"
      viewBox="0 0 220 76"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={id} x2="0%" y2="100%">
          <stop stopColor={sky} />
          <stop offset=".82" stopColor={horizon} />
        </linearGradient>
      </defs>
      <path fill={`url(#${id})`} d="M0 0h220v76H0z" />
      <path
        fill={peaks}
        opacity=".46"
        d="M0 47 13 41 26 45 49 32 68 45 87 37 118 50 138 41 152 47 179 30 200 41 220 22V76H0Z"
      />
      <path fill={peaks} opacity=".66" d="M0 43q33-7 77 9t86-4q31-15 57-3v31H0Z" />
      <path fill={earth} d="M0 60q29-9 95 0t125-7V76H0Z" />
      <Scene month={month} />
      <path fill={earth} opacity=".9" d="M0 58q40 11 91 10t74-4q33-4 55 1v11H0Z" />
      <path fill="var(--card)" opacity=".47" d="M0 65q38-5 99 5t121-6v12H0Z" />
      <path fill="var(--card)" d="M0 65q34 0 65 6t99 0q36-5 56 0v5H0Z" />
    </svg>
  )
})
