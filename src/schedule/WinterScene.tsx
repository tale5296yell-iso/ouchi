import { useId } from 'react'

function Fir({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <path
        fill="#1d4759"
        d="M-1 0v-7h2v7zM0-43Q-4-33-10-26l4-1-8 12 5-1q-3 7-9 12 19 4 36 0-5-5-9-12l5 1-8-12 4 1z"
      />
      <path
        fill="#397478"
        d="M0-43Q-4-33-10-26l4-1-8 12 5-1q-3 7-9 12L0-6l-3-6 6-2-5-6 5-2-4-7 3-1Z"
      />
      <path
        fill="#e2f5ff"
        d="M0-43Q-3-34-10-26l6-2 2 1 3-3q4 4 9 4Q4-32 0-43Zm-6 19q-3 5-8 9 4 2 8-2l5 1 3-4q5 5 12 5l-7-7 3 5-9-6-3 4-5-1-3 2Zm-3 10-9 10q4 1 8-3l4 1 4-4 5 2 2-3 8 5-9-2-4 4-4-2-3 3-4-1-3 3-6-3Z"
      />
    </g>
  )
}

function December() {
  const id = useId()
  return (
    <>
      <defs>
        <radialGradient id={id}>
          <stop stopColor="#ffe9a4" stopOpacity=".95" />
          <stop offset="1" stopColor="#ffc261" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g fill="#fff9e3">
        <path d="M86 8a9 9 0 1 0 12 12A10 10 0 0 1 86 8" />
        <path d="M60 10l1 4 3 1-3 1-1 4-1-4-3-1 3-1Zm47 4 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" />
      </g>
      <g opacity=".7">
        <Fir x={63} y={59} size={0.73} />
        <Fir x={156} y={61} size={0.85} />
        <Fir x={170} y={62} size={0.56} />
      </g>
      <ellipse cx="108" cy="63" rx="57" ry="4" fill="#82a8c7" opacity=".5" />
      {/* 烟突、屋根の雪、窓明かり */}
      <path
        d="M111 31c5-7-9-6-5-10 4-3 0-7-5-7"
        stroke="#fffcf3"
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity=".5"
        fill="none"
      />
      <path fill="#974d41" d="M107 41V28h7v14Z" />
      <path fill="#fff" d="M106 28q4-4 9-1v2h-9Z" />
      <path fill="#a35b42" d="M77 45h42v16H77z" />
      <path fill="#ecad6d" d="M73 45 88 32l14 13v17H73Z" />
      <path fill="#8c4240" d="m68 47 19-17h23l15 17-23 1-14-12-15 13Z" />
      <path fill="#c75e48" d="m88 32 22-1 14 15h-21Z" />
      <path
        fill="#f6fcff"
        d="M67 46q2-6 10-11l9-7q12-2 24 0 6 4 15 17l-5-1-4 1-5-2-4 1-5-2-14-10-16 14Z"
      />
      <path fill="#a5c6df" d="m89 32 19-2 13 13-9-2-5 1Z" />
      <path fill="#693e34" d="M83 62V50a5 5 0 0 1 10 0v12Z" />
      <g fill="#ffdf75" stroke="#793d28" strokeWidth=".9">
        <circle cx="88" cy="41" r="2.2" />
        <path d="M76 49h5v7h-5zm19 0h5v7h-5zm10 1h10v7h-10z" />
        <path d="M110 50v7m-5-4h10" />
      </g>
      <g fill={`url(#${id})`}>
        <circle cx="78" cy="53" r="7" />
        <circle cx="110" cy="53" r="9" />
        <circle cx="97" cy="53" r="7" />
      </g>
      <path fill="#fff" d="M62 63q8-5 17-3t13 1q18-3 27 0l-3 2q-28 3-54 0" />
      <Fir x={132} y={65} size={1.22} />
      <circle cx="132" cy="13" r="13" fill={`url(#${id})`} />
      <path
        fill="#ffcf51"
        stroke="#fff3b5"
        d="m132 6 1.8 4.2 4.7.5-3.5 3 .9 4.4-3.9-2.3-4 2.3 1-4.4-3.5-3 4.6-.5Z"
      />
      <g fill="none" stroke="#ffca66" strokeWidth=".9">
        <path d="M125 30q9 0 12-5m-17 16q14 1 23-7m-27 18q20 0 30-8" />
      </g>
      {[
        [125, 30],
        [133, 28],
        [138, 33],
        [121, 41],
        [130, 40],
        [144, 45],
        [135, 50],
        [123, 52],
        [145, 56],
        [119, 58],
      ].map(([x, y], i) => (
        <g key={x}>
          <circle cx={x} cy={y} r="4.8" fill={`url(#${id})`} />
          <circle cx={x} cy={y} r="1.8" fill={i % 3 === 0 ? '#f6473c' : '#ffe775'} />
        </g>
      ))}
      <path fill="#c93435" d="M111 60h9v7h-9zm34-2h8v8h-8Z" />
      <path stroke="#ffdb6d" strokeWidth="1.6" d="M115 60v7m34-9v8m-38-4h9m25-1h8" />
    </>
  )
}

