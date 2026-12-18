/** 月見出しの春景色。親の山と草地の間に、月ごとのモチーフを重ねる。 */
function Plum({ at, color }: { at: string; color: string }) {
  return (
    <g transform={at}>
      <path
        fill={color}
        d="M-3-4a3.2 3.2 0 1 1 6 0c5-2 7 5 2 6 4 4-2 8-5 4-3 4-9 0-5-4-5-1-3-8 2-6Z"
      />
      <path
        stroke="#fff3c0"
        strokeWidth="1.1"
        strokeLinecap="round"
        d="M0 0v-3m0 3 3-1M0 0l2 3M0 0l-2 3M0 0l-3-1"
      />
      <circle r="1.6" fill="#efaf3e" />
    </g>
  )
}

function PlumBranch() {
  return (
    <g>
      <path
        fill="#774633"
        d="M24 70Q53 57 68 45L86 22l13-10-10 12-14 22 19-4 26 8 25-1 26-16-23 19-29 2-26-8-18 5-32 20Z"
      />
      <path
        fill="none"
        stroke="#91593a"
        strokeWidth="2"
        d="m63 51-4-23-11-14m10 14 9-14m10 27 8-9 13-2m46 20 18-1 13 5"
      />
      <Plum at="translate(58 23)" color="#e46378" />
      <Plum at="translate(69 37) scale(.85)" color="#ffafbc" />
      <Plum at="translate(86 30) scale(.8)" color="#f36b88" />
      <Plum at="translate(79 17) scale(1.05)" color="#ff94a9" />
      <Plum at="translate(95 12) scale(.59)" color="#db4867" />
      <Plum at="translate(157 44)" color="#fa8399" />
      <Plum at="translate(166 52) scale(.8)" color="#ffc4ce" />
      <Plum at="translate(91 47)" color="#e04b6b" />
      <Plum at="translate(77 53) scale(.75)" color="#ff9eb6" />
      <path fill="#61712e" d="m125 34 27 6-1 4-27-3Z" />
      <path
        fill="none"
        stroke="#70492a"
        strokeWidth="1.8"
        strokeLinecap="round"
        d="m115 44-2 6h-3m13-6-2 8h-3"
      />
      <path fill="#969f36" d="M100 30q-1-12 11-12 7 0 11 7 13 3 18 15-17 12-30 4-7-4-10-14Z" />
      <path fill="#fff6d6" d="M101 30q10-2 17 5l12 10q-21 8-29-15Z" />
      <path fill="#ecd54d" d="M101 30q10 1 13 7l-6 3Z" />
      <path fill="#6b8228" d="M115 33c3-9 16-1 26 7-9 3-28 2-26-7Z" />
      <path
        fill="none"
        stroke="#a9ba52"
        strokeWidth="1.6"
        strokeLinecap="round"
        d="m121 32 10 4m-12 0 9 3"
      />
      <path fill="#48372f" d="m101 26-10 2 10 3Z" />
      <circle cx="107" cy="26.5" r="4.1" fill="#fffef5" />
      <circle cx="107" cy="26.5" r="2.5" fill="#292c20" />
      <circle cx="106.4" cy="25.7" r=".85" fill="white" />
      <path
        fill="#f38b9e"
        d="M133 12q4-4 7-1-3 5-7 1M64 60q6-4 7 0-4 5-7 0m82-32q-1-5 4-5 1 4-4 5Z"
      />
    </g>
  )
}

function CherryTree({ at }: { at: string }) {
  return (
    <g transform={at}>
      <path fill="#82544e" d="M-4 0Q1-12-3-23l-14-11 15 7-3-13 7 15 14-11L3-19Q0-9 5 0Z" />
      <path
        fill="#e987a2"
        d="M-21-26q-12-11 2-17 1-12 11-11 6-12 18-3 14-3 14 9 15 4 9 16-3 6-10 5-5 11-15 4-10 6-14 0-13 7-15-3Z"
      />
      <path
        fill="#ffb4c6"
        d="M-24-33q-8-6 2-12-2-9 12-10 5-12 18-5 14-4 16 10 10 3 8 12-2 7-10 5-8 8-14 0-12 10-18 0-7 6-14 0Z"
      />
      <path
        fill="#ffe2e6"
        d="M-20-41q0-10 9-10 5-13 14-8 11-4 15 8 6-1 7 7-8 5-14 0-8 7-13 1-10-5-18 2Z"
      />
      <path
        fill="#ffd3de"
        d="M-19-31c-3-5 5-8 6-3 3 4-4 9-6 3m34-7q6-7 8 1-4 6-8-1m-10 9q2-4 5 0-1 5-5 0Z"
      />
    </g>
  )
}

