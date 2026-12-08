/**
 * The Settings draft: one copy of the whole document being edited, and what happens to it when the
 * stored settings change underneath it.
 *
 * The draft is valid only for the stored settings it was started from (`base`, the same object the
 * provider holds). When the provider's settings are replaced (a save, a reload):
 *   - a draft with no unsaved edits simply restarts from the new settings;
 *   - a draft that already matches the new settings (the save that just landed) restarts too;
 *   - any other draft is set aside as an orphan, which the reader may restore onto the new
 *     settings (keeping the stored change log, never the old draft's) or discard.
 * `epoch` counts wholesale replacements, so editors keyed on it drop their local form state.
 */

import type { AppSettings } from '../types/config'
import { isSameContent } from './draft-diff'

export interface Orphan {
  value: AppSettings
  /** The stored settings the orphaned edits were made against. */
  base: AppSettings
}

export interface DraftState {
  base: AppSettings
  value: AppSettings
  epoch: number
  orphan: Orphan | null
}

export function startDraft(saved: AppSettings, epoch = 0): DraftState {
  return { base: saved, value: saved, epoch, orphan: null }
}

export const isDirty = (d: DraftState): boolean => d.value !== d.base && !isSameContent(d.value, d.base)

/** The draft for `saved`: the same draft while its base is `saved`, otherwise a restart (R1–R3 above). */
export function reconcileDraft(d: DraftState, saved: AppSettings): DraftState {
  if (d.base === saved) return d
  const orphan = isDirty(d) && !isSameContent(d.value, saved) ? { value: d.value, base: d.base } : d.orphan
  return { base: saved, value: saved, epoch: d.epoch + 1, orphan }
}

export function editDraft(d: DraftState, value: AppSettings): DraftState {
  return { ...d, value }
}

/** The stored settings again: unsaved edits dropped. */
export function discardDraft(d: DraftState): DraftState {
  return { base: d.base, value: d.base, epoch: d.epoch + 1, orphan: d.orphan }
}

/** Set-aside edits back as the draft, over the current stored settings, with the stored change log. */
export function restoreOrphan(d: DraftState): DraftState {
  if (!d.orphan) return d
  return { base: d.base, value: { ...d.orphan.value, changeLog: d.base.changeLog }, epoch: d.epoch + 1, orphan: null }
}

export function dropOrphan(d: DraftState): DraftState {
  return d.orphan ? { ...d, orphan: null } : d
}

/**
 * Undo for a discard: the discarded value comes back only while the stored settings are still the
 * ones it was discarded from.
 */
export function undoDiscard(d: DraftState, discarded: { value: AppSettings; base: AppSettings }): DraftState | null {
  if (d.base !== discarded.base) return null
  return { ...d, value: discarded.value, epoch: d.epoch + 1 }
}
