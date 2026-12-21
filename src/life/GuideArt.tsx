import { LifeArt } from './LifeArt'

const gear =
  'M22 3h8l1 5 3 2 5-4 5 6-3 5 1 3 5 1v7l-5 1-1 3 3 5-5 5-5-3-3 1-1 5h-8l-1-5-3-1-5 3-5-5 3-5-1-3-5-1v-7l5-1 1-3-3-5 5-6 5 4 3-2Z'

/** 小さい表示でも輪郭で見分けられるよう、各画面に一つずつ目印を置く。 */
const pictures = {
  home: (
    <>
      <rect x="33" y="6" width="7" height="13" rx="1" fill="#b96146" />
      <path d="M8 21 26 8l18 13v19q0 3-3 3H11q-3 0-3-3Z" fill="#dfac71" />
      <path d="M8 21 26 8l15 12v19H8Z" fill="#ffe6af" />
      <path d="m5 23 21-17 21 17" stroke="#266252" strokeWidth="6" fill="none" />
      <path d="m5 21 21-17 21 17" stroke="#50ae81" strokeWidth="5" fill="none" />
      <path d="M34 43H23V30a5.5 5.5 0 0 1 11 0Z" fill="#a6583a" />
      <circle cx="31" cy="35" r="1.4" fill="#ffdb76" />
      <rect
        x="12"
        y="25"
        width="8"
        height="9"
        rx="1"
        fill="#7bc1cb"
        stroke="#b88157"
        strokeWidth="1.6"
      />
      <path d="M4 43q-3-8 4-7 5-7 8 1 7-1 4 6Z" fill="#78ad61" />
      <path d="M37 43q-1-7 4-6 5-7 7 1l-1 5Z" fill="#47826a" />
      <circle cx="12" cy="37" r="2" fill="#fff8da" />
    </>
  ),
  schedule: (
    <g transform="rotate(5 26 25)">
      <rect x="5" y="7" width="42" height="37" rx="6" fill="#366596" />
      <rect x="6" y="7" width="40" height="34" rx="5" fill="#fff8eb" />
      <path d="M5 19v-6q0-6 6-6h30q6 0 6 6v6Z" fill="#69a9da" />
      <path d="M15 5v7M37 5v7" stroke="#35587c" strokeWidth="4" />
      <path d="M14 4v5M36 4v5" stroke="#bbe5fc" strokeWidth="1.6" />
      <path d="M13 25h3m6 0h3m6 0h3M13 33h3m6 0h3" stroke="#8baaba" strokeWidth="3.6" />
      <circle cx="39" cy="35" r="9" fill="#dd6549" />
      <path d="m35 35 3 3 5-6" stroke="#fffaef" strokeWidth="2.6" fill="none" />
    </g>
  ),
  todo: (
    <g transform="rotate(-7 26 25)">
      <rect x="7" y="7" width="34" height="37" rx="5" fill="#b7623b" />
      <rect x="7" y="6" width="34" height="36" rx="5" fill="#ef9958" />
      <rect x="10" y="10" width="28" height="29" rx="2" fill="#fff7e3" />
      <rect x="16" y="4" width="16" height="9" rx="3" fill="#ab552f" />
      <path d="M20 7h8" stroke="#ffbc78" strokeWidth="2" />
      <path
        d="m13 20 2.5 2.5 4-5m-6.5 11 2.5 2.5 4-5"
        stroke="#4d9072"
        strokeWidth="2.5"
        fill="none"
      />
      <path d="M24 20h9m-9 8h6" stroke="#c6ad91" strokeWidth="2.5" />
      <g transform="rotate(38 39 31)">
        <path d="M36 20h7v18l-3.5 7-3.5-7Z" fill="#ffc751" />
        <path d="M36 22h7v-4q-3.5-4-7 0Z" fill="#dc594b" />
        <path d="M36 38h7l-3.5 7Z" fill="#6d4944" />
        <path d="M38 25v10" stroke="#fff2ad" strokeWidth="2" />
      </g>
    </g>
  ),
  kondate: (
    <>
      <path d="M12 13Q5 8 12 4m28 9q-5-3 0-8" stroke="#b19273" strokeWidth="2.5" fill="none" />
      <path d="M11 25H5q-4 0-1 5l8 2m29-7h6q4 0 1 5l-8 2" fill="#824a37" />
      <path d="M7 21h38l-2 13q-1 9-12 9H21q-11 0-12-9Z" fill="#b74c35" />
      <path d="M7 21h36q2 17-13 18H18q-9 0-10-10Z" fill="#e96d44" />
      <path d="m13 26 1 5" stroke="#ffc594" strokeWidth="3" />
      <rect x="20" y="7" width="12" height="7" rx="3" fill="#844630" />
      <path d="M6 21q5-10 20-10t20 10Z" fill="#ffae46" />
      <path d="M16 17q4-3 10-3" stroke="#ffedaa" strokeWidth="2.4" fill="none" />
      <path d="M6 21h40" stroke="#a54934" strokeWidth="3" />
    </>
  ),
  life: (
    <>
      <path d="M20 10q0-12 12-4v4" stroke="#7960a5" strokeWidth="4" fill="none" />
      <rect x="4" y="24" width="44" height="18" rx="5" fill="#7960a5" />
      <path d="M9 23q0-16 17-16t17 16v15q0 6-7 6H16q-7 0-7-6Z" fill="#9075bc" />
      <path d="M9 23q0-16 17-16t17 16q-17 6-34 0Z" fill="#bd9de3" />
      <path d="M14 16q2-5 9-5" stroke="#ead1ff" strokeWidth="2" fill="none" />
      <rect x="14" y="28" width="24" height="13" rx="4" fill="#d7bff0" />
      <path d="M16 32h20" stroke="#745492" strokeWidth="2" />
      <path d="M31 32v4" stroke="#ffbd59" strokeWidth="3" />
      <path d="M26 14l6 5-6 5-6-5Z" fill="#ffdb84" />
    </>
  ),
  items: (
    <g transform="translate(1 1) scale(1.09)">
      <LifeArt picture="stock" />
    </g>
  ),
  settings: (
    <g transform="rotate(12 26 24)">
      <path fill="#526589" stroke="#526589" strokeWidth="2.5" d={gear} transform="translate(0 2)" />
      <path fill="#8da7c7" stroke="#8da7c7" strokeWidth="2.5" d={gear} />
      <circle cx="26" cy="24" r="11" fill="#50678a" />
      <circle cx="26" cy="25" r="8" fill="#fff1c7" />
      <circle cx="26" cy="25" r="5" fill="#efb852" />
      <path d="M15 20q2-6 8-8" stroke="#d5e7fb" strokeWidth="2.2" fill="none" />
    </g>
  ),
  start: (
    <>
      <path
        d="M4 13q11-3 22 4 12-7 22-4v29q-11-2-22 2-12-4-22-2Z"
        fill="#367969"
        stroke="#367969"
        strokeWidth="2"
      />
      <path d="M7 9q10-2 19 5v26Q17 35 7 36Z" fill="#fae0ad" stroke="#cda36d" strokeWidth="1.4" />
      <path d="M45 9q-10-2-19 5v26q9-5 19-4Z" fill="#fff2ce" stroke="#cda36d" strokeWidth="1.4" />
      <path
        d="M12 17q4 0 9 2m-9 4q4 0 9 2m-9 4q4 0 7 1m13-6 8-2m-8 8 6-2"
        stroke="#bc9459"
        strokeWidth="2"
        fill="none"
      />
      <path d="M33 7q3-4 7-3v14l-3.5-3L33 19Z" fill="#df6045" />
    </>
  ),
}

export function GuideArt({ id }: { id: string }) {
  return (
    <svg
      width="42"
      height="40"
      viewBox="0 0 52 50"
      aria-hidden="true"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {id !== 'items' && (
        <ellipse cx="26" cy="44" rx="21" ry="3.5" fill="currentColor" opacity=".13" />
      )}
      {Object.hasOwn(pictures, id) && pictures[id as keyof typeof pictures]}
    </svg>
  )
}
