/**
 * The account's own insights, listed once per visit to Settings, above the editors that remount
 * when the draft is replaced (playbook §9.3).
 */

import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { listInsights } from '../../services/settings/settingsApi'
import { InsightsContext } from './insights-context'
import type { InsightsState } from './insights-context'

export function InsightsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<InsightsState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    listInsights(controller.signal)
      .then((insights) => {
        if (!controller.signal.aborted) setState({ status: 'ready', insights })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
      })
    return () => controller.abort()
  }, [nonce])
  return (
    <InsightsContext.Provider
      value={{
        state,
        reload: () => {
          setState({ status: 'loading' })
          setNonce((n) => n + 1)
        },
      }}
    >
      {children}
    </InsightsContext.Provider>
  )
}
