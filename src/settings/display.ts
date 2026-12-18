import { useSyncExternalStore } from 'react'

const keys = { first: 'ouchi:home-first', size: 'ouchi:todo-size', theme: 'ouchi:theme' }
type Display = {
  theme: 'light' | 'dark' | 'system'
  first: 'schedule' | 'todo' | 'dinner'
  size: 'normal' | 'small'
}
const defaults: Display = { first: 'schedule', size: 'normal', theme: 'light' }
type Field = keyof Display

// このタブで開いたときに一度だけ読む。別タブの変更で、操作中の欄や戻る先を動かさない。
// 保存できないときも、暮らしとホームの行き来で選択や注意が消えないようにする。
let state: (Display & { unsaved: boolean }) | undefined
const failed = new Set<Field>()
const listeners = new Set<() => void>()

function read(field: Field) {
  try {
    return localStorage.getItem(keys[field])
  } catch {
    failed.add(field)
    return null
  }
}

function getState() {
  if (!state) {
    const first = read('first')
    const size = read('size')
    const theme = read('theme')
    state = {
      theme: theme === 'dark' || theme === 'system' ? theme : defaults.theme,
      first: first === 'todo' || first === 'dinner' ? first : defaults.first,
      size: size === 'small' ? size : defaults.size,
      unsaved: failed.size > 0,
    }
  }
  return state
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useDisplay() {
  return useSyncExternalStore(subscribe, getState, getState)
}

// 項目ごとに扱う。他の項目が保存できても、失敗した項目の注意を取り消さない。
function save(field: Field, value?: string) {
  try {
    if (value === undefined) localStorage.removeItem(keys[field])
    else localStorage.setItem(keys[field], value)
    failed.delete(field)
  } catch {
    failed.add(field)
  }
}

function update(display: Display) {
  state = { ...display, unsaved: failed.size > 0 }
  for (const listener of listeners) listener()
}

export function setDisplay<K extends Field>(field: K, value: Display[K]) {
  const current = getState()
  save(field, value)
  update({ ...current, [field]: value })
}

export function resetDisplay() {
  save('first')
  save('size')
  save('theme')
  update(defaults)
}
