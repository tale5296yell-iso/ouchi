/** 風で先が垂れたススキの穂。根元を原点にする。 */
function Pampas({ transform }: { transform: string }) {
  return (
    <g transform={transform}>
      <path d="M0 0Q-1-33-16-41" fill="none" stroke="#ebc17a" strokeWidth="1.2" />
      <path fill="#f4ce87" d="M-8-33Q-15-49-33-39L-25-40L-30-37L-20-39L-23-37L-15-37L-17-35Z" />
      <path fill="#fff4cd" d="M-10-36Q-20-49-35-38Q-21-45-10-36Z" />
      <path fill="#c99051" d="M0 0Q-2-22-20-25Q-7-19 0 0M0 0Q1-19 8-26Q4-15 0 0" />
    </g>
  )
}

function MoonViewing() {
  return (
    <g>
      <g fill="#fff5c2">
        <circle cx="98" cy="25" r="30" opacity=".08" />
        <circle cx="98" cy="25" r="23" opacity=".16" />
        <circle cx="98" cy="25" r="17.5" fill="#ffd67e" />
        <circle cx="97" cy="24" r="16.5" />
        <path d="M57 8l1 4 3 1-3 1-1 4-1-4-3-1 3-1Zm71 4 1.3 4 3.7 1-3.7 1-1.3 4-1.3-4-3.7-1 3.7-1Z" />
        <circle cx="151" cy="9" r="1.2" />
        <circle cx="75" cy="8" r="1" />
        <circle cx="121" cy="28" r=".9" />
        <circle cx="168" cy="17" r="1" />
      </g>
      {/* 月のうさぎ */}
      <path
        fill="#f4ce7c"
        d="M90 32a2.3 2.3 0 1 1 1-4q1-4 6-5-1-2 1-3-7-7-4-8 2 0 6 7-2-8 0-8 2 0 2 8 5 1 4 5-1 2-5 2l4 3q1 2-1 2l-3-1 1 3q3 1 1 2H93q-3 0-3-3"
      />
      <circle cx="103" cy="22" r=".8" fill="#b98650" />
      <g fill="none" stroke="#fff1bf" strokeLinecap="round" opacity=".52">
        <path d="M37 32h37m8 0h9m15 6h26m10-8h28" strokeWidth="2" />
        <path d="M55 35h31m30 6h29m13-14h43" />
      </g>
      <Pampas transform="translate(73 68) scale(.92)" />
      <Pampas transform="translate(79 68) rotate(17) scale(.92 1.18)" />
      <Pampas transform="translate(83 69) scale(-.65 .7)" />
      <Pampas transform="translate(151 68) scale(-.87 1.06)" />
      <Pampas transform="translate(158 69) scale(-1.13 .72)" />
      {/* 三方にのせた月見団子 */}
      <ellipse cx="121" cy="65" rx="23" ry="2.6" fill="#322644" opacity=".36" />
      <path fill="#ce8346" d="M110 54h22v11h-22z" />
      <path fill="#f2b969" d="M110 56h17v9h-17z" />
      <circle cx="119" cy="60.5" r="2.8" fill="#924732" />
      <rect x="102" y="51" width="38" height="5" rx="1.5" fill="#bf6539" />
      <path fill="#ffda8f" d="M102 52h38v2h-38z" />
      <path fill="#fff1dc" d="M104 50h34l-8 8-7-6h-19z" />
      {[
        [111, 47],
        [121, 47],
        [131, 47],
        [116, 39],
        [126, 39],
        [121, 31],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="5.3" fill={y === 31 ? '#d98336' : '#ddbcaa'} />
          <circle cx={x - 0.5} cy={y - 1} r="4.5" fill={y === 31 ? '#ffcf57' : '#fff8e6'} />
          <ellipse cx={x - 1.7} cy={y - 2.5} rx="1.6" ry="1" fill="#fff" opacity=".76" />
        </g>
      ))}
    </g>
  )
}

