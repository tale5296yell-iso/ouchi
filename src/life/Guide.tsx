import { ChevronDown, Search, X } from 'lucide-react'
import { useState } from 'react'
import guide from './guide.json'

function normalize(s: string) {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
}

function LineExample() {
  return (
    <div className="mb-3 rounded-xl bg-muted p-3 text-sm tabular-nums">
      <p>予定　14:00〜15:00</p>
      <div aria-hidden className="mx-auto mt-1 mb-3 h-2 w-1/2 rounded-full bg-schedule-strong" />
      <p>車　　13:30〜15:30</p>
      <div aria-hidden className="mt-1 h-2 rounded-full bg-home-strong" />
    </div>
  )
}

export default function Guide() {
  const [selected, select] = useState('home')
  const [query, setQuery] = useState('')
  const words = normalize(query).trim().split(/\s+/).filter(Boolean)
  const searching = words.length > 0
  const groups = guide
    .filter((g) => searching || g.id === selected)
    .map((g) => ({
      ...g,
      topics: g.topics.filter((t) => {
        const body = normalize([g.title, t.q, ...t.steps, t.note].join(' '))
        return words.every((w) => body.includes(w))
      }),
    }))
    .filter((g) => g.topics.length)
  const count = groups.reduce((n, g) => n + g.topics.length, 0)
  return (
    <div className="flex flex-col gap-4">
      <search className="flex items-center gap-2 rounded-2xl border border-input bg-card px-3">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <input
          type="search"
          aria-label="使い方を検索"
          className="min-h-12 min-w-0 flex-1 bg-transparent"
          placeholder="車、通知、買い物など"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            aria-label="検索を消す"
            className="grid min-h-11 min-w-11 place-items-center"
            onClick={() => setQuery('')}
          >
            <X aria-hidden className="size-5" />
          </button>
        )}
      </search>
      {!searching && (
        <fieldset aria-label="画面を選ぶ" className="flex flex-wrap gap-2">
          {guide.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={selected === g.id}
              onClick={() => select(g.id)}
              className="min-h-11 rounded-full border border-input bg-card px-3 font-bold text-sm aria-pressed:border-life-strong aria-pressed:bg-life-strong aria-pressed:text-on-strong"
            >
              {g.title}
            </button>
          ))}
        </fieldset>
      )}
      <p role="status" className="text-muted-foreground text-sm empty:hidden">
        {searching
          ? count
            ? `すべての画面から ${count} 件`
            : '見つかりませんでした。短い言葉で探してみてください。'
          : ''}
      </p>
      {groups.map((g) => (
        <section key={g.id} aria-labelledby={`${g.id}-guide`} className="flex flex-col gap-2">
          <h2 id={`${g.id}-guide`} className="text-lg">
            {g.title}
          </h2>
          {!searching && <p className="mb-1 text-muted-foreground text-sm">{g.lead}</p>}
          {g.topics.map((t) => (
            <details key={t.q} className="group ui-card">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 p-4 font-bold [&::-webkit-details-marker]:hidden">
                {t.q}
                <ChevronDown
                  aria-hidden
                  className="size-5 shrink-0 text-life-strong group-open:rotate-180"
                />
              </summary>
              <div className="px-4 pb-4 leading-relaxed">
                {t.diagram && <LineExample />}
                <ol className="flex list-decimal flex-col gap-2 pl-6 marker:font-bold marker:text-life-strong">
                  {t.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                {t.note && <p className="mt-3 rounded-xl bg-muted p-3 text-sm">{t.note}</p>}
              </div>
            </details>
          ))}
        </section>
      ))}
    </div>
  )
}
