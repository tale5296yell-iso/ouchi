import { ChevronLeft, ExternalLink, Minus, Plus, ScanBarcode, ShoppingCart } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react'

import { Photos } from '@/attach/Photos'
import { ApiError, api } from '@/lib/api'
import { Button, Card, Note, Row, Section, SectionAction } from '@/ui/ui'
import { Scanner } from './Scanner'
import {
  type ItemLevel,
  type ItemMode,
  LEVELS,
  type Purchase,
  purchaseDate,
  type StockItem,
  sortItems,
  stockText,
} from './types'

/*
 * 暮らしの「日用品」（段階5の 5-1）。/life/items が一覧、/life/items/<id> が品目の詳細。
 * 在庫は、こんだての「家にあるもの」と同じ物（統合の決定 4-A）。ここで変えた個数はこんだての画面にも出る。
 * 残り少なくなったら、サーバーが買い物リスト（いつでも用）に1行だけ足す。その行にチェックすると在庫に足す（5-2）。
 * 通信が無いときは保存しない（おうちの決定 3-A。こんだての画面の「家にあるもの」は圏外でも変えられる）。
 */

type Nav = (path: string) => void

export function ItemsPage({ path, onNavigate }: { path: string; onNavigate: Nav }) {
  const id = path.replace(/\/$/, '').split('/')[3]
  return id ? (
    <ItemDetail id={decodeURIComponent(id)} onNavigate={onNavigate} />
  ) : (
    <ItemList onNavigate={onNavigate} />
  )
}

function closedMessage(e: unknown) {
  if (e instanceof ApiError && e.status === 403) {
    return '日用品は、こんだてを使い始めると使えます'
  }
  return (e as Error).message
}