function CherryWalk() {
  return (
    <g>
      <path fill="#f3dcaf" d="M105 57h13c-7 3 7 7 35 14H88c15-6 10-9 17-14Z" />
      <path fill="#7fb273" d="M26 65q29-32 79-9L94 65Zm94-8q46-26 91 5l-70 4Z" />
      <CherryTree at="translate(99 56) scale(.37)" />
      <CherryTree at="translate(126 57) scale(-.45 .45)" />
      <CherryTree at="translate(87 59) scale(.61)" />
      <CherryTree at="translate(141 60) scale(-.67 .67)" />
      <CherryTree at="translate(69 65) scale(.92)" />
      <CherryTree at="translate(159 65) scale(-.95 .95)" />
      <path
        fill="#ef7194"
        d="M112 22q5-5 7-2-3 5-7 2m-4 15q-5-2-4-6 5 0 4 6m10 3q-4-3-5 1 3 3 5-1m-5 11q-4 0-3-3 5-1 3 3m-14 11q5-5 8-1-5 4-8 1m18 1q4-3 7 1-5 2-7-1Z"
      />
      <path
        fill="#fff0ed"
        d="M76 45q8 0 5 5-6-1-5-5m59-7q3-4 6-1-3 4-6 1m-46 21q5-3 6 0-5 4-6 0m41-5q3-4 6-1-2 5-6 1Z"
      />
    </g>
  )
}

function Carp({ at, color }: { at: string; color: string }) {
  return (
    <g transform={at}>
      <path fill={color} d="M0-7C20-11 35 0 48-1l12-5-5 8 4 8-13-5C26 7 19 11 0 7Q-3 0 0-7Z" />
      <path fill="#fffada" opacity=".42" d="M1 5C14 8 29 3 46 4 29 6 18 11 1 7Z" />
      <path
        fill="none"
        stroke="#fff4d8"
        strokeWidth="1.4"
        strokeLinecap="round"
        d="M0-6Q-2 0 0 6m13-13q4 7 0 14m6-12q6 3 0 6m0 0q6 3 0 6m7-11q6 3 0 6m0 0q6 3 0 4m7-8q5 3 0 5m6-4q4 2 0 4"
      />
      <circle cx="7" cy="-1" r="4.2" fill="#fff8e5" />
      <circle cx="6.5" cy="-1" r="2.5" fill="#20383c" />
      <circle cx="6" cy="-2" r=".9" fill="white" />
    </g>
  )
}

function CarpStreamers() {
  return (
    <g>
      <path
        fill="#68a86e"
        d="M25 67V44q17-17 31 0 15-5 16 11 12-3 16 12Zm105 1q-1-11 12-13-2-12 11-12 3-14 18-8 11-9 24 4v29Z"
      />
      <path
        fill="#a4c953"
        d="M31 67q21-29 40-7 14-8 23 5l29 1q4-12 20-7 3-10 16-6 3-9 17-8 27 1 32 22Z"
      />
      <path stroke="#956941" strokeWidth="2.4" d="M81 8v61" />
      <circle cx="81" cy="7" r="4.5" fill="#eba938" />
      <circle cx="80" cy="6" r="1.7" fill="#ffea8c" />
      <path fill="none" stroke="#926749" d="m91 15-10 8 10 6m0 3-10 7 10 6m0 3-10 6 10 4" />
      <Carp at="translate(91 22) rotate(-5)" color="#305677" />
      <Carp at="translate(91 39) scale(.85)" color="#d94d41" />
      <Carp at="translate(91 53) scale(.65)" color="#248fb0" />
      <path
        fill="#fbd35c"
        d="M60 55q5 4 0 5-5-2 0-5m11 4q5 3 0 5-5-2 0-5m78 0q5 4 0 5-5-2 0-5m9-5q5 4 0 5-5-2 0-5Z"
      />
    </g>
  )
}

export function SpringScene({ month }: { month: number }) {
  if (month === 3) return <PlumBranch />
  if (month === 4) return <CherryWalk />
  return <CarpStreamers />
}
