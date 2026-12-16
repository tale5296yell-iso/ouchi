import { useSyncExternalStore } from 'react'

/*
 * Service Worker の状態（新しい版があるか、オフラインで開けるようになったか）。
 * 登録は register.ts、表示は PwaToasts.tsx と設定画面。
 */

export type UpdateState = {
  /** 新しい版が待っている */
  needRefresh: boolean
  /** 画面のファイルを端末に保存し終えた（初回だけ） */
  offlineReady: boolean
  /** トーストで「あとで」を選んだ（このページを開いている間だけ覚える） */
  postponed: boolean
}

let state: UpdateState = { needRefresh: false, offlineReady: false, postponed: false }
let apply: (() => Promise<void>) | null = null
const listeners = new Set<() => void>()

export function setUpdateState(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}

export function getUpdateState(): UpdateState {
  return state
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(subscribe, getUpdateState, getUpdateState)
}

/** register.ts が、待っている版に切り替える関数を渡す */
export function setUpdateHandler(fn: (() => Promise<void>) | null): void {
  apply = fn
}

/** 新しい版に切り替えて読み込み直す */
export async function applyUpdate(): Promise<void> {
  if (apply) await apply()
  else window.location.reload()
}

/** テスト用 */
export function resetUpdateStateForTest(patch: Partial<UpdateState> = {}): void {
  apply = null
  setUpdateState({ needRefresh: false, offlineReady: false, postponed: false, ...patch })
}
