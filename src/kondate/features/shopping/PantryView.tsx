import { Minus, Plus, ShoppingBasket } from 'lucide-react'
import { useState } from 'react'

import { EmptyState } from '@/kondate/components/EmptyState'
import { Button } from '@/kondate/components/ui/button'
import { showUndoToast, toast } from '@/kondate/components/ui/sonner'
import type { PantryItem } from '@/kondate/db'
import {
  addPantryItem,
  addPantryToShopping,
  adjustPantry,
  deletePantryItem,
  restorePantryItem,
  updatePantryItem,
  usePantryItems,
} from '@/kondate/db/shopping'
import { sections } from '@/kondate/lib/sections'
import { useLongPress } from '@/kondate/lib/useLongPress'
import { AddFab } from './AddFab'
import { ItemMenu } from './ItemMenu'
import { type ItemInput, ItemSheet } from './ItemSheet'

/*
 * 家にあるもの（在庫）。売り場ごとの一覧、＋−で数を変える、切れたものを買い物リスト（いつでも）へ。
 * 右下の「家にあるものを追加」と、各行の「⋯」（長押しでも開く）から編集・削除。削除は取り消せる。
 * 買い物リストと同じく家族と共有する（端末に保存し、つながったら送る）。
 */
export function PantryView() {
  const items = usePantryItems()
  const [sheet, setSheet] = useState<{ open: boolean; item: PantryItem | null }>({
    open: false,
    item: null,
  })

  async function toShopping(item: PantryItem) {
    const result = await addPantryToShopping(item)
    toast(
      result === 'added'
        ? `${item.name}を「いつでも」に追加しました`
        : `${item.name}はもう「いつでも」にあります`,
    )
  }

  async function onSave(input: ItemInput) {
    const value = { ...input, quantity: input.quantity ?? 0 }
    if (sheet.item) {
      await updatePantryItem(sheet.item.id, value)
      toast(`${value.name}を保存しました`)
    } else {
      await addPantryItem(value)
      toast(`${value.name}を追加しました`)
    }
  }

  async function remove(item: PantryItem) {
    const removed = await deletePantryItem(item.id)
    if (removed) {
      showUndoToast(`${removed.name}を削除しました`, () => void restorePantryItem(removed))
    }
  }

  async function onDelete() {
    if (sheet.item) await remove(sheet.item)
  }

  const addButton = (
    <Button variant="outline" onClick={() => setSheet({ open: true, item: null })}>
      <Plus aria-hidden />
      家にあるものを追加
    </Button>
  )

  const sheetEl = (
    <ItemSheet
      kind="pantry"
      open={sheet.open}
      onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
      item={sheet.item}
      onSave={(input) => void onSave(input)}
      onDelete={() => void onDelete()}
    />
  )

  if (!items) return <p className="sr-only">読み込み中</p>
  if (items.length === 0) {
    return (
      <>
        <EmptyState
          emoji="🏠"
          title="家にあるものを登録しましょう"
          description="よく使う食材や調味料を登録しておくと、買い忘れと買いすぎを防げます。AI の献立提案でも、家にあるものを使う料理を選びやすくなります。"
          action={addButton}
        />
        {sheetEl}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        ＋−で数を変えます。「⋯」（名前の長押しでも開きます）から、直したり削除したりできます。
      </p>
      {sections.map((s) => {
        const rows = items.filter((i) => i.section === s.id)
        if (rows.length === 0) return null
        return (
          <section
            key={s.id}
            aria-label={s.label}
            className="rounded-lg border bg-card shadow-sm dark:shadow-none"
          >
            <h2 className="flex min-h-12 items-center gap-3 px-4 font-heading text-lg font-bold">
              <span aria-hidden>{s.emoji}</span>
              {s.label}
            </h2>
            <ul>
              {rows.map((item) => (
                <PantryRow
                  key={item.id}
                  item={item}
                  onEdit={() => setSheet({ open: true, item })}
                  onDelete={() => void remove(item)}
                  onShopping={() => void toShopping(item)}
                />
              ))}
            </ul>
          </section>
        )
      })}
      <div aria-hidden className="h-16" />
      <AddFab label="家にあるものを追加" onClick={() => setSheet({ open: true, item: null })} />
      {sheetEl}
    </div>
  )
}

function PantryRow({
  item,
  onEdit,
  onDelete,
  onShopping,
}: {
  item: PantryItem
  onEdit: () => void
  onDelete: () => void
  onShopping: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const longPress = useLongPress(() => setMenuOpen(true))
  return (
    <li className="flex min-h-14 flex-wrap items-center gap-2 border-t px-4 py-1">
      <span className="flex min-w-[5.5rem] flex-1 items-center gap-1">
        <span
          {...longPress}
          style={{ WebkitTouchCallout: 'none' }}
          className="flex min-h-12 min-w-0 flex-1 flex-col justify-center select-none"
        >
          <span className="font-bold break-words">{item.name}</span>
          {item.quantity === 0 && (
            <span className="text-sm font-bold text-caution-foreground">切れています</span>
          )}
        </span>
        <ItemMenu
          name={item.name}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </span>
      <span className="flex items-center">
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${item.name}を1減らす`}
          disabled={item.quantity === 0}
          onClick={() => adjustPantry(item.id, -1)}
        >
          <Minus />
        </Button>
        <span className="min-w-14 text-center tabular-nums" aria-live="polite">
          {item.quantity} {item.unit}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${item.name}を1増やす`}
          onClick={() => adjustPantry(item.id, 1)}
        >
          <Plus />
        </Button>
      </span>
      {item.quantity === 0 && (
        <Button variant="outline" className="w-full sm:w-auto" onClick={onShopping}>
          <ShoppingBasket aria-hidden />
          買い物リストへ
        </Button>
      )}
    </li>
  )
}
