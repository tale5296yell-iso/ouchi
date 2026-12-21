import { ChevronRight, Lightbulb, Search, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useState } from 'react'
import { Sheet } from '@/ui/Sheet'
import { GuideArt } from './GuideArt'
import guide from './guide.json'
import { guideIcons } from './guideIcons'
import { matchesGuide } from './guideSearch'
import './guide.css'

type Example = { screen: string; text: string }
type Topic = {
  icon: keyof typeof guideIcons
  q: string
  steps: (string | Example)[]
  note?: string
}
type Chapter = { id: string; title: string; topics: Topic[] }

// アプリ本体を開くときは画像を取得しない。ガイドでも表示する見本だけ読み込む。
const pictures = import.meta.glob<string>('./guide-images/*.webp', {
  query: '?url&no-inline',
  import: 'default',
  eager: true,
})
function source(name: string) {
  return pictures[`./guide-images/${name}.webp`]
}

function firstPicture(topic: Topic) {
  return topic.steps.find((step): step is Example => typeof step !== 'string')
}

function ExampleImage({ name, number }: { name: string; number: number }) {
  const [zoom, setZoom] = useState(false)
  const [failed, setFailed] = useState(false)
  if (failed)
    return (
      <p className="mt-2 text-sm text-muted-foreground">
        画面例を読み込めませんでした。手順はそのまま読めます。
      </p>
    )
  return (
    <figure className="mt-2">
      <div className="overflow-x-auto rounded-2xl border border-ink/10">
        <button
          type="button"
          className={`guide-zoom relative block ${zoom ? 'w-[175%]' : 'w-full'}`}
          aria-label={`手順${number}の画面例を${zoom ? '元の大きさに戻す' : '拡大する'}`}
          onClick={(e) => {
            e.currentTarget.parentElement?.scrollTo?.(0, 0)
            setZoom(!zoom)
          }}
        >
          <img src={source(name)} alt="" onError={() => setFailed(true)} className="block w-full" />
          <span className="flex items-center justify-center gap-1 py-2 font-bold text-sm text-life-strong bg-muted">
            {zoom ? <ZoomOut size={16} aria-hidden /> : <ZoomIn size={16} aria-hidden />}
            {zoom ? 'タップで戻す' : 'タップで拡大'}
          </span>
        </button>
      </div>
      {zoom && (
        <figcaption className="mt-1 text-center text-sm text-muted-foreground">
          左右に動かして見られます
        </figcaption>
      )}
    </figure>
  )
}

function Instructions({ chapter, topic }: { chapter: string; topic: Topic }) {
  return (
    <>
      <p className="mb-1 text-sm font-bold text-life-strong">
        {chapter}　{topic.steps.length}ステップ
      </p>
      <h2 id="guide-title" className="mb-5 text-xl leading-snug">
        {topic.q}
      </h2>
      <ol className="grid grid-cols-1 gap-6">
        {topic.steps.map((step, i) => {
          const text = typeof step === 'string' ? step : step.text
          return (
            <li key={text} className="min-w-0">
              <div className="flex gap-2.5">
                <span className="guide-num" aria-hidden>
                  {i + 1}
                </span>
                <p>
                  {text.split(/(「[^」]+」)/g).map((part) =>
                    part.startsWith('「') ? (
                      <strong key={part} className="text-life-strong">
                        {part}
                      </strong>
                    ) : (
                      part
                    ),
                  )}
                </p>
              </div>
              {typeof step !== 'string' && <ExampleImage name={step.screen} number={i + 1} />}
            </li>
          )
        })}
      </ol>
      {topic.note && (
        <aside className="mt-5 rounded-2xl bg-muted p-4 text-sm leading-relaxed">
          <Lightbulb aria-hidden size={17} className="mr-1 inline text-kondate-strong" />
          {topic.note}
        </aside>
      )}
    </>
  )
}

function TopicButton({
  topic,
  featured,
  onClick,
}: {
  topic: Topic
  featured: boolean
  onClick: () => void
}) {
  const [Icon, color] = guideIcons[topic.icon]
  const image = firstPicture(topic)
  const [failed, setFailed] = useState(false)
  const preview = featured && image && !failed
  return (
    <button
      type="button"
      className={preview ? 'guide-cover' : 'guide-row'}
      aria-haspopup="dialog"
      aria-description={image ? '画面例あり' : undefined}
      onClick={onClick}
    >
      <span className="flex items-center gap-2 font-bold leading-snug">
        <span className={`guide-topic-icon ${color}`} aria-hidden="true">
          <Icon size={20} strokeWidth={1.9} />
        </span>
        <span className="min-w-0 flex-1 text-balance">{topic.q}</span>
        <ChevronRight size={18} aria-hidden className="shrink-0 text-life-strong" />
      </span>
      {preview && (
        <img
          src={source(image.screen)}
          alt=""
          onError={() => setFailed(true)}
          className="mt-3 block w-full rounded-xl"
        />
      )}
    </button>
  )
}

export default function Guide() {
  const [selected, select] = useState('home')
  const [query, setQuery] = useState('')
  const [article, setArticle] = useState<{ chapter: string; topic: Topic }>()
  const searching = !!query.trim()
  const groups = (guide as Chapter[])
    .filter((g) => searching || g.id === selected)
    .map((g) => ({
      ...g,
      topics: g.topics.filter((t) =>
        matchesGuide(
          query,
          [
            g.title,
            t.q,
            ...t.steps.map((step) => (typeof step === 'string' ? step : step.text)),
            t.note,
          ].join(' '),
        ),
      ),
    }))
    .filter((g) => g.topics.length)
  const count = groups.reduce((n, g) => n + g.topics.length, 0)
  return (
    <div className="guide-body grid min-w-0 grid-cols-1 gap-4">
      <search className="guide-search flex min-w-0 items-center gap-2 rounded-2xl border border-input bg-card px-3 focus-within:ring-2 focus-within:ring-life-strong">
        <Search aria-hidden className="size-5 shrink-0 text-life-strong" />
        <input
          type="search"
          aria-label="使い方を検索"
          className="min-h-12 min-w-0 flex-1 bg-transparent"
          placeholder="車、買い物など"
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
        <fieldset aria-label="画面を選ぶ" className="guide-grid">
          {guide.map((g) => (
            <button
              type="button"
              key={g.id}
              aria-pressed={selected === g.id}
              onClick={() => select(g.id)}
            >
              <GuideArt id={g.id} />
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
        <section key={g.id} aria-labelledby={`${g.id}-guide`} className="min-w-0">
          <h2 id={`${g.id}-guide`} className="mb-2 flex items-center gap-2 text-lg">
            {g.title}
            <span aria-hidden className="text-sm font-medium text-muted-foreground">
              {g.topics.length}件
            </span>
          </h2>
          <div className="guide-topics">
            {g.topics.map((topic, i) => (
              <TopicButton
                key={topic.q}
                topic={topic}
                featured={!searching && i === 0}
                onClick={() => setArticle({ chapter: g.title, topic })}
              />
            ))}
          </div>
        </section>
      ))}
      <Sheet open={!!article} labelledBy="guide-title" onClose={() => setArticle(undefined)}>
        {article && <Instructions {...article} />}
      </Sheet>
    </div>
  )
}
