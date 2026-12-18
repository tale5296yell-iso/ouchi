/** カードの小さな挿絵。名前・残数はボタン内の文字でも伝える。 */
const pictures = {
  garbage: (
    <>
      <path fill="#79b59c" d="M34 7h8v8q5 2 5 8v17q0 3-3 3H32q-3 0-3-3V23q0-6 5-8Z" />
      <path fill="#418473" d="M33 5h10v5H33zM30 24h16v10H30z" />
      <path fill="#b9e6c8" d="M34 18q-3 2-3 5h3l2-5Z" />
      <path fill="#efcf95" d="M6 27h29v17H6z" />
      <path fill="#c78c57" d="M6 32h29v2H6zm0 7h29v2H6z" />
      <path fill="#fbecd1" d="m4 27 22-9 13 6-4 5H6Z" />
      <path
        fill="none"
        stroke="#876340"
        strokeWidth="2"
        d="M17 44V28l11-8M17 28q-12-5-9-9 5-4 9 9 1-12 6-9 3 4-6 9"
      />
    </>
  ),
  bag: (
    <g transform="rotate(-9 26 26)">
      <rect fill="#8875ac" x="9" y="8" width="30" height="37" rx="4" />
      <rect fill="#fff6df" x="12" y="11" width="24" height="30" rx="2" />
      <rect fill="#cc9750" x="17" y="5" width="15" height="8" rx="3" />
      <path fill="none" stroke="#548a78" strokeWidth="2.3" d="m15 20 2 2 4-5m-6 12 2 2 4-5" />
      <path fill="none" stroke="#b2a18c" strokeWidth="2" d="M24 21h7m-7 9h4M16 36h9" />
      <path fill="#f8bd56" d="m29 37 13-20 5 3-13 20-6 4Z" />
      <path fill="#d86650" d="m42 17 2-3q4-2 5 3l-2 3Z" />
      <path fill="#60473c" d="m28 44 1-7 5 3Z" />
    </g>
  ),
  stock: (
    <>
      <path fill="none" stroke="#47799b" strokeWidth="3.5" d="M19 16V6H9" />
      <path fill="#5e98b3" d="M14 10h10v5q7 2 7 9v16q0 4-5 4H12q-5 0-5-4V24q0-7 7-9Z" />
      <path fill="#b3deed" d="M10 22q1-6 8-5v4Zm0 2h18v12H10Z" />
      <path fill="#45829a" d="M19 25q-8 9 0 9t0-9Z" />
      <rect fill="#e79c6b" x="26" y="29" width="21" height="15" rx="6" />
      <rect fill="#ffd5ac" x="26" y="29" width="21" height="11" rx="5.5" />
      <path stroke="#fff1d8" strokeWidth="2.4" d="M31 32h9" />
      <g stroke="#71b3ca" strokeWidth="1.3" fill="#e5f9ff">
        <circle cx="38" cy="21" r="4.2" />
        <circle cx="33" cy="11" r="2.5" />
        <circle cx="45" cy="13" r="1.8" />
      </g>
    </>
  ),
  shopping: (
    <>
      <g transform="rotate(-22 15 22)">
        <rect x="9" y="5" width="11" height="29" rx="5.5" fill="#d48942" />
        <path d="m10 13 6-2m-6 8 6-2" stroke="#ffe0a0" strokeWidth="2" />
      </g>
      <circle cx="24" cy="21" r="8" fill="#d66249" />
      <path fill="#548b58" d="M24 15q-1-8 6-7-1 5-6 7m13 11Q25 9 36 12q4-12 7-3 11 0-6 17" />
      <path fill="#d6943e" d="M5 23h42l-5 18q-1 3-4 3H14q-3 0-4-3Z" />
      <path fill="#f8c663" d="M5 23h42l-4 12H9Z" />
      <path fill="none" stroke="#af6f37" strokeWidth="2.6" d="M16 30l1 8m8-8v8m9-8-1 8M5 25h42" />
      <path fill="none" stroke="#86603a" strokeWidth="2.8" d="M14 25q10-22 22 0" />
    </>
  ),
}

export type LifePicture = keyof typeof pictures

export function LifeArt({ picture }: { picture: LifePicture }) {
  return (
    <svg viewBox="0 0 52 50" width="46" height="44" aria-hidden strokeLinecap="round">
      <ellipse cx="26" cy="44" rx="21" ry="3" fill="currentColor" opacity=".16" />
      {pictures[picture]}
    </svg>
  )
}
