/*
 * 画面比較の撮影で使う、代わりの家と車の絵（自宅の絵ではない、架空の家）。3:2。
 * state が 'home' なら車あり、'away' なら車なし（アプリの home／away の切り替えと同じ）。
 */
export function houseSvg(state) {
  const car =
    state === 'home'
      ? `<g transform="translate(330 268)">
          <rect x="0" y="22" width="170" height="44" rx="16" fill="#5d6b78"/>
          <path d="M28 24 L52 0 H118 L146 24 Z" fill="#6f7d8a"/>
          <rect x="58" y="6" width="54" height="16" rx="4" fill="#cfe1ee"/>
          <circle cx="40" cy="66" r="14" fill="#2f3439"/><circle cx="132" cy="66" r="14" fill="#2f3439"/>
        </g>`
      : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400">
  <ellipse cx="300" cy="352" rx="270" ry="40" fill="#b9d3a8"/>
  <ellipse cx="300" cy="344" rx="250" ry="30" fill="#cfe3bd"/>
  <rect x="120" y="170" width="250" height="160" rx="6" fill="#f3ead9"/>
  <path d="M100 178 L245 80 L390 178 Z" fill="#59606b"/>
  <rect x="150" y="205" width="54" height="44" rx="4" fill="#f6d68f"/>
  <rect x="286" y="205" width="54" height="44" rx="4" fill="#f6d68f"/>
  <rect x="218" y="250" width="54" height="80" rx="4" fill="#a2683d"/>
  <rect x="370" y="210" width="120" height="120" rx="6" fill="#ebe0cc"/>
  <path d="M360 214 L430 168 L500 214 Z" fill="#6b727c"/>
  <circle cx="80" cy="250" r="34" fill="#8fb57a"/><rect x="76" y="270" width="8" height="60" fill="#8a6a48"/>
  <circle cx="530" cy="262" r="28" fill="#9cc287"/><rect x="526" y="280" width="8" height="50" fill="#8a6a48"/>
  ${car}
</svg>`
}
