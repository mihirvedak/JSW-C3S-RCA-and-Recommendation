/** The account's insights, as InsightsProvider holds them, and the hook that reads them. */

import { createContext, useContext } from 'react'
import type { InsightOption } from '../../services/settings/settingsApi'

export type InsightsState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; insights: InsightOption[] }

export const InsightsContext = createContext<{ state: InsightsState; reload: () => void } | null>(null)

export function useInsights() {
  const ctx = useContext(InsightsContext)
  if (!ctx) throw new Error('useInsights() outside an InsightsProvider')
  return ctx
}
