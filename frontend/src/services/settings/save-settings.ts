/**
 * Saving Settings: a conflict check, the write, and a read-back that proves what is stored.
 *
 *   1. Read the stored document again. It must still be the one this page loaded (same `_id`,
 *      same `updatedAt`, same newest change-log entry); otherwise someone saved elsewhere since,
 *      and writing now would silently undo their change. With no base (first save), a document
 *      that now exists is also a conflict.
 *   2. Create or update.
 *   3. Read back and compare, normalised and with sorted keys, against what was sent. The write's
 *      own answer is not trusted (an update route may answer with the old document).
 */

import type { AppSettings, ChangeLogEntry, StoredSettings } from '../../types/config'
import { CHANGE_LOG_LIMIT } from '../../types/config'
import { canonical, normalizeSettings } from '../../lib/settings-defaults'

export interface SettingsStore {
  read(): Promise<StoredSettings | null>
  create(config: AppSettings): Promise<void>
  update(id: string, config: AppSettings): Promise<void>
}

export class SettingsConflictError extends Error {
  constructor() {
    super('The settings were changed elsewhere since you opened them. Reload to see the current settings, then make your changes again.')
    this.name = 'SettingsConflictError'
  }
}

export class SettingsNotStoredError extends Error {
  constructor() {
    super('The platform accepted the save, but reading the settings back does not show your changes. Reload and check before saving again.')
    this.name = 'SettingsNotStoredError'
  }
}

const newestChange = (doc: StoredSettings): string => canonical(normalizeSettings(doc.config).changeLog[0] ?? null)

function sameDocument(a: StoredSettings, b: StoredSettings): boolean {
  return a._id === b._id && (a.updatedAt ?? null) === (b.updatedAt ?? null) && newestChange(a) === newestChange(b)
}

export async function writeSettings(store: SettingsStore, base: StoredSettings | null, config: AppSettings): Promise<StoredSettings> {
  const current = await store.read()
  if (base == null ? current != null : current == null || !sameDocument(current, base)) throw new SettingsConflictError()

  if (base == null) await store.create(config)
  else await store.update(base._id, config)

  const stored = await store.read()
  if (!stored || canonical(normalizeSettings(stored.config)) !== canonical(normalizeSettings(config))) throw new SettingsNotStoredError()
  return stored
}

/** The settings with a change-log line on top, the log capped at CHANGE_LOG_LIMIT. */
export function withChange(settings: AppSettings, entry: ChangeLogEntry): AppSettings {
  return { ...settings, changeLog: [entry, ...settings.changeLog].slice(0, CHANGE_LOG_LIMIT) }
}
