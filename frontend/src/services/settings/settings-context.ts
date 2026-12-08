/**
 * What `SettingsProvider` shares, and the hook pages read it through. Kept apart from the provider
 * component so the component file exports components only (fast refresh).
 */

import { createContext, useContext } from 'react'
import type { AppSettings, StoredSettings } from '../../types/config'
import type { AccountRole } from './settingsApi'

export type RoleState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; role: AccountRole }

export type SettingsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; settings: AppSettings; stored: StoredSettings | null }

export interface SettingsContextValue {
  state: SettingsState
  role: RoleState
  /** Ready settings, or null while loading or after a failed first load. */
  settings: AppSettings | null
  stored: StoredSettings | null
  /** True when the account has no Settings document yet. */
  firstRun: boolean
  /** A reload failed; the settings shown are the ones loaded before. */
  reloadError: string | null
  /** Who the line keys belong to: the document id, so two accounts never share a cache entry. */
  account: string
  reload: () => void
  /** Saves `next` with a change-log line; refuses unless the signed-in user is the master user. */
  save: (next: AppSettings, summary: string) => Promise<void>
}

export const SettingsContext = createContext<SettingsContextValue | null>(null)

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings() outside a SettingsProvider')
  return ctx
}
