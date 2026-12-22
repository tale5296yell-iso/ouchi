import { ChevronDown, Trash2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import type { SectionId, ShoppingSectionId } from '@/kondate/api/schema'
import { OnOffSwitch } from '@/kondate/components/OnOffSwitch'
import { Button } from '@/kondate/components/ui/button'
import { Input } from '@/kondate/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/kondate/components/ui/sheet'
import { useUsedItemNames } from '@/kondate/db/shopping'
import { aisleFor, aisles, shoppingAisles } from '@/kondate/lib/aisles'
import { catalogSection, suggestGroceries } from '@/kondate/lib/groceryCatalog'
import { guessSection, sectionById, sections } from '@/kondate/lib/sections'

/*
 * 品目の追加・編集（ボトムシート）。買い物リスト（kind="shopping"）と家にあるもの（kind="pantry"）で共通。
 * 品名は、打った文字に合う候補（家族が使った名前・よく買うもの）から選べる。一覧にないものは自由に入力できる。
 * 売り場は品名から推測し、自分で選び直したらそれを優先する。
 * 家にあるものは数量が必須（0 は「切れている」）。
 * 来週用だけ「毎週入れる」を選べる（weeklyOption）。
 */
export type ItemInput = {
  name: string
  quantity: number | null
  unit: string
  section: ShoppingSectionId
}

/** 編集する品目。weekly は「毎週入れる」のいまの値（来週用だけ） */
export type SheetItem = ItemInput & { weekly?: boolean }

// 数量だけ直すときは、別の端末で選んだ売り場を古い控えで上書きしない。
export function editFields(item: SheetItem, input: ItemInput) {
  const { section, ...rest } = input
  return section === item.section ? rest : input
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 編集する品目。null なら追加 */
  item: SheetItem | null
  /** weekly は weeklyOption のときだけ意味を持つ */
  onSave: (input: ItemInput, weekly: boolean) => void
  onDelete?: () => void
  kind?: 'shopping' | 'pantry'
  /** 追加のときの説明を変える（来週用など） */
  addHint?: string
  /** 「毎週入れる」を出す（来週用） */
  weeklyOption?: boolean
}

const units = ['個', '本', '袋', 'パック', '枚', 'g', 'kg', 'ml', 'L', '玉', '缶', '箱']

const texts = {
  shopping: {
    add: '品目を追加',
    edit: '品目を編集',
    addHint: '献立にない買い物（牛乳や日用品など）を追加します。',
    editHint: '数量や売り場を直せます。',
    name: '品名',
    namePlaceholder: '例: 牛乳',
    qty: '数量（任意）',
  },
  pantry: {
    add: '家にあるものを追加',
    edit: '家にあるものを編集',
    addHint:
      '家にある食材や調味料を登録します。数が0になると「切れています」と出て、買い物リストへ足せます。',
    editHint: '名前・数・売り場を直せます。',
    name: '名前',
    namePlaceholder: '例: 卵、しょうゆ',
    qty: '家にある数',
  },
}

export function ItemSheet({
  open,
  onOpenChange,
  item,
  onSave,
  onDelete,
  kind = 'shopping',
  addHint,
  weeklyOption = false,
}: Props) {
  const t = texts[kind]
  const [name, setName] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unit, setUnit] = useState('')
  const options = kind === 'shopping' ? shoppingAisles : sections
  const [section, setSection] = useState<ShoppingSectionId>(options[0].id)
  const selected = options.find((s) => s.id === section)
  const [sectionTouched, setSectionTouched] = useState(false)
  const [weekly, setWeekly] = useState(false)
  const ids = {
    name: useId(),
    qty: useId(),
    unit: useId(),
    section: useId(),
    units: useId(),
    weekly: useId(),
  }
  const used = useUsedItemNames()
  // 編集のときは、いまの名前のままなら候補を出さない
  const suggestions =
    item && name === item.name ? [] : suggestGroceries(name, used, name.trim() ? 8 : 6)

  // 在庫は日用品との連動に従来の分類を使う。買い物で選んだ売り場をそのまま在庫には渡さない。
  function sectionFor(name: string, hint?: ShoppingSectionId): ShoppingSectionId {
    if (kind === 'shopping') return aisleFor(name, hint)
    return hint && Object.hasOwn(sectionById, hint)
      ? hint
      : (catalogSection(name) ?? guessSection(name))
  }

  function changeName(value: string, sectionHint?: ShoppingSectionId) {
    setName(value)
    if (!item && !sectionTouched) setSection(sectionFor(value, sectionHint))
  }

  useEffect(() => {
    if (!open) return
    setName(item?.name ?? '')
    setQuantity(item?.quantity != null ? String(item.quantity) : kind === 'pantry' ? '1' : '')
    setUnit(item?.unit ?? '')
    setSection(
      kind === 'shopping'
        ? aisleFor(item?.name ?? '', item?.section)
        : (item?.section ?? 'produce'),
    )
    setSectionTouched(false)
    setWeekly(item?.weekly ?? false)
  }, [open, item, kind])

  const parsedQty = quantity.trim() === '' ? null : Number(quantity)
  const qtyInvalid =
    kind === 'pantry'
      ? parsedQty === null || !Number.isFinite(parsedQty) || parsedQty < 0
      : parsedQty !== null && (!Number.isFinite(parsedQty) || parsedQty <= 0)
  const canSave = name.trim().length > 0 && !qtyInvalid

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{item ? t.edit : t.add}</SheetTitle>
          <SheetDescription>{item ? t.editHint : (addHint ?? t.addHint)}</SheetDescription>
        </SheetHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!canSave) return
            // 旧端末の控えを編集中は、推測した表示だけで家族が選んだ売り場を上書きしない。
            const savedSection = item && !sectionTouched ? item.section : section
            onSave(
              { name: name.trim(), quantity: parsedQty, unit: unit.trim(), section: savedSection },
              weekly,
            )
            onOpenChange(false)
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.name} className="text-sm font-bold">
              {t.name}
            </label>
            <Input
              id={ids.name}
              value={name}
              maxLength={40}
              placeholder={t.namePlaceholder}
              autoComplete="off"
              onChange={(e) => changeName(e.target.value)}
            />
            {suggestions.length > 0 && (
              <div className="flex flex-col gap-1 pt-1">
                <p className="text-sm text-muted-foreground">
                  {name.trim() ? '候補（押すと入ります）' : 'よく使うもの'}
                </p>
                <ul aria-label="候補から選ぶ" className="flex flex-wrap gap-2">
                  {suggestions.map((sg) => (
                    <li key={sg.name}>
                      <button
                        type="button"
                        onClick={() => changeName(sg.name, sg.section)}
                        className="flex min-h-12 items-center gap-1 rounded-full border border-input bg-background px-4 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        <span aria-hidden>
                          {kind === 'shopping'
                            ? aisles[aisleFor(sg.name, sg.section)].emoji
                            : sectionById[sectionFor(sg.name, sg.section) as SectionId].emoji}
                        </span>
                        {sg.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={ids.qty} className="text-sm font-bold">
                {t.qty}
              </label>
              <Input
                id={ids.qty}
                value={quantity}
                inputMode="decimal"
                aria-invalid={qtyInvalid}
                placeholder="例: 2"
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={ids.unit} className="text-sm font-bold">
                単位
              </label>
              <Input
                id={ids.unit}
                value={unit}
                list={ids.units}
                maxLength={10}
                placeholder="例: 本"
                onChange={(e) => setUnit(e.target.value)}
              />
              <datalist id={ids.units}>
                {units.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.section} className="text-sm font-bold">
              売り場
            </label>
            <div className="relative flex min-h-12 items-center gap-2 rounded-md border border-input bg-card px-3 py-2 focus-within:ring-[3px] focus-within:ring-ring/50">
              <span aria-hidden>{selected?.emoji}</span>
              <span aria-hidden className="min-w-0 flex-1 text-balance text-base">
                {selected?.label}
              </span>
              <ChevronDown aria-hidden className="size-4 shrink-0" />
              <select
                id={ids.section}
                value={section}
                onChange={(e) => {
                  setSection(e.target.value as ShoppingSectionId)
                  setSectionTouched(true)
                }}
                className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
              >
                {options.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.emoji} {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {weeklyOption && (
            <div className="flex flex-col gap-1">
              <OnOffSwitch
                label="毎週入れる"
                checked={weekly}
                onChange={setWeekly}
                describedBy={ids.weekly}
              />
              <p id={ids.weekly} className="text-sm text-muted-foreground">
                オンなら今週分と来週用で別々にチェックできます。オフなら購入のチェックは両週で共通です。登録の変更や削除は両方の週に反映されます。
              </p>
            </div>
          )}
          <div className="flex gap-3 pt-1">
            {item && onDelete && (
              <Button
                type="button"
                variant="outline"
                className="text-destructive"
                onClick={() => {
                  onDelete()
                  onOpenChange(false)
                }}
              >
                <Trash2 aria-hidden />
                削除
              </Button>
            )}
            <Button type="submit" className="flex-1" disabled={!canSave}>
              {item ? '保存' : '追加する'}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  )
}