function January() {
  return (
    <>
      <circle cx="132" cy="26" r="17" fill="#fc6853" />
      <path fill="#536fa5" d="M46 61q27-8 49-41l14 1q14 22 53 39Z" />
      <path fill="#819dca" d="M45 61q29-12 50-41l9 2-12 21 2-8-18 21Z" />
      <path fill="#fffdf6" d="M79 39q11-10 16-19h14q5 8 14 16l-14-7 2 6-7-7-8 12 2-11-7 7 1-4Z" />
      <path
        stroke="#fff9de"
        strokeWidth="3"
        strokeLinecap="round"
        d="M118 41h51M64 27h21m48-12h28"
      />
      <path fill="#426b74" d="M0 63q27-28 82-10t74-3 64 1v14H0Z" />
      <path d="M52 64q17-10 31-4t38-1 45-4v12H52Z" fill="#21544b" />
      <g fill="#bd3b26">
        <path d="M128 41h4l-1 25h-5Zm14 0h4l2 25h-5Zm-18 6h26v3h-26Zm-2-8q16 3 30 0l-2 5h-26Z" />
      </g>
      <path d="M121 38q16 3 32 0" stroke="#3c3535" strokeWidth="2" fill="none" />
      <path
        d="M82 12q4 0 5 3 2-4 6-4m-22 6 4 2 4-3"
        stroke="#8c4736"
        fill="none"
        strokeLinecap="round"
      />
    </>
  )
}

function February() {
  return (
    <>
      <path fill="#d6eafb" d="M0 47q38-12 79 0t84-6q29-11 57 0v26H0Z" />
      <g opacity=".83">
        <Fir x={57} y={55} size={0.6} />
        <Fir x={70} y={55} size={0.94} />
        <Fir x={160} y={52} size={0.7} />
      </g>
      <path fill="#f6fcff" d="M0 55q29-13 82-3t82-1q31-8 56 0v16H0Z" />
      <g stroke="#fff" strokeWidth="1.4" strokeLinecap="round">
        <path d="M122 3v14m-6-11 12 8m0-8-12 8m4-9 2 2 2-2m-4 10 2-2 2 2" />
        <path d="M82 9v9m-4-7 8 5m0-5-8 5" />
      </g>
      <path
        d="m89 49-10-8m4 3v-5m36 12 7-6m-4 3v-5"
        stroke="#735140"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <ellipse cx="108" cy="63" rx="24" ry="3" fill="#b2cfe5" />
      <g fill="#fefdfa" stroke="#c3d8ec">
        <ellipse cx="104" cy="51" rx="17" ry="14" />
        <circle cx="104" cy="30" r="13" />
      </g>
      <path fill="#dcecf8" d="M114 42q13 15-10 22 19 0 16-16l-3-5Zm-1-19q5 12-6 18 14-4 8-18Z" />
      <path fill="#ad3d46" d="M90 24q0-13 11-14t15 11Z" />
      <path stroke="#e56459" fill="none" d="M94 22q0-6 4-10m4 9-1-9m9 9q-1-6-6-10" />
      <path d="M91 24l25-3" stroke="#ef675d" strokeWidth="5" strokeLinecap="round" />
      <circle cx="101" cy="9" r="4" fill="#fff9ec" />
      <path
        d="M93 39q9 4 22 0m-5 2 5 14"
        stroke="#d64a43"
        strokeWidth="6"
        fill="none"
        strokeLinecap="round"
      />
      <path stroke="#ffbd84" strokeWidth="2" d="M110 51l6-2m-3 6 5-2M97 38l-1 6m12-5 1 5" />
      <g fill="#45333a">
        {[98, 110].map((x) => (
          <circle key={x} cx={x} cy={30} r="1.5" />
        ))}
        <circle cx="102" cy="49" r="1.6" />
        <circle cx="102" cy="56" r="1.6" />
      </g>
      <path fill="#f68c21" d="m103 32 7 2-8 1Z" />
      <path stroke="#ffb39c" strokeWidth="2.5" strokeLinecap="round" d="M95 34h2m14 0h2" />
      {/* 雪だるまの方を向いて座るうさぎ */}
      <ellipse cx="141" cy="63" rx="17" ry="2.6" fill="#a8c9e1" />
      <g fill="#fffdf8" stroke="#88abc8" strokeLinejoin="round">
        <circle cx="152" cy="56" r="4" />
        <path d="M132 43q-5 6-3 15c-5 0-5 5 0 5h14c12 0 9-18-3-21Z" />
        <path d="M142 53c8-6 12 9 2 10h-6q-3-4 4-4" fill="#e2eff9" />
        <path d="M134 52v6c-5 1-4 6 1 5q5 0 4-10" />
        <path d="M130 32c-9-21 1-28 5-4 3-24 16-20 6 5Z" />
      </g>
      <path
        fill="none"
        stroke="#f9aca5"
        strokeLinecap="round"
        strokeWidth="2.5"
        d="m129 18 3 10m10-10-4 11"
      />
      <path
        fill="none"
        stroke="#278995"
        strokeWidth="4.5"
        strokeLinecap="round"
        d="M130 46q7 2 13-2m-3 2 5 6"
      />
      <path d="m141 51 4-3" stroke="#9de6dc" strokeWidth="1.5" />
      <path fill="#fffdf8" stroke="#88abc8" d="M125 38c0-14 20-15 20-1 0 11-20 11-20 1Z" />
      <g fill="#493637">
        <circle cx="129" cy="36" r="1.4" />
        <circle cx="137" cy="36" r="1.4" />
      </g>
      <path fill="#cf736e" d="M131 38h3l-1.5 2Z" />
      <path stroke="#ffb6a7" strokeWidth="2.4" strokeLinecap="round" d="M128 39h.6m10 0h2" />
    </>
  )
}

export function WinterScene({ month }: { month: number }) {
  return (
    <>
      {month === 12 ? <December /> : month === 1 ? <January /> : <February />}
      {month !== 1 && (
        <g fill="white" opacity=".9">
          {[
            47, 53, 64, 72, 78, 88, 96, 103, 114, 122, 135, 140, 151, 161, 166, 180, 189, 196, 211,
          ].map((x, i) => (
            <circle key={x} cx={x} cy={4 + ((i * 23) % 52)} r={i % 4 === 0 ? 1.65 : 1} />
          ))}
        </g>
      )}
    </>
  )
}
