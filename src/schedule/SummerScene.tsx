/** 花びらの集合。奥から手前へ明度を変えて、手まりの丸みを出す。 */
const florets = [
  [-10, 3, 15],
  [0, 7, 50],
  [10, 4, 25],
  [-11, -5, 65],
  [9, -5, 12],
  [0, -10, 7],
  [-4, 0, 18],
  [5, -1, 55],
]

function Hydrangea({ pose, colors }: { pose: string; colors: string[] }) {
  return (
    <g transform={pose}>
      <ellipse cy="0" rx="15" ry="13" fill={colors[0]} />
      {florets.map(([x, y, angle], i) => (
        <g key={angle} transform={`translate(${x} ${y}) rotate(${angle})`}>
          <path
            fill={colors[1 + (i % 3)]}
            d="M0-1C-5-11-11-5-1 0C-11 5-5 11 0 1C5 11 11 5 1 0C11-5 5-11 0-1Z"
          />
          <circle r="1.1" fill="#fff1bd" />
        </g>
      ))}
    </g>
  )
}

function RainGarden() {
  return (
    <g>
      <path
        d="M35 14l-3 7m21 12-3 7M48 3l-2 4m23 8-3 6M82 3l-3 7m18-1-3 7m18-14-3 5m18 8-3 7m20-14-3 7m22 8-3 6m15-25-3 7m11 17-3 8m21 6-3 7"
        fill="none"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity=".86"
      />
      <path
        fill="#326b66"
        d="M51 66Q70 63 74 48Q73 36 64 30Q81 30 89 44Q90 23 111 16Q105 25 109 39Q122 27 140 30Q133 33 129 49Q149 32 164 42Q153 48 151 56Q168 50 188 63L173 67Z"
      />
      <Hydrangea
        pose="translate(82 44) rotate(-15) scale(.92)"
        colors={['#555eaa', '#877ace', '#cebcfa', '#a592ea']}
      />
      <Hydrangea
        pose="translate(135 43) rotate(14)"
        colors={['#965796', '#d284b7', '#efadd1', '#ffd1de']}
      />
      <path d="M43 61Q55 50 83 56Q95 47 101 53Q128 54 132 59Q162 50 178 67H51Z" fill="#388675" />
      <Hydrangea
        pose="translate(108 36) rotate(4) scale(1.28)"
        colors={['#325d99', '#5489d0', '#83bdf8', '#b5dbff']}
      />
      <path
        fill="#56a18a"
        d="M109 66Q112 49 142 48Q137 53 137 57L134 56Q129 66 109 66ZM102 66Q87 50 60 52L69 60L68 62Q83 68 102 66Z"
      />
      <path
        d="M64 53Q88 57 98 65M137 50L112 64M127 56L126 52M122 59L129 59M80 57L86 55"
        stroke="#aad5ac"
        strokeWidth="1.2"
        fill="none"
      />
      <g fill="#e2faff">
        <circle cx="76" cy="59" r="2.1" />
        <circle cx="132" cy="55" r="1.7" />
        <path d="M66 31Q60 39 65 39Q69 39 66 31M146 18Q140 27 145 27Q149 27 146 18" />
      </g>
    </g>
  )
}

