/**
 * The leave guard, owned above the pages: Settings reports its unsaved changes here, and every
 * way out of the page asks first.
 *
 *   - Closing or reloading the tab: the browser's own "Leave site?" (`beforeunload`).
 *   - A link inside the app: `guard(go)` runs `go` at once when nothing is unsaved, otherwise asks
 *     "Leave without saving?" (the Confirmation pattern); Leave discards the draft, then goes.
 *
 * Pages read it through `useUnsavedChanges()` (unsaved-context.ts).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { LeaveDialog } from '../../components/shell/LeaveDialog'
import { UnsavedChangesContext } from './unsaved-context'
import type { UnsavedReport } from './unsaved-context'

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<UnsavedReport | null>(null)
  const [pending, setPending] = useState<(() => void) | null>(null)
  // The latest report, for `guard`, which must stay the same function across reports.
  const currentRef = useRef<UnsavedReport | null>(null)

  useEffect(() => {
    if (!current) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      // Older browsers need a value; the text itself is never shown.
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [current])

  const report = useCallback((r: UnsavedReport | null) => {
    currentRef.current = r
    setCurrent(r)
  }, [])

  const guard = useCallback((go: () => void) => {
    if (!currentRef.current) go()
    else setPending(() => go)
  }, [])

  const value = useMemo(() => ({ report, guard, isDirty: current != null }), [report, guard, current])

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      <LeaveDialog
        isOpen={pending != null}
        summary={current?.summary ?? ''}
        onStay={() => setPending(null)}
        onLeave={() => {
          const go = pending
          currentRef.current?.discard()
          report(null)
          setPending(null)
          go?.()
        }}
      />
    </UnsavedChangesContext.Provider>
  )
}