function ItemList({ onNavigate }: { onNavigate: Nav }) {
  const [items, setItems] = useState<StockItem[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  /** バーコード：読んでいる／登録されていない JAN（新しく作る・今ある日用品に紐づける） */
  const [scan, setScan] = useState<null | 'scanning' | { jan: string; linking: boolean }>(null)

  const onCode = useCallback(
    async (jan: string) => {
      try {
        const r = await api<{ item: StockItem }>(`/kondate/items/barcode/${jan}`)
        setScan(null)
        onNavigate(`/life/items/${encodeURIComponent(r.item.id)}`)
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) setScan({ jan, linking: false })
        else {
          setScan(null)
          setMessage((e as Error).message)
        }
      }
    },
    [onNavigate],
  )

  async function linkTo(item: StockItem, jan: string) {
    try {
      await api(`/kondate/items/${item.id}/barcodes`, { method: 'POST', body: { jan } })
      setScan(null)
      onNavigate(`/life/items/${encodeURIComponent(item.id)}`)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  const load = useCallback(async () => {
    try {
      setItems(sortItems((await api<{ items: StockItem[] }>('/kondate/items')).items))
    } catch (e) {
      setMessage(closedMessage(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const replace = (item: StockItem) =>
    setItems((list) => (list ? list.map((i) => (i.id === item.id ? item : i)) : list))

  const low = items?.filter((i) => i.low) ?? []
  const rest = items?.filter((i) => !i.low) ?? []

  return (
    <>
      {message && <Note>{message}</Note>}
      {items && !adding && scan === null && (
        <Button variant="soft" onClick={() => setScan('scanning')}>
          <ScanBarcode aria-hidden className="size-4" />
          バーコードで探す
        </Button>
      )}
      {scan === 'scanning' && <Scanner onCode={onCode} onClose={() => setScan(null)} />}
      {scan !== null && scan !== 'scanning' && !adding && (
        <Card padded>
          <div className="flex flex-col gap-3">
            <p className="font-semibold">まだ登録されていない商品です</p>
            <Note>バーコード {scan.jan}。読み取っただけでは、在庫は変わりません。</Note>
            {scan.linking ? (
              <>
                <p className="font-semibold text-sm">どの日用品に紐づけますか？</p>
                <ul className="flex flex-col gap-2">
                  {(items ?? []).map((i) => (
                    <li key={i.id}>
                      <Button variant="plain" block onClick={() => linkTo(i, scan.jan)}>
                        {i.name}
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setAdding(true)}>新しい日用品にする</Button>
                {(items?.length ?? 0) > 0 && (
                  <Button variant="plain" onClick={() => setScan({ ...scan, linking: true })}>
                    今ある日用品に紐づける
                  </Button>
                )}
              </div>
            )}
            <Button variant="plain" onClick={() => setScan(null)}>
              やめる
            </Button>
          </div>
        </Card>
      )}
      {adding && (
        <ItemForm
          jan={scan !== null && scan !== 'scanning' ? scan.jan : undefined}
          onCancel={() => {
            setAdding(false)
            setScan(null)
          }}
          onSaved={(item) => {
            setAdding(false)
            setScan(null)
            setItems((list) => sortItems([...(list ?? []), item]))
          }}
        />
      )}
      {items && items.length === 0 && !adding && (
        <Card padded>
          <div className="flex flex-col gap-3">
            <p className="font-semibold">まだ日用品がありません</p>
            <Note>
              ティッシュや洗剤など、切らしたくない物を登録しておくと、残り少なくなったときに買い物リストへ自動で入ります。
            </Note>
            <Button onClick={() => setAdding(true)}>最初の1つを登録する</Button>
          </div>
        </Card>
      )}
      {low.length > 0 && (
        <Section title="残り少ない">
          <ItemRows items={low} onNavigate={onNavigate} onChanged={replace} onError={setMessage} />
        </Section>
      )}
      {items && items.length > 0 && (
        <Section
          title={low.length > 0 ? 'そのほか' : '日用品'}
          action={
            !adding && (
              <SectionAction icon="add" onClick={() => setAdding(true)}>
                追加
              </SectionAction>
            )
          }
        >
          {rest.length > 0 ? (
            <ItemRows
              items={rest}
              onNavigate={onNavigate}
              onChanged={replace}
              onError={setMessage}
            />
          ) : (
            <Note>ほかの日用品は、どれも残り少なくなっています。</Note>
          )}
        </Section>
      )}
      <Button variant="plain" onClick={() => onNavigate('/kondate/shopping')}>
        <ShoppingCart aria-hidden className="size-4" />
        買い物リストを開く
      </Button>
    </>
  )
}

function ItemRows({
  items,
  onNavigate,
  onChanged,
  onError,
}: {
  items: StockItem[]
  onNavigate: Nav
  onChanged: (item: StockItem) => void
  onError: (m: string) => void
}) {
  return (
    <Card as="ul">
      {items.map((item) => (
        <li key={item.id}>
          <div className="ui-row flex min-h-[3.375rem] items-center gap-2 py-2">
            <button
              type="button"
              onClick={() => onNavigate(`/life/items/${encodeURIComponent(item.id)}`)}
              className="min-h-11 min-w-0 flex-1 text-left"
            >
              <span className="block truncate font-semibold">{item.name}</span>
              {(item.location || item.inList || item.needsCheck) && (
                <span className="block truncate text-muted-foreground text-xs">
                  {[
                    item.needsCheck ? '在庫を確かめてください' : null,
                    item.location,
                    item.inList ? '買い物リストにあり' : null,
                  ]
                    .filter(Boolean)
                    .join('・')}
                </span>
              )}
            </button>
            <StockControl item={item} onChanged={onChanged} onError={onError} compact />
          </div>
        </li>
      ))}
    </Card>
  )
}

/** 在庫を変える欄。個数は −＋、3段階は3つのボタン */
function StockControl({
  item,
  onChanged,
  onError,
  compact,
}: {
  item: StockItem
  onChanged: (item: StockItem) => void
  onError: (m: string) => void
  compact?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const run = async (f: () => Promise<{ item: StockItem }>) => {
    setBusy(true)
    try {
      onChanged((await f()).item)
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const count = (delta: number) =>
    run(() => api(`/kondate/items/${item.id}/count`, { method: 'POST', body: { delta } }))
  const level = (l: ItemLevel) =>
    run(() =>
      api(`/kondate/items/${item.id}`, {
        method: 'PATCH',
        body: { version: item.version, level: l, mode: 'level' },
      }),
    )

  if (item.mode === 'level') {
    if (compact) {
      return (
        <span
          className={`shrink-0 rounded-full px-3 py-1 font-semibold text-xs ${
            item.low
              ? 'bg-caution text-caution-foreground'
              : 'bg-(--tab-selected) text-(--tab-strong)'
          }`}
        >
          {stockText(item)}
        </span>
      )
    }
    return (
      <fieldset aria-label="在庫" className="flex gap-2">
        {LEVELS.map((l) => (
          <button
            key={l.id}
            type="button"
            disabled={busy}
            aria-pressed={item.level === l.id}
            onClick={() => level(l.id)}
            className={`min-h-11 flex-1 rounded-xl border px-2 font-semibold text-sm ${
              item.level === l.id
                ? 'border-(--tab-strong) bg-(--tab-strong) text-on-strong'
                : 'border-input bg-card'
            }`}
          >
            {l.label}
          </button>
        ))}
      </fieldset>
    )
  }
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label={`${item.name}を1つ減らす`}
        disabled={busy || item.quantity <= 0}
        onClick={() => count(-1)}
        className="grid size-11 place-items-center rounded-full border border-input bg-card disabled:opacity-40"
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <span
        aria-live="polite"
        className={`min-w-12 text-center font-semibold tabular-nums ${item.low ? 'text-caution-foreground' : ''}`}
      >
        {stockText(item)}
      </span>
      <button
        type="button"
        aria-label={`${item.name}を1つ増やす`}
        disabled={busy}
        onClick={() => count(1)}
        className="grid size-11 place-items-center rounded-full border border-input bg-card disabled:opacity-40"
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  )
}

type Draft = {
  name: string
  mode: ItemMode
  quantity: string
  level: ItemLevel
  reorderPoint: string
  location: string
  shopUrl: string
}

const toDraft = (i?: StockItem): Draft => ({
  name: i?.name ?? '',
  mode: i?.mode ?? 'count',
  quantity: String(i?.quantity ?? 1),
  level: i?.level ?? 'enough',
  reorderPoint:
    i?.reorderPoint === null || i?.reorderPoint === undefined
      ? i
        ? ''
        : '1'
      : String(i.reorderPoint),
  location: i?.location ?? '',
  shopUrl: i?.shopUrl ?? '',
})

const num = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.floor(Number(v)) || 0))

/** 追加・編集のフォーム */
function ItemForm({
  item,
  jan,
  onSaved,
  onCancel,
}: {
  item?: StockItem
  /** バーコードから作るとき、その JAN を一緒に紐づける */
  jan?: string
  onSaved: (item: StockItem) => void
  onCancel: () => void
}) {
  const [d, setD] = useState<Draft>(() => toDraft(item))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const uid = useId()
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    const common = {
      name: d.name,
      mode: d.mode,
      reorderPoint: d.mode === 'count' ? num(d.reorderPoint) : null,
      location: d.location,
      shopUrl: d.shopUrl,
    }
    try {
      const r = item
        ? await api<{ item: StockItem }>(`/kondate/items/${item.id}`, {
            method: 'PATCH',
            body: {
              ...common,
              version: item.version,
              ...(d.mode === 'level' ? { level: d.level } : {}),
            },
          })
        : await api<{ item: StockItem }>('/kondate/items', {
            method: 'POST',
            body: {
              ...common,
              ...(d.mode === 'count' ? { quantity: num(d.quantity) ?? 0 } : { level: d.level }),
              ...(jan ? { jan } : {}),
            },
          })
      onSaved(r.item)
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card padded>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="font-bold font-heading text-lg">{item ? '日用品を変える' : '日用品を追加'}</p>
        {jan && <Note>バーコード {jan} を紐づけます</Note>}
        <label className="flex flex-col gap-1" htmlFor={`${uid}-name`}>
          <span className="font-semibold text-sm">名前</span>
          <input
            id={`${uid}-name`}
            className="ui-field"
            required
            maxLength={60}
            value={d.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="例：ティッシュ"
          />
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold text-sm">在庫の数え方</legend>
          <div className="flex gap-2">
            {(
              [
                ['count', '個数'],
                ['level', '3段階'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                aria-pressed={d.mode === m}
                onClick={() => set('mode', m)}
                className={`min-h-11 flex-1 rounded-xl border font-semibold ${
                  d.mode === m
                    ? 'border-(--tab-strong) bg-(--tab-strong) text-on-strong'
                    : 'border-input bg-card'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Note>
            {d.mode === 'count'
              ? '数えられる物（トイレットペーパーの袋、電池など）'
              : '数えにくい物（洗剤、シャンプーなど）。「残り少ない」にすると買い物リストへ'}
          </Note>
        </fieldset>
        {d.mode === 'count' ? (
          <div className="grid grid-cols-2 gap-3">
            {!item && (
              <label className="flex flex-col gap-1" htmlFor={`${uid}-q`}>
                <span className="font-semibold text-sm">今の個数</span>
                <input
                  id={`${uid}-q`}
                  className="ui-field"
                  inputMode="numeric"
                  type="number"
                  min={0}
                  max={9999}
                  value={d.quantity}
                  onChange={(e) => set('quantity', e.target.value)}
                />
              </label>
            )}
            <label className="flex flex-col gap-1" htmlFor={`${uid}-r`}>
              <span className="font-semibold text-sm">買い足す目安</span>
              <input
                id={`${uid}-r`}
                className="ui-field"
                inputMode="numeric"
                type="number"
                min={0}
                max={9999}
                value={d.reorderPoint}
                onChange={(e) => set('reorderPoint', e.target.value)}
                placeholder="なし"
              />
              <span className="text-muted-foreground text-xs">この数以下で買い物リストへ</span>
            </label>
          </div>
        ) : (
          <fieldset aria-label="今の在庫" className="flex gap-2">
            {LEVELS.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={d.level === l.id}
                onClick={() => set('level', l.id)}
                className={`min-h-11 flex-1 rounded-xl border px-2 font-semibold text-sm ${
                  d.level === l.id
                    ? 'border-(--tab-strong) bg-(--tab-strong) text-on-strong'
                    : 'border-input bg-card'
                }`}
              >
                {l.label}
              </button>
            ))}
          </fieldset>
        )}
        <label className="flex flex-col gap-1" htmlFor={`${uid}-loc`}>
          <span className="font-semibold text-sm">保管場所（任意）</span>
          <input
            id={`${uid}-loc`}
            className="ui-field"
            maxLength={60}
            value={d.location}
            onChange={(e) => set('location', e.target.value)}
            placeholder="例：洗面所の下の棚"
          />
        </label>
        <label className="flex flex-col gap-1" htmlFor={`${uid}-url`}>
          <span className="font-semibold text-sm">通販の URL（任意）</span>
          <input
            id={`${uid}-url`}
            className="ui-field"
            type="url"
            inputMode="url"
            maxLength={500}
            value={d.shopUrl}
            onChange={(e) => set('shopUrl', e.target.value)}
            placeholder="https://"
          />
        </label>
        {message && <p className="text-destructive text-sm">{message}</p>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || !d.name.trim()}>
            保存
          </Button>
          <Button variant="plain" onClick={onCancel}>
            やめる
          </Button>
        </div>
      </form>
    </Card>
  )
}

function ItemDetail({ id, onNavigate }: { id: string; onNavigate: Nav }) {
  const [item, setItem] = useState<StockItem | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [missing, setMissing] = useState(false)
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [barcodes, setBarcodes] = useState<string[]>([])
  const [scanning, setScanning] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ item: StockItem; purchases: Purchase[]; barcodes?: string[] }>(
        `/kondate/items/${encodeURIComponent(id)}`,
      )
      setItem(r.item)
      setPurchases(r.purchases)
      setBarcodes(r.barcodes ?? [])
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setMissing(true)
      else setMessage(closedMessage(e))
    }
  }, [id])
  useEffect(() => {
    void load()
  }, [load])

  const addBarcode = useCallback(
    async (jan: string) => {
      setScanning(false)
      try {
        await api(`/kondate/items/${encodeURIComponent(id)}/barcodes`, {
          method: 'POST',
          body: { jan },
        })
        await load()
      } catch (e) {
        setMessage((e as Error).message)
      }
    },
    [id, load],
  )

  async function removeBarcode(jan: string) {
    try {
      await api(`/kondate/items/${encodeURIComponent(id)}/barcodes/${jan}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  async function remove() {
    if (
      !item ||
      !window.confirm(`${item.name}を消しますか？（こんだての「家にあるもの」からも消えます）`)
    ) {
      return
    }
    try {
      await api(`/kondate/items/${item.id}`, { method: 'DELETE' })
      onNavigate('/life/items')
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  const back = (
    <button
      type="button"
      onClick={() => onNavigate('/life/items')}
      className="-mt-2 inline-flex min-h-11 items-center gap-1 self-start font-semibold text-(--tab-strong) text-sm"
    >
      <ChevronLeft aria-hidden className="size-4" />
      日用品
    </button>
  )

  if (missing) {
    return (
      <>
        {back}
        <Note>この日用品は見つかりませんでした（ほかの人が消したかもしれません）。</Note>
      </>
    )
  }
  if (!item) {
    return (
      <>
        {back}
        {message ? <Note>{message}</Note> : <Note>読み込んでいます…</Note>}
      </>
    )
  }
  if (editing) {
    return (
      <>
        {back}
        <ItemForm
          item={item}
          onCancel={() => setEditing(false)}
          onSaved={(next) => {
            setEditing(false)
            setItem(next)
          }}
        />
      </>
    )
  }

  return (
    <>
      {back}
      <Card padded>
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="break-words font-bold font-heading text-xl">{item.name}</h2>
              <Note>
                {item.mode === 'count'
                  ? item.reorderPoint === null
                    ? '買い足す目安：なし'
                    : `${item.reorderPoint}${item.unit || '個'}以下で買い物リストへ`
                  : '「残り少ない」「在庫なし」で買い物リストへ'}
              </Note>
            </div>
            <Button variant="soft" onClick={() => setEditing(true)}>
              変える
            </Button>
          </div>
          <StockControl item={item} onChanged={setItem} onError={setMessage} />
          {item.inList && (
            <p className="rounded-xl bg-(--tab-selected) px-3 py-2 text-(--tab-strong) text-sm">
              買い物リスト（いつでも）に入っています
            </p>
          )}
          {item.needsCheck && (
            <div className="flex flex-col gap-2 rounded-xl bg-caution px-3 py-3 text-caution-foreground text-sm">
              <p>
                買い物の取り消しの前に、だれかが在庫を変えていたので、在庫は戻していません。棚を見て、数を確かめてください。
              </p>
              <Button
                variant="plain"
                onClick={async () => {
                  try {
                    setItem(
                      (
                        await api<{ item: StockItem }>(`/kondate/items/${item.id}/confirm`, {
                          method: 'POST',
                        })
                      ).item,
                    )
                  } catch (e) {
                    setMessage((e as Error).message)
                  }
                }}
              >
                確かめた
              </Button>
            </div>
          )}
          {message && <p className="text-destructive text-sm">{message}</p>}
        </div>
      </Card>
      <Section title="買った記録">
        {purchases.length === 0 ? (
          <Note>買い物リストでチェックすると、ここに残り、在庫にも足されます。</Note>
        ) : (
          <Card as="ul">
            {purchases.map((p) => (
              <li key={p.id}>
                <Row
                  aside={
                    p.undoneAt
                      ? '取り消し'
                      : p.mode === 'count'
                        ? `${p.quantity}${item.unit || '個'}`
                        : undefined
                  }
                >
                  <span className={p.undoneAt ? 'text-muted-foreground line-through' : ''}>
                    {purchaseDate(p.purchasedAt)}
                  </span>
                  {p.purchasedBy && (
                    <span className="ml-2 text-muted-foreground text-sm">{p.purchasedBy}</span>
                  )}
                </Row>
              </li>
            ))}
          </Card>
        )}
      </Section>
      <Card>
        <Row aside={item.location ?? '未設定'}>保管場所</Row>
        {item.shopUrl ? (
          <a
            href={item.shopUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ui-row flex min-h-[3.375rem] items-center gap-3 py-3"
          >
            <span className="flex-1">通販のページ</span>
            <ExternalLink aria-hidden className="size-4 text-muted-foreground" />
          </a>
        ) : (
          <Row aside="未設定">通販のページ</Row>
        )}
      </Card>
      <Section
        title="バーコード"
        action={
          !scanning && (
            <SectionAction icon="add" onClick={() => setScanning(true)}>
              足す
            </SectionAction>
          )
        }
      >
        {scanning ? (
          <Scanner
            title="この日用品のバーコードを読む"
            onCode={addBarcode}
            onClose={() => setScanning(false)}
          />
        ) : barcodes.length === 0 ? (
          <Note>バーコードを足すと、次からは読み取るだけでこの画面を開けます。</Note>
        ) : (
          <Card as="ul">
            {barcodes.map((jan) => (
              <li key={jan}>
                <Row
                  aside={
                    <button
                      type="button"
                      onClick={() => removeBarcode(jan)}
                      className="min-h-11 px-2 font-semibold text-(--tab-strong) text-sm"
                    >
                      外す
                    </button>
                  }
                >
                  <span className="tabular-nums">{jan}</span>
                </Row>
              </li>
            ))}
          </Card>
        )}
      </Section>
      <Card padded>
        <Photos parentType="item" parentId={item.id} />
      </Card>
      <Button variant="plain" onClick={remove} className="text-destructive">
        この日用品を消す
      </Button>
    </>
  )
}
