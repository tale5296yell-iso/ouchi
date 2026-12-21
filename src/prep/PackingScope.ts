import { createContext, useContext } from 'react'

/** 予定を見ていた本人・所属のまま持ち物を扱う。 */
export const PackingScope = createContext<{
  userId: string
  memberId: string
  familyId: string
  onMismatch?: () => void
} | null>(null)
export function usePackingScope() {
  return useContext(PackingScope)
}
