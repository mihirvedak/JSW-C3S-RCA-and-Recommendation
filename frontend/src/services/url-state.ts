/**
 * View state in the address: which page, line, dashboard view and Settings section is open.
 *
 *   ?line=kiln-line&view=analysis            the dashboard
 *   ?page=settings&line=kiln-line&tab=roles  Settings
 *
 * Kept in the query string rather than the path so the static build needs no server rewrite.
 * Moving between pages adds a history entry (Back returns); changing the line, view or section
 * replaces the current one, so switching is instant and does not fill the history.
 */

import { useCallback, useSyncExternalStore } from 'react'

export type Page = 'dashboard' | 'settings'
export type DashboardView = 'executive' | 'analysis' | 'trend'

export const DASHBOARD_VIEWS: ReadonlyArray<{ id: DashboardView; label: string }> = [
  { id: 'executive', label: 'Executive View' },
  { id: 'analysis', label: 'C3S and Free Lime Analysis' },
  { id: 'trend', label: 'Trend Analysis' },
]

export interface UrlState {
  page: Page
  line: string | null
  view: DashboardView
  /** The Settings section; any text, checked against the sections by Settings. */
  tab: string | null
}

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}

const getSearch = () => window.location.search

export function readUrlState(search: string): UrlState {
  const p = new URLSearchParams(search)
  const view = p.get('view')
  return {
    page: p.get('page') === 'settings' ? 'settings' : 'dashboard',
    line: p.get('line') || null,
    view: view === 'analysis' || view === 'trend' ? view : 'executive',
    tab: p.get('tab') || null,
  }
}

/** The address for a state; parameters at their defaults are left out. */
export function urlFor(state: Partial<UrlState>, base: UrlState): string {
  const s = { ...base, ...state }
  const p = new URLSearchParams()
  if (s.page === 'settings') p.set('page', 'settings')
  if (s.line) p.set('line', s.line)
  if (s.page === 'dashboard' && s.view !== 'executive') p.set('view', s.view)
  if (s.page === 'settings' && s.tab) p.set('tab', s.tab)
  const q = p.toString()
  return `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`
}

export function useUrlState() {
  const search = useSyncExternalStore(subscribe, getSearch, () => '')
  const state = readUrlState(search)

  /** A page change: a new history entry. */
  const navigate = useCallback((next: Partial<UrlState>) => {
    window.history.pushState(null, '', urlFor(next, readUrlState(window.location.search)))
    emit()
  }, [])

  /** The same page in another line, view or section: the current entry is replaced. */
  const replace = useCallback((next: Partial<UrlState>) => {
    window.history.replaceState(null, '', urlFor(next, readUrlState(window.location.search)))
    emit()
  }, [])

  return { ...state, navigate, replace }
}
