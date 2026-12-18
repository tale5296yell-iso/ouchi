import { Check, Undo2 } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'

import { memberInk } from '@/family/colors'
import {
  ApiError,
  type Budget,
  type KondateHousehold,
  type NgFood,
  useHousehold,
  useSaveHousehold,
} from '@/kondate/api'
import { AppHeader } from '@/kondate/components/AppHeader'
import { QueryBoundary } from '@/kondate/components/QueryBoundary'
import { Button } from '@/kondate/components/ui/button'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { toast } from '@/kondate/components/ui/sonner'
import { NgFoodsStep } from '@/kondate/features/household/NgFoodsStep'
import { cn } from '@/kondate/lib/utils'
import { AiUsageSummary } from './AiUsageSummary'

/*
 * こんだての設定と初回設定（K-3。旧 kondate-ui の SettingsPage・Onboarding）。
 * - 家族の名前・大人／子ども・色は、おうちの「暮らし」で変える。ここで変えるのは子どもの年齢だけ
 * - NG 食材（アレルギー・苦手）と、「NG 食材はない」の確認。どちらかが無いと献立に入れられない
 * - 1週間の食費の目安（AI の提案の条件）
 * 初回設定（onboarding）は同じ部品で、「はじめる」で保存し、見本のレシピが入る。
 */

export function SettingsPage({ onboarding = false }: { onboarding?: boolean }) {
  const household = useHousehold()
  return (
    <>
      <AppHeader
        title={onboarding ? 'こんだてをはじめる' : 'こんだての設定'}
        subtitle={onboarding ? '最初に1回だけ' : undefined}
      />
      {onboarding && (
        <p className="mb-4 text-muted-foreground">
          食べられないもの（アレルギー・苦手）を先に決めます。アレルギーの料理は献立に入れられなくなります。
        </p>
      )}
      <QueryBoundary
        query={household}
        loading={
          <div className="flex flex-col gap-3">
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
          </div>
        }
      >
        {(data) => <SettingsForm key={data.version} saved={data} onboarding={onboarding} />}
      </QueryBoundary>
    </>
  )
}

const budgets: Array<[Budget, string]> = [
  ['save', '節約'],
  ['normal', 'ふつう'],
  ['treat', 'ちょっと贅沢'],
]

const AGES = Array.from({ length: 18 }, (_, i) => i)

type Draft = {
  ngFoods: NgFood[]
  noNgFoodsConfirmed: boolean
  budget: Budget
  ages: Record<string, number | null>
}

function draftOf(h: KondateHousehold): Draft {
  return {
    ngFoods: h.ngFoods,
    noNgFoodsConfirmed: h.noNgFoodsConfirmed,
    budget: h.budget,
    ages: Object.fromEntries(h.members.filter((m) => m.kind === 'child').map((m) => [m.id, m.age])),
  }
}

function SettingsForm({ saved, onboarding }: { saved: KondateHousehold; onboarding: boolean }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(saved))
  const save = useSaveHousehold()
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const children = saved.members.filter((m) => m.kind === 'child')

  const dirty = onboarding || JSON.stringify(draft) !== JSON.stringify(draftOf(saved))
  const problem =
    draft.ngFoods.length > 0 || draft.noNgFoodsConfirmed
      ? null
      : '食べられないものを登録するか、「ありません」にチェックしてください'

  async function onSave() {
    try {
      await save.mutateAsync({
        version: saved.version,
        budget: draft.budget,
        ngFoods: draft.ngFoods,
        noNgFoodsConfirmed: draft.ngFoods.length === 0 && draft.noNgFoodsConfirmed,
        ages: draft.ages,
        onboard: onboarding || undefined,
      })
      toast(onboarding ? 'こんだてをはじめました' : '設定を保存しました')
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '保存できませんでした。もう一度お試しください')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Section id="kondate-settings-family" title={`家族（${saved.members.length}人）`}>
        <ul className="flex flex-wrap gap-2">
          {saved.members.map((m) => (
            <li
              key={m.id}
              className="flex min-h-11 items-center gap-2 rounded-full border bg-card py-1 pr-3 pl-1"
            >
              <span
                aria-hidden
                className="flex size-8 items-center justify-center rounded-full font-bold"
                style={{ backgroundColor: m.color, color: memberInk(m.color) }}
              >
                {[...m.name][0]}
              </span>
              {m.name}
              <span className="text-sm text-muted-foreground">
                {m.kind === 'child' ? '子ども' : '大人'}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          名前・色・家族の追加は、「暮らし」のタブで変えます。
        </p>
        {children.map((m) => (
          <AgeField
            key={m.id}
            name={m.name}
            value={draft.ages[m.id] ?? null}
            onChange={(age) => set({ ages: { ...draft.ages, [m.id]: age } })}
          />
        ))}
      </Section>

      <Section id="kondate-settings-ng" title="食べられないもの">
        <NgFoodsStep
          ngFoods={draft.ngFoods}
          onChange={(ngFoods) => set({ ngFoods })}
          noNgConfirmed={draft.noNgFoodsConfirmed}
          onConfirmNone={(noNgFoodsConfirmed) => set({ noNgFoodsConfirmed })}
          confirmRemove={!onboarding}
        />
      </Section>

      <Section id="kondate-settings-budget" title="1週間の食費の目安">
        <p className="text-muted-foreground">AI に献立を頼むときの、予算の初期値になります。</p>
        <fieldset className="grid grid-cols-3 gap-2">
          <legend className="sr-only">食費の目安</legend>
          {budgets.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={draft.budget === value}
              onClick={() => set({ budget: value })}
              className={cn(
                'flex min-h-12 items-center justify-center gap-1 rounded-md border px-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                draft.budget === value
                  ? 'border-primary bg-accent font-bold'
                  : 'border-input bg-card',
              )}
            >
              {draft.budget === value && <Check aria-hidden className="size-4" />}
              {label}
            </button>
          ))}
        </fieldset>
      </Section>

      {!onboarding && (
        <Section id="kondate-settings-ai" title="AI の使用額">
          <AiUsageSummary />
        </Section>
      )}

      {dirty && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-4 flex flex-col gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur">
          {problem && (
            <p role="alert" className="font-bold text-destructive">
              {problem}
            </p>
          )}
          <div className="flex gap-2">
            {!onboarding && (
              <Button variant="outline" onClick={() => setDraft(draftOf(saved))}>
                <Undo2 aria-hidden />
                変更をやめる
              </Button>
            )}
            <Button
              className="flex-1"
              disabled={problem !== null || save.isPending}
              onClick={() => void onSave()}
            >
              <Check aria-hidden />
              {onboarding ? 'はじめる' : '保存'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function AgeField({
  name,
  value,
  onChange,
}: {
  name: string
  value: number | null
  onChange: (age: number | null) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="font-bold">
        {name}の年齢
      </label>
      <select
        id={id}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className="h-12 rounded-md border border-input bg-card px-3"
      >
        <option value="">未登録</option>
        {AGES.map((i) => (
          <option key={i} value={i}>
            {i}歳
          </option>
        ))}
      </select>
    </div>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-bold">
        {title}
      </h2>
      {children}
    </section>
  )
}
