import type { ReactNode } from 'react'

/** 左右対称の耳や模様を、顔の中心線で折り返す。 */
function pair(children: ReactNode) {
  return (
    <>
      {children}
      <g transform="translate(64 0) scale(-1 1)">{children}</g>
    </>
  )
}

const cream = '#fff4d9'
const ink = '#382833'
const head = 'M6 37C6 21 16 12 32 12S58 21 58 37Q58 58 32 58T6 37Z'

function Bear({ panda = false }: { panda?: boolean }) {
  return (
    <>
      {pair(
        <>
          <circle cx="15" cy="17" r="11" fill={panda ? '#373745' : '#985638'} />
          <circle cx="15" cy="17" r="6" fill={panda ? '#565467' : '#f1a873'} />
        </>,
      )}
      <path fill={panda ? '#fffdfa' : '#b97048'} d={head} />
      {panda ? (
        pair(<ellipse cx="20" cy="33" rx="9" ry="11" transform="rotate(28 20 33)" fill="#383744" />)
      ) : (
        <ellipse cx="32" cy="44" rx="12" ry="10" fill="#ffe1aa" />
      )}
    </>
  )
}

const faces: Record<string, ReactNode> = {
  cat: (
    <>
      <path
        fill="#f6aa4b"
        d="M6 36 10 11Q11 6 16 9L25 15Q32 13 39 15L48 9Q53 6 54 11L58 36Q61 57 32 57T6 36Z"
      />
      {pair(
        <>
          <path fill="#ffb2a0" d="M13 23 14 12 22 18Z" />
          <path fill="#cb6d30" d="M23 15 28 14 27 23Q25 25 23 15M6 32l8 4-8 2m0 3 8 1-6 4" />
        </>,
      )}
      <path fill="#cb6d30" d="M29 14h6l-2 12h-2Z" />
      <ellipse cx="32" cy="46" rx="12" ry="8" fill={cream} />
    </>
  ),
  dog: (
    <>
      <path fill="#ffdfa7" d={head} />
      {pair(<path fill="#955332" d="M22 14Q11 6 5 22T7 43Q13 44 15 30Z" />)}
      <ellipse cx="43" cy="31" rx="10" ry="12" fill="#cb8546" />
      <ellipse cx="32" cy="44" rx="13" ry="10" fill={cream} />
      <path fill="#f77c79" d="M28 45h8q0 8-4 8t-4-8" />
    </>
  ),
  rabbit: (
    <g fill="#fffaf6" stroke="#e4b8ae" strokeWidth="1.5">
      {pair(
        <>
          <path d="M15 30C0 2 25-10 28 26Z" />
          <ellipse cx="18" cy="16" rx="4" ry="11" transform="rotate(-18 18 16)" fill="#ffabb2" />
        </>,
      )}
      <path d="M7 40Q10 20 32 20T57 40Q58 58 32 58T7 40Z" />
    </g>
  ),
  bear: <Bear />,
  panda: <Bear panda />,
  fox: (
    <>
      <path
        fill="#eb6a2c"
        d="M4 40 9 32 9 12Q9 6 14 9L25 16Q32 14 39 16L50 9Q55 6 55 12L55 32 60 40Q52 54 32 59 12 54 4 40"
      />
      {pair(<path fill="#743b36" d="M13 14 22 20 14 26Z" />)}
      <path fill={cream} d="M4 39Q16 34 32 44 48 34 60 39 55 55 32 59 9 55 4 39" />
    </>
  ),
  koala: (
    <>
      {pair(
        <>
          <circle cx="14" cy="25" r="13" fill="#7895aa" />
          <circle cx="14" cy="25" r="8" fill="#fed0c9" />
        </>,
      )}
      <ellipse cx="32" cy="36" rx="21" ry="22" fill="#a2c1cd" />
      <ellipse cx="32" cy="47" rx="10" ry="8" fill="#f8fbf1" />
    </>
  ),
  lion: (
    <>
      <g fill="#bf522b">
        {Array.from({ length: 10 }, (_, i) => i * 36).map((a) => (
          <circle key={a} transform={`rotate(${a} 32 32)`} cx="32" cy="12" r="10" />
        ))}
      </g>
      <circle cx="32" cy="33" r="21" fill="#ffc44a" />
      {pair(<circle cx="27" cy="43" r="7" fill={cream} />)}
    </>
  ),
  penguin: (
    <>
      <path fill="#264258" d="M5 37Q6 6 32 6T59 37Q59 59 32 59T5 37" />
      <path fill="#fffdf2" d="M32 25C12 3-8 55 32 55S52 3 32 25" />
    </>
  ),
  owl: (
    <>
      <path fill="#9e624e" d="M10 10 24 15Q32 13 40 15L54 10 56 24Q66 58 32 58T8 24Z" />
      {pair(<circle cx="20" cy="33" r="13" fill="#ffebbb" />)}
    </>
  ),
  hamster: (
    <>
      {pair(
        <>
          <circle cx="15" cy="19" r="10" fill="#de8c42" />
          <circle cx="15" cy="19" r="6" fill="#ffb7a1" />
        </>,
      )}
      <path fill="#f6b861" d={head} />
      <path
        fill={cream}
        d="M4 42Q4 31 15 38C33 48 21 12 32 12S31 48 49 38Q60 31 60 42T46 56Q32 61 18 56 4 55 4 42"
      />
    </>
  ),
  frog: (
    <>
      {pair(<circle cx="18" cy="22" r="13" fill="#7bb64a" />)}
      <ellipse cx="32" cy="38" rx="29" ry="19" fill="#94cd63" />
      <path fill="#f5f6b9" d="M11 47Q32 37 53 47 32 66 11 47" />
      <path fill="none" stroke={ink} strokeWidth="2.8" strokeLinecap="round" d="M22 39q10 8 20 0" />
    </>
  ),
}

export function AnimalFace({ kind }: { kind: string }) {
  const frog = kind === 'frog'
  const owl = kind === 'owl'
  const panda = kind === 'panda'
  const beak = owl || kind === 'penguin'
  const pink = kind === 'hamster' || kind === 'rabbit' || kind === 'cat'
  return (
    <g>
      {Object.hasOwn(faces, kind) ? faces[kind] : faces.cat}
      {pair(
        <>
          <g transform={frog ? 'translate(18 22)' : 'translate(20 33)'}>
            {frog && <circle r="8" fill="#ffffed" />}
            <circle r={owl ? 7 : frog ? 5 : 3.7} fill={panda ? '#191820' : ink} />
            <circle cx="-1.2" cy="-1.4" r={owl || panda ? 1.8 : 1.2} fill="white" />
          </g>
          <ellipse cx="15" cy={frog ? 37 : 42} rx="4.3" ry="2.6" fill="#ff8d88" opacity=".8" />
        </>,
      )}
      {beak && <path fill="#f99725" d="M25 40Q32 33 39 40L32 46Z" />}
      {!frog && !beak && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round" fill="none">
          <path d="M32 42v2q-3 5-7 1m7-1q3 5 7 1" />
          {kind === 'koala' ? (
            <ellipse cx="32" cy="37" rx="5" ry="7" fill={ink} />
          ) : (
            <path stroke="none" fill={pink ? '#cb6269' : ink} d="M27 39q5-4 10 0-5 8-10 0" />
          )}
        </g>
      )}
    </g>
  )
}