function Halloween() {
  return (
    <g>
      <path fill="#ffe6a5" d="M156 6a10 10 0 1 0 8 15 10 10 0 0 1-8-15Z" />
      <g fill="#432e51">
        <path d="M66 24q2-6 9-3l1-3 2 2 2-2 1 3q5-4 10-2-4 1-4 5-5-2-8 4-4-5-8-2 0-3-5-2" />
        <path d="M102 12q4-2 7 1l1-2 1 2 2-1v2q4-1 6 2-5-1-5 2-4-1-5 2-1-5-4-4 1-3-3-4" />
      </g>
      <path
        fill="#ffda86"
        d="M66 34l1 3 3 1-3 1-1 3-1-3-3-1 3-1Zm63-28 1 3 3 1-3 1-1 3-1-3-3-1 3-1Zm31 26 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"
      />
      <ellipse cx="111" cy="64" rx="44" ry="3.3" fill="#492942" opacity=".4" />
      {/* 黒猫 */}
      <path
        d="M139 60C165 64 148 38 158 45"
        fill="none"
        stroke="#302338"
        strokeLinecap="round"
        strokeWidth="5.3"
      />
      <path fill="#302338" d="M121 61q-1-15 6-23h9q12 9 10 20 1 6-6 6h-21q-3-3 2-3" />
      <path fill="#4d354a" d="M136 59q-1-8 8-8-6-1-9 3zm-10-10 2 12h-2zm6 1 1 11h-2z" />
      <path
        fill="#302338"
        d="M116 31l-1-14q2-1 10 6 5-1 9 0l9-7 1 14c4 11-6 15-14 15s-18-5-14-14"
      />
      <path fill="#c66f7c" d="M118 26v-5l5 3zm19-2 4-4v6z" />
      <g fill="#ffd372">
        <ellipse cx="122.5" cy="33" rx="3.4" ry="3.9" />
        <ellipse cx="135" cy="33" rx="3.4" ry="3.9" />
      </g>
      <path stroke="#261b2b" strokeLinecap="round" strokeWidth="2.1" d="M121.8 31v4m12.5-4v4" />
      <path fill="#ffa09b" d="M127 37h3l-1.5 1.8z" />
      <path stroke="#cc9dab" strokeLinecap="round" d="M119 37l-7-1m7 3-6 2m26-4 8-2m-8 4 7 1" />
      <path fill="#c24955" d="M122 44q6-2 9 2 4-4 9-3v8l-9-3-9 3Z" />
      <circle cx="131" cy="47" r="2.5" fill="#ffbf50" />
      {/* かぼちゃのランタン */}
      <path fill="#4e5534" d="M91 35q4-6-1-11l6-2q4 6 1 13Z" />
      <path fill="#ce4d22" d="M94 32c24-8 31 12 23 25q-6 10-23 7C73 69 63 55 69 40q5-13 25-8" />
      <ellipse cx="81" cy="47" rx="12" ry="15.5" fill="#ee7729" />
      <ellipse cx="106" cy="47" rx="11.5" ry="15.5" fill="#e96923" />
      <ellipse cx="94" cy="48" rx="13" ry="17" fill="#ff8d2b" />
      <path
        fill="#ffc253"
        d="M71 45q1-11 13-11-8 2-13 11m12-4q3-9 12-8-7 2-12 8m18-7q7 0 11 6-6-4-11-6"
      />
      <path
        fill="#58283a"
        d="M77 46l7-8 5 9Zm22 1 4-9 8 7Zm-20 3 9 4 1 3 3-1v-2l9-1v2l3-1v-2l6-3q-13 23-31 1"
      />
      <path fill="#ffde68" d="M80 45l4-4 2 4Zm22 0 2-4 4 3ZM85 55q9 6 20-1-8 11-20 1" />
    </g>
  )
}

function MapleLeaf({ transform, color }: { transform: string; color: string }) {
  return (
    <g transform={transform}>
      <path fill={color} d="M0-10l2 6 5-4-2 6 5-1-5 5 3 2-7 1-1 1-1-1-7-1 3-2-5-5 5 1-2-6 5 4Z" />
      <path fill="none" stroke="#9c4625" strokeWidth="1" d="M1 10 0 3v-8m0 7 4-4M0 2l-4-4" />
    </g>
  )
}

function RedMaples() {
  return (
    <g>
      <path
        fill="#efae3b"
        d="M17 63Q26 44 38 49q1-10 15-9 8-10 19 4 10-9 16 2 17-8 24 9 7-8 13 1 9-12 22-3 12-21 26-9 24-15 47 12v10H17Z"
      />
      <path
        fill="#cd6139"
        d="M33 65q5-15 22-10 12-11 24 2 13-8 23 3 13-4 21 4 15-13 27-3 16-13 26-8 14-10 30 6l14 6v4H28Z"
      />
      <ellipse cx="89" cy="64" rx="25" ry="3" fill="#903926" opacity=".5" />
      <path
        fill="#733736"
        d="M74 65q13-5 11-25L68 25l7 1 11 9 1-17 6-1-2 23q8-3 11-17l3 2-1 8 13-6-2 5-13 5-11 9q0 14 8 19Z"
      />
      <path fill="#ab5540" d="M81 64q9-4 6-25 5 18-2 25Z" />
      <path
        fill="#b73830"
        d="M61 43q-15 0-8-10-6-9 8-11 5-14 18-12 15-11 27 1 14-3 15 10 14 1 6 11-13 7-26-1-4 6-13 2-4 7-12 4-2 8-15 6"
      />
      <path
        fill="#e4532d"
        d="M55 33q-8-8 8-12 4-12 16-11 16-12 27 1 13-3 15 10l-4 4-8-2-4 4-11-4-8 6-8-1-8 6-6-2-8 4Z"
      />
      <path fill="#f78930" d="M62 24q1-13 17-14 14-11 27 1l10 3-10 5-9-3-4 4-7-1-6 5-6-4-4 5Z" />
      <path fill="#ffc351" d="M74 15q13-14 27-8l5 4-11-1-4 4-8-2Z" />
      <path
        fill="none"
        stroke="#fff8d9"
        strokeWidth="1.5"
        strokeLinecap="round"
        d="M129 14q31 2 31 17t-23 13q-16-2-10-8 4-4 8 1m-25 10q28 12 70 0"
      />
      <MapleLeaf transform="translate(75 32) rotate(30) scale(.55)" color="#ff952e" />
      <MapleLeaf transform="translate(107 18) rotate(-25) scale(.52)" color="#cf3524" />
      <MapleLeaf transform="translate(140 16) rotate(35) scale(.89)" color="#d63d2e" />
      <MapleLeaf transform="translate(150 38) rotate(-46) scale(.72)" color="#ff901e" />
      <MapleLeaf transform="translate(121 43) rotate(-18) scale(.56)" color="#e55228" />
      <MapleLeaf transform="translate(113 61) rotate(57) scale(.53)" color="#ffbd38" />
      <MapleLeaf transform="translate(66 58) rotate(-32) scale(.59)" color="#d33521" />
    </g>
  )
}

export function AutumnScene({ month }: { month: number }) {
  if (month === 9) return <MoonViewing />
  if (month === 10) return <Halloween />
  return <RedMaples />
}
