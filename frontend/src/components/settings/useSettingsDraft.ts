/**
 * The draft of the whole Settings document, kept against the stored settings the provider holds
 * (see `lib/settings-draft.ts` for the rules). The draft follows the stored settings during render,
 * so an old draft never stays on screen for a frame after a save or a reload.
 */

import { useState } from 'react'
import type { AppSettings } from '../../types/config'
import { discardDraft, dropOrphan, editDraft, isDirty, reconcileDraft, restoreOrphan, startDraft, undoDiscard } from '../../lib/settings-draft'
import type { DraftState } from '../../lib/settings-draft'

export interface Discarded {
  value: AppSettings
  base: AppSettings
}

export function useSettingsDraft(saved: AppSettings | null) {
  const [state, setState] = useState<DraftState | null>(() => (saved ? startDraft(saved) : null))

  let draft = state
  if (saved && (!draft || draft.base !== saved)) {
    // Adjusting state while rendering, for new stored settings (React's documented way).
    draft = draft ? reconcileDraft(draft, saved) : startDraft(saved)
    setState(draft)
  }

  const current = draft
  return {
    draft: current,
    dirty: current ? isDirty(current) : false,
    edit: (fn: (value: AppSettings) => AppSettings) => setState((d) => (d ? editDraft(d, fn(d.value)) : d)),
    /** Drops the unsaved edits; returns what Undo needs. */
    discard: (): Discarded | null => {
      if (!current) return null
      setState(discardDraft(current))
      return { value: current.value, base: current.base }
    },
    /** Brings discarded edits back, if the stored settings did not change since; false otherwise. */
    undo: (discarded: Discarded): boolean => {
      if (!current) return false
      const next = undoDiscard(current, discarded)
      if (next) setState(next)
      return next != null
    },
    restore: () => current && setState(restoreOrphan(current)),
    dropOrphan: () => current && setState(dropOrphan(current)),
  }
}
