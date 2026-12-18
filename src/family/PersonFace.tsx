/** 髪色、服の色、前髪、つや、背中側の髪。 */
type Style = [colors: [string, string], fringe: string, shine: string, back?: string]
const styles: Record<string, Style> = {
  'cute-1': [
    ['#643831', '#ef7480'],
    'M10 37C9-4 55-4 54 37L47 24Q40 27 34 25L32 18L30 26Q23 27 17 24Z',
    'M19 17Q24 12 29 12M9 17L11 15',
    'M14 9a7 7 0 1 0 1 0M49 9a7 7 0 1 0 1 0',
  ],
  'cute-2': [
    ['#4e342c', '#2e8a8f'],
    'M10 37Q3 9 32 9Q60 9 54 37L48 26L42 29L38 25L28 29L26 25L16 29Z',
    'M17 20L32 18',
  ],
  'cute-3': [
    ['#a85136', '#367f73'],
    'M8 43C3-5 58-6 56 43L48 47Q50 26 37 17Q28 27 16 28L15 46Z',
    'M19 19Q24 13 32 13',
    'M9 29Q7 15 20 10H44Q57 14 55 30L57 46Q49 55 32 51Q13 55 7 46Z',
  ],
  'cute-4': [
    ['#593925', '#568aaf'],
    'M10 37Q4 33 9 24Q6 15 17 13Q18 5 27 7Q35 1 42 9Q52 7 53 18Q61 23 54 37L48 24Q41 30 35 22Q27 30 20 24L16 24Z',
    'M17 18Q20 15 22 16M26 13Q29 10 33 12',
  ],
  'cute-5': [
    ['#533033', '#da905a'],
    'M10 37C0-6 62-5 54 36Q45 33 43 25Q29 24 24 16Q22 26 10 37',
    'M15 24L18 20M32 16Q36 20 41 20',
    'M11 22Q5 28 9 36Q2 41 10 46Q10 56 28 54H39Q56 56 54 46Q62 38 55 34Q59 20 47 14Z',
  ],
  'cute-6': [
    ['#353643', '#498097'],
    'M10 36Q4 20 14 15L11 12Q19 13 23 8Q38 0 46 13Q59 16 54 36L44 21Q30 29 17 24Z',
    'M20 18Q26 18 34 12',
  ],
  'cute-7': [
    ['#858497', '#b76487'],
    'M10 37C0 6 25 6 32 8C46 5 60 18 54 37Q40 32 32 20Q24 32 10 37Z',
    'M15 25Q19 18 24 18M30 7L35 7',
    'M21 14C15 0 49-2 43 14Z',
  ],
  'cute-8': [
    ['#788392', '#849e69'],
    'M11 38Q1 24 16 17L14 30ZM53 38Q63 24 48 17L50 30Z',
    'M10 27L12 24M54 27L52 24M18 28L24 27M46 28L40 27',
  ],
  'cool-1': [
    ['#292941', '#8964b4'],
    'M11 39C1-5 62-4 53 39L49 43L46 24H26L24 17L22 24H17L14 44Z',
    'M26 13L36 12',
    'M11 26Q9 40 12 52L48 54L54 49L53 23Z',
  ],
  'cool-2': [
    ['#243443', '#de7a50'],
    'M10 38Q3 10 29 10Q57 7 54 36L48 25L40 27L42 22L24 29L25 23L17 28Z',
    'M23 16L30 15',
  ],
  'cool-3': [
    ['#543642', '#b84d61'],
    'M10 36C5 2 49-1 53 35L47 27L41 13Q31 25 14 26L13 39Z',
    'M17 20Q23 19 30 13M45 10Q52 14 54 22',
    'M25 15C29 1 46 1 53 15Q62 23 60 41L55 36Q57 17 44 16Z',
  ],
  'cool-4': [
    ['#253749', '#5974be'],
    'M11 36L6 24L13 23L8 16L19 15L18 8L28 9L37 3L38 9L48 8L46 14L56 15L52 21L57 24L53 35L45 22L35 27L36 20L21 28L21 23L16 25Z',
    'M17 20L25 18M30 15L37 11',
  ],
  'cool-5': [
    ['#6c3446', '#427b84'],
    'M8 43C7 3 31 3 39 9C53 5 58 26 53 36L47 29L42 15Q29 25 17 27L14 48Z',
    'M18 20L32 12',
    'M11 22L7 46L21 53L50 48L55 37L51 20Z',
  ],
  'cool-6': [
    ['#35313d', '#325c66'],
    'M11 37L9 20L18 17L13 14Q45-6 52 16L55 19L52 36L47 23L39 18L17 21Z',
    'M24 14L39 10',
  ],
  'cool-7': [
    ['#627086', '#925698'],
    'M11 37L6 24L12 26Q11 8 29 8L28 5Q53 8 54 22L58 21L52 36L45 28L42 15Q39 22 25 26L29 19L16 26Z',
    'M13 23Q17 10 31 11L30 7Q48 9 51 20L43 14L36 18L38 13L28 22L30 16Z',
  ],
  'cool-8': [
    ['#627083', '#3a5e89'],
    'M11 38L9 18L13 19L14 12L29 6L45 9L53 15L53 36L47 22L41 17L25 17L17 20Z',
    'M16 16L29 10L44 12L25 14Z',
  ],
}
export function PersonFace({ kind }: { kind: string }) {
  const style = styles[kind]
  if (!Object.hasOwn(styles, kind)) return null
  const [[hair, shirt], fringe, shine, back] = style
  const cute = kind.startsWith('cute-')
  const age = Number(kind.slice(-1))
  const skin = [
    '#ffe1c4',
    '#f6c293',
    '#ffdbb4',
    '#efb183',
    '#f6c49e',
    '#d9966b',
    '#ffdbbc',
    '#efbb91',
  ][age - 1]
  const face = cute
    ? 'M11 30C11 0 53 0 53 30V36C53 61 11 61 11 36Z'
    : 'M12 29C12 3 52 3 52 29L50 41Q48 47 36 53Q32 55 28 53Q16 47 14 41Z'
  return (
    <g stroke="none" fill="none" strokeLinejoin="round" strokeLinecap="round">
      {back && <path fill={hair} d={back} />}
      <path fill={shirt} d="M14 56Q32 40 50 56Q32 68 14 56Z" />
      <path fill="#fff2d5" d="M22 51L32 58L42 51Z" />
      <path fill={skin} d="M13 30a5 6 0 1 0 0 12M51 30a5 6 0 1 1 0 12" />
      <path fill={skin} d={face} stroke="#774532" strokeOpacity=".26" strokeWidth="1.2" />
      <path fill={hair} d={fringe} />
      {kind === 'cool-3' && <path d="M31 8L41 12" stroke="#e85d72" strokeWidth="3.6" />}
      {!cute && age >= 7 ? (
        <path fill="#e2e4ec" d={shine} />
      ) : (
        <path fill="none" stroke="#fff4d8" strokeOpacity=".33" strokeWidth="2.8" d={shine} />
      )}
      <g transform={age <= 2 ? 'translate(0 2)' : undefined} fill="#342633">
        {cute ? (
          <>
            <path d="M16 40h4M44 40h4" stroke="#ed887a" strokeWidth="3.6" opacity=".7" />
            <ellipse cx="22" cy="34" rx="2.8" ry="3.5" />
            <ellipse cx="42" cy="34" rx="2.8" ry="3.5" />
            <path d="M21 33h.1M41 33h.1" stroke="#fffdfa" strokeWidth="1.7" />
            <path d="M28 42Q32 46 36 42" fill="none" stroke="#8f3c3f" strokeWidth="2.2" />
          </>
        ) : (
          <>
            <path d="M17 28L27 29.5M47 28L37 29.5" stroke={hair} strokeWidth="2.6" />
            <path d="M17 32L26 33Q23 41 20 34ZM47 32L38 33Q41 41 44 34Z" />
            <path d="M32 35L30 39H33" fill="#c57d60" />
            <path d="M28 43Q33 45 37 42" fill="none" stroke="#7a373a" strokeWidth="2.1" />
          </>
        )}
      </g>
      {kind === 'cute-1' && <path d="M44 15L48 11L51 17L45 18L41 21L38 14Z" fill="#ff737d" />}
      {kind === 'cute-2' && (
        <g fill="#f3a02c">
          <path d="M10 23C14 1 50 1 54 23Z" />
          <circle cx="32" cy="7" r="5" />
          <rect x="8" y="18" width="48" height="8" rx="4" fill="#ffdb67" />
        </g>
      )}
      {kind === 'cute-3' && (
        <g fill="#ffe48a">
          <path d="M16 19C11 11 22 10 19 18C27 12 29 23 20 21C27 28 16 32 17 23C11 30 5 19 16 19Z" />
          <circle cx="17" cy="20" r="2.5" fill="#ed8248" />
        </g>
      )}
      {kind === 'cute-5' && (
        <path d="M10 30Q16 0 43 13" fill="none" stroke="#f48670" strokeWidth="4" />
      )}
      {kind === 'cool-1' && <path d="M44 14l6 5M42 18l6 5" stroke="#ffc654" strokeWidth="2.5" />}
      {kind === 'cool-2' && (
        <g>
          <path fill="#157b81" d="M10 23Q12 6 33 6Q50 6 53 20Z" />
          <path fill="#36baae" d="M10 23Q32 12 58 22L56 26Q36 21 10 25Z" />
          <path d="M31 12l3 3 4-4" stroke="#fcf1ce" fill="none" strokeWidth="2" />
        </g>
      )}
      {!cute && (age === 3 || age === 7) && (
        <path d="M11 41v3M53 41v3" stroke="#ffbc37" strokeWidth="4" />
      )}
      {(kind === 'cute-4' || kind === 'cute-7') && (
        <path
          d="M29 34a7 7 0 1 0 -14 0a7 7 0 1 0 14 0h6a7 7 0 1 0 14 0a7 7 0 1 0 -14 0"
          stroke={age === 7 ? '#b24652' : '#245363'}
          strokeWidth="2"
          fill="none"
        />
      )}
      {!cute && (age === 6 || age === 8) && (
        <path
          d="M14 39L25 48L32 49L39 48L50 39Q48 51 32 56Q16 51 14 39"
          fill={age === 8 ? '#faf3e4' : hair}
        />
      )}
      {!cute && (age === 5 || age === 8) && (
        <path
          d="M14 30H29L28 38H17ZM50 30H35L36 38H47ZM29 32H35"
          stroke="#332d45"
          strokeWidth="2.4"
          fill={age === 8 ? '#403951' : 'none'}
        />
      )}
      {kind === 'cool-8' && (
        <path d="M20 36L24 32M40 36L44 32" stroke="#948da8" strokeWidth="1.7" />
      )}
      {cute && (age === 6 || age === 8) && (
        <path
          fill={age === 8 ? '#fff7e9' : hair}
          d="M32 39Q28 37 22 44Q30 45 32 42Q34 45 42 44Q36 37 32 39Z"
        />
      )}
    </g>
  )
}
