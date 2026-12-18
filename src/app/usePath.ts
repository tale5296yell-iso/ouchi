import { useCallback, useSyncExternalStore } from 'react'

/*
 * 小さな道案内。タブの数だけなので、ルーターの部品は入れない。
 * - タブの判定にはパス（pathname）だけを渡す。検索条件（?d=…&e=…）は useSearch で別に読む（U2-3。home-u2.md の 9章）
 * - 同じパスでも検索条件が変われば進む（/schedule → /schedule?d=… を検知する）
 * - ホームから予定の編集・追加へ移るとき（fromHome）は、ホームのスクロールの位置をメモリに残し、戻る操作で
 *   ホームに戻ったときだけ元の位置に戻す（sessionStorage は使わない）。タブの切り替えでホームに入るときは先頭
 */

function subscribe(listener: () => void): () => void {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

const getPath = () => window.location.pathname
const getSearch = () => window.location.search

/** ホームを離れたときの位置（戻る操作でホームに戻ったら使い、使ったら消す） */
let homeScroll: { y: number; expanded: boolean } | null = null

export type NavigateOptions = {
  /** ホームから移る（戻ったときに位置を戻す。移った先の「閉じる・保存」でホームに戻る） */
  fromHome?: boolean
  /** ホームへ戻るとき、先頭のやることの高さを保つ */
  todosExpanded?: boolean
  /** 今の履歴を置き換える（シートの履歴を、移った先で置き換える。戻るでシートを開き直さない） */
  replace?: boolean
}

export type Navigate = (to: string, options?: NavigateOptions) => void

export function usePath(): [string, Navigate] {
  const path = useSyncExternalStore(subscribe, getPath, getPath)
  const navigate = useCallback<Navigate>((to, options = {}) => {
    if (to === window.location.pathname + window.location.search) return
    if (options.fromHome && window.location.pathname === '/')
      homeScroll = { y: currentScrollY(), expanded: !!options.todosExpanded }
    else homeScroll = null
    const state = options.fromHome ? { fromHome: true } : null
    if (options.replace) window.history.replaceState(state, '', to)
    else window.history.pushState(state, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.scrollTo(0, 0)
  }, [])
  return [path, navigate]
}

/** 今のスクロールの位置。シートを開いている間は後ろの画面を固定している（body の top）ので、そこから読む */
function currentScrollY(): number {
  const body = document.body.style
  return body.position === 'fixed' ? -Number.parseFloat(body.top || '0') || 0 : window.scrollY
}

/** 今の検索条件（「?d=2026-12-19&e=…」）。同じパスの中の変化も検知する */
export function useSearch(): string {
  return useSyncExternalStore(subscribe, getSearch, getSearch)
}

/** 今の画面は、ホームから移ってきた物か（閉じる・保存の後に戻る操作でホームへ戻す） */
export const cameFromHome = () =>
  Boolean((window.history.state as { fromHome?: boolean } | null)?.fromHome)

/** 戻る操作でホームに戻ったときに、残しておいた位置を1回だけ取り出す */
export function takeHomeScroll() {
  const y = homeScroll
  homeScroll = null
  return y
}
