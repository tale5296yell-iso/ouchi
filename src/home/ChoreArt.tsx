import { useId } from 'react'

export function RecyclingArt() {
  const id = useId()
  return (
    <svg viewBox="0 0 100 80" className="chore-art" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-bin`} x2=".85" y2="1">
          <stop stopColor="#a4efd2" />
          <stop offset=".54" stopColor="#5fcca9" />
          <stop offset="1" stopColor="#29977e" />
        </linearGradient>
        <linearGradient id={`${id}-glass`}>
          <stop stopColor="#548eaa" />
          <stop offset=".3" stopColor="#afe6ec" />
          <stop offset=".7" stopColor="#76bacc" />
          <stop offset="1" stopColor="#447f9a" />
        </linearGradient>
      </defs>
      <ellipse cx="50" cy="66" rx="46" ry="7" fill="#24544b" opacity=".15" />
      <ellipse cx="40" cy="64" rx="29" ry="4" fill="#153933" opacity=".16" />
      {/* 奥行きのあるふたと、正面のリサイクルマーク */}
      <path fill="#237a6b" d="M14 19h53l-4 38q-.3 4-4 5l-9 4H23Z" />
      <path fill={`url(#${id}-bin)`} d="M12 21h45l-3 39q-.5 6-6 6H23q-6 0-7-6Z" />
      <path fill="#196c5a" opacity=".35" d="M12 21h55l-.7 5-10 4H13Z" />
      <path fill="#318c73" d="M9 18l13-7h43q5 0 5 4v4q0 2-3 3l-10 4H12Z" />
      <path fill="#a4ebc9" d="M9 18q0-2 3-3l10-5q2-1 5-1h36q4 0 6 4l-11 5Z" />
      <rect x="8" y="16" width="52" height="10" rx="3.5" fill={`url(#${id}-bin)`} />
      <path fill="#328b72" d="M29 14v-2q0-6 6-6h9q5 0 5 5v3h-4v-2q0-2-2-2h-8q-2 0-2 2v2Z" />
      <g fill="none" stroke="#e1fff0" strokeLinecap="round">
        <path strokeWidth="1.7" d="M11 20q0-2 3-2h17m-14 14 1 12" />
        <path d="M31 12q0-5 5-5h7m-23 53q.5 3 4 3h8" />
      </g>
      <g transform="translate(35 45)" fill="#f4fff1">
        {[0, 120, 240].map((angle) => (
          <path
            key={angle}
            transform={`rotate(${angle})`}
            d="M9 0l3 5.2q2 3.4-2 3.4H2v3L-4 6.6 2 1.9v2.9h5L5.6 2Z"
          />
        ))}
      </g>
      {/* びんと、ひもで十字に束ねた古紙 */}
      <path
        fill={`url(#${id}-glass)`}
        d="M70 28h8v8c0 5 5 4 5 11v15q0 4-4 4H69q-4 0-4-4V47c0-7 5-6 5-11Z"
      />
      <rect x="69" y="26" width="10" height="5" rx="2" fill="#5296ab" />
      <path fill="#d99a48" d="M84 38h7v7c0 4 4 3 4 9v8q0 4-4 4h-7q-4 0-4-4v-8c0-6 4-5 4-9Z" />
      <rect x="83" y="36" width="9" height="5" rx="2" fill="#a96838" />
      <path
        fill="none"
        stroke="#fff8dc"
        strokeWidth="1.7"
        strokeLinecap="round"
        d="M72 33v4q0 2-2 4m16 2v2q0 3-2 5"
      />
      <path fill="#b9b4ac" d="M44 56 57 50l31 4v12l-11 7-33-4Z" />
      <path fill="#f3ece0" d="M44 56l33 4v13l-33-4Z" />
      <path fill="#fffaf0" stroke="#ded8c8" d="m44 56 11-7 33 4-11 7Z" />
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path stroke="#b6b5af" strokeWidth="1.4" d="m44 60 33 4 11-7m-43 8 32 4 11-7" />
        <path stroke="#c08345" strokeWidth="2.4" d="M50 52.5l33 4V69M60 71V58l11-7" />
      </g>
    </svg>
  )
}

export function BackpackArt() {
  const id = useId()
  return (
    <svg viewBox="0 0 100 80" className="chore-art" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-canvas`} cx=".32" cy=".23" r=".85">
          <stop stopColor="#ffcf79" />
          <stop offset=".58" stopColor="#f59a44" />
          <stop offset="1" stopColor="#c8602c" />
        </radialGradient>
        <linearGradient id={`${id}-pocket`} x2=".2" y2="1">
          <stop stopColor="#ffdc90" />
          <stop offset=".25" stopColor="#ffb355" />
          <stop offset="1" stopColor="#e37b32" />
        </linearGradient>
      </defs>
      <ellipse cx="52" cy="70" rx="41" ry="6" fill="#653d26" opacity=".14" />
      <ellipse cx="50" cy="69" rx="30" ry="4" fill="#3c261e" opacity=".17" />
      {/* 持ち手と肩ひも */}
      <g fill="none" strokeLinecap="round">
        <path
          stroke="#884328"
          strokeWidth="6"
          d="M41 16C40 2 60 2 59 16M28 24C9 29 8 64 26 63M68 21c16 1 20 25 13 35"
        />
        <path
          stroke="#d67b3d"
          strokeWidth="2"
          d="M40 14C40 2 58 2 58 13M24 24Q11 33 13 49m60-28q8 3 10 15"
        />
      </g>
      <path
        fill="#ad532a"
        d="M20 58C19 25 25 11 50 11c23 0 29 16 29 45q0 14-14 14H34Q20 70 20 58Z"
      />
      <path fill="#dc7531" d="M40 12C72 6 78 27 77 53L57 64Z" />
      <path
        fill={`url(#${id}-canvas)`}
        d="M18 53c0-26 7-41 26-41s26 16 26 43q0 16-13 16H31Q18 71 18 53Z"
      />
      <path
        fill="none"
        stroke="#9e4626"
        strokeWidth="2"
        strokeLinecap="round"
        d="M20 35C28 1 68 5 69 43"
      />
      <path
        fill="none"
        stroke="#ffe3a1"
        strokeWidth="2"
        strokeLinecap="round"
        d="M23 34q4-14 17-16m-19 23v4"
      />
      {/* 革のワッペン */}
      <rect
        x="36"
        y="23"
        width="14"
        height="14"
        rx="4"
        transform="rotate(45 43 30)"
        fill="#a65630"
      />
      <path stroke="#ffdfa0" strokeWidth="2" strokeLinecap="round" d="M41 28v4m4-4v4" />
      {/* サイドポケットの水筒 */}
      <g transform="rotate(7 76 60)">
        <rect x="69" y="31" width="14" height="31" rx="5" fill="#66babc" />
        <rect x="70" y="27" width="12" height="8" rx="3" fill="#31747e" />
        <path stroke="#aeede3" strokeWidth="2" strokeLinecap="round" d="M73 37v8m0-15h3" />
        <path fill={`url(#${id}-pocket)`} d="M66 46q9 3 19 0v11q0 10-9 10H65Z" />
        <path fill="none" stroke="#a4542a" strokeWidth="2" d="M66 49q9 3 19 0" />
      </g>
      {/* ふっくらした前ポケットと星のチャーム */}
      <rect x="22" y="42" width="42" height="27" rx="10" fill="#a74e26" />
      <rect x="23" y="40" width="40" height="26" rx="9" fill={`url(#${id}-pocket)`} />
      <path fill="none" stroke="#ffe0a0" strokeDasharray="2 2" d="M26 54q0 9 8 9h18q8 0 8-9" />
      <path
        fill="none"
        stroke="#a14e26"
        strokeWidth="2.5"
        strokeLinecap="round"
        d="M27 50q15-3 32 0"
      />
      <path
        fill="none"
        stroke="#fff0bd"
        strokeWidth="2"
        strokeLinecap="round"
        d="M28 45q1-2 6-2h8m13 7v4M20 35l-4 9"
      />
      <path
        fill="#ffdf67"
        stroke="#ad632b"
        strokeLinejoin="round"
        strokeWidth="1.3"
        d="m16 40 2.3 4.4 4.8.9-3.5 3.5.6 5-4.5-2.4-4.6 2.1.9-5-3.4-3.7 5-.6Z"
      />
    </svg>
  )
}
