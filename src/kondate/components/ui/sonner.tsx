import { Toaster as Sonner, type ToasterProps, toast } from 'sonner'

/*
 * shadcn/ui の Sonner（トースト）。下のタブバーに重ならない位置に出す。
 * 「取り消す」ボタンは 48px 以上にする。
 * 画面の下の方（タブバーの上・入力欄・追加ボタン）に重なって押せなくなるので、すぐ消す（2026-11-29、ユーザーの要望）:
 * ふつうのお知らせは約1秒、「取り消す」つきは1.5秒。
 */
export const TOAST_MS = 1000
// E2E では「取り消す」を押す前にほかを確かめるので、長くする（.env.e2e の VITE_UNDO_TOAST_MS）
export const UNDO_TOAST_MS = Number(import.meta.env.VITE_UNDO_TOAST_MS ?? 1500)
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="bottom-center"
      duration={TOAST_MS}
      offset={{ bottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }}
      mobileOffset={{ bottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-[calc(100vw-2rem)] max-w-md items-center gap-3 rounded-lg bg-foreground py-2 pr-2 pl-4 text-background shadow-lg',
          title: 'flex-1 text-base',
          actionButton:
            'h-12 shrink-0 rounded-md px-4 font-bold text-background underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring',
          // 「あとで」など、もう一方の選択肢（下線なし）
          cancelButton:
            'h-12 shrink-0 rounded-md px-4 text-background outline-none focus-visible:ring-[3px] focus-visible:ring-ring',
        },
      }}
      {...props}
    />
  )
}

/** 取り消しつきのトースト（1.5秒）。プラン「主要フローと Undo」 */
function showUndoToast(message: string, onUndo: () => void) {
  toast(message, { duration: UNDO_TOAST_MS, action: { label: '取り消す', onClick: onUndo } })
}

export { showUndoToast, Toaster, toast }
