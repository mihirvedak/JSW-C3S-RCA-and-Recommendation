/** What `UnsavedChangesProvider` shares, and the hook pages read it through. */

import { createContext, useContext } from 'react'

export interface UnsavedReport {
  /** What would be lost, in the words of the Save bar's summary. */
  summary: string
  discard: () => void
}

export interface UnsavedChangesValue {
  /** Settings calls this with its unsaved changes, or null once there are none. */
  report: (r: UnsavedReport | null) => void
  /** Runs `go` now, or after the reader agrees to leave the unsaved changes. */
  guard: (go: () => void) => void
  isDirty: boolean
}

export const UnsavedChangesContext = createContext<UnsavedChangesValue | null>(null)

export function useUnsavedChanges(): UnsavedChangesValue {
  const ctx = useContext(UnsavedChangesContext)
  if (!ctx) throw new Error('useUnsavedChanges() outside an UnsavedChangesProvider')
  return ctx
}
