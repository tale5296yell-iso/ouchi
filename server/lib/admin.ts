import type { Bindings } from '../env'

/** 最初の管理者のメール（秘密の値 ADMIN_EMAILS、カンマ区切り）。小文字にそろえる */
export function adminEmails(env: Pick<Bindings, 'ADMIN_EMAILS'>): string[] {
  return (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
}