function StarFestival() {
  return (
    <g>
      <path
        d="M18 63Q79 48 121 25T194 -7"
        stroke="#c5ddfc"
        opacity=".15"
        strokeWidth="14"
        fill="none"
      />
      <path
        d="M25 60Q79 47 126 24T189 -7"
        stroke="#e7f1ff"
        opacity=".7"
        strokeWidth="1.7"
        strokeDasharray=".4 6 .1 4 .5 2"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M147 7A10 10 0 1 0 156 21Q142 23 147 7Z" fill="#fff3bd" />
      <path
        d="M65 11l2 5 5 2-5 1-2 6-2-6-5-1 5-2ZM133 29l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM163 7l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"
        fill="#ffdf89"
      />
      <path
        d="M80 11h.1M128 5h.1M150 43h.1M59 35h.1M103 3h.1M162 31h.1M83 58h.1M182 17h.1M44 8h.1"
        stroke="#fffde1"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <path
        d="M87 70Q91 39 119 9M93 51Q92 37 78 26M101 34Q118 26 128 26M109 21L97 11M90 61Q109 44 123 44"
        stroke="#86bb73"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M90 50Q83 44 70 50Q77 52 90 50M95 45Q89 35 74 35Q82 41 95 45M108 31Q118 21 134 26Q123 30 108 31M105 50Q112 36 126 41Q119 46 105 50M111 19Q119 4 136 6Q128 14 111 19M107 19Q102 5 88 7Q95 14 107 19"
        fill="#56a677"
      />
      <path
        d="M110 18Q127 10 134 20Q122 20 110 18M89 37Q84 23 71 22Q76 33 89 37M113 28Q125 26 129 33Q120 34 113 28M102 51Q119 41 131 52Q117 51 102 51M91 60Q81 52 64 56Q75 62 91 60"
        fill="#a2d989"
      />
      <path d="M80 29l-3 8M100 14l-4 8M119 16l-3 6M114 46l-2 7" stroke="#f5e6b3" fill="none" />
      <g transform="translate(77 37) rotate(19)">
        <path d="M-4 0H4V16H-4Z" fill="#f48089" />
        <path d="M0 3V9M0 11V13" stroke="#ffdbbe" strokeWidth="1.3" />
      </g>
      <path d="M96 19l2 4 5 1-4 3 1 5-5-3-4 2 1-5-3-3 5-.5Z" fill="#ffd05f" />
      <g transform="translate(116 22) rotate(12)">
        <path d="M-4 0H4V17H-4Z" fill="#64d4db" />
        <path d="M0 3V5M0 7V14" stroke="#f7fffd" strokeWidth="1.3" />
      </g>
      <path d="M108 51l8 2-4 14-8-2Z" fill="#ffca65" />
    </g>
  )
}

function Sunflower({ pose }: { pose: string }) {
  return (
    <g transform={pose}>
      {Array.from({ length: 16 }, (_, i) => i * 22.5).map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle})`}
          d="M-2 11Q-8 18 0 25Q7 18 2 11L0 6Z"
          fill={angle % 45 ? '#ffb522' : '#ffdf45'}
        />
      ))}
      <circle r="13" fill="#f3982c" />
      <circle r="11.5" fill="#78422c" />
      <circle
        r="8"
        fill="none"
        stroke="#d4873c"
        strokeWidth="2.7"
        strokeDasharray=".2 4.36"
        strokeLinecap="round"
      />
      <circle r="5" fill="#593425" />
      <path d="M-3-2h.1M2 0h.1M-1 3h.1" stroke="#ac6335" strokeWidth="1.8" strokeLinecap="round" />
    </g>
  )
}

function SummerField() {
  return (
    <g>
      <path
        fill="#fffdf0"
        d="M111 32Q113 26 121 26Q119 18 129 18C126 1 151-3 153 12Q164 8 166 22Q177 20 179 30L197 34H107Z"
      />
      <path fill="#dcecf2" d="M139 31Q146 24 150 25Q162 16 166 26Q180 24 180 32L194 34H133Z" />
      <path
        d="M100 73Q99 54 97 40M123 70Q129 49 144 43"
        stroke="#498357"
        strokeWidth="4"
        fill="none"
      />
      <path
        fill="#42855e"
        d="M99 69C86 45 66 44 54 50Q67 50 70 59Q83 73 99 69M100 58Q125 67 129 40Q105 36 100 58M124 68Q149 70 157 52Q137 46 124 68"
      />
      <path
        fill="#84b55b"
        d="M101 57Q112 38 129 40Q111 43 101 57M62 49Q87 49 98 68Q81 56 62 49M132 66Q157 49 185 58Q176 59 171 66Z"
      />
      <Sunflower pose="translate(141 44) rotate(16) scale(.61)" />
      <Sunflower pose="translate(96 29) rotate(-13)" />
      <path
        fill="#6f9a47"
        d="M32 70Q50 58 73 65L80 70M82 69Q99 52 120 67L123 71M142 69Q174 54 202 68Z"
      />
    </g>
  )
}

export function SummerScene({ month }: { month: number }) {
  if (month === 6) return <RainGarden />
  if (month === 7) return <StarFestival />
  return <SummerField />
}
