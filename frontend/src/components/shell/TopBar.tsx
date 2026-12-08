/**
 * The app's one bar, in the dashboard's own look: the kiln line's name with its plant under it on
 * the left, the line picker when the account has more than one line, the page's navigation (the
 * dashboard's view tabs, or the way back from Settings) on the bar's bottom edge, then Refresh and
 * Settings at the right.
 *
 * There is no Sign out: the app is opened from the IOsense launchpad, whose link signs the viewer
 * in (a new link replaces the stored session), and a session the platform rejects returns to the
 * sign-in gate by itself. How fresh the data is shows on the page (the "Feed is behind" notice and
 * the time picker's newest-data line), not in the bar.
 */

import type { ReactNode } from 'react'
import './shell.css'

export function TopBar({
  title,
  subtitle,
  nav,
  lineSelect,
  onRefresh,
  isRefreshing = false,
  onOpenSettings,
}: {
  /** The kiln line's name, or null before a line is known. */
  title: string | null
  /** The plant's name, shown under the line's. */
  subtitle?: string | null
  nav?: ReactNode
  lineSelect?: ReactNode
  onRefresh?: () => void
  isRefreshing?: boolean
  onOpenSettings?: () => void
}) {
  return (
    <header className="appbar">
      {title ? (
        <div className="appbar__titles">
          <h1 title={subtitle ? `${title} · ${subtitle}` : title}>{title}</h1>
          {subtitle ? <p className="appbar__plant">{subtitle}</p> : null}
        </div>
      ) : null}

      {lineSelect ? <div className="appbar__line">{lineSelect}</div> : null}

      {nav ? (
        <nav className="appbar__nav" aria-label="Views">
          {nav}
        </nav>
      ) : null}

      {onRefresh || onOpenSettings ? (
        <div className="appbar__actions">
          {onRefresh ? (
            <button
              type="button"
              className="btn btn--icon"
              onClick={onRefresh}
              disabled={isRefreshing}
              aria-label="Refresh data"
              title="Refresh"
            >
              <svg className={isRefreshing ? 'spin' : ''} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
            </button>
          ) : null}

          {onOpenSettings ? (
            <button type="button" className="btn btn--icon" onClick={onOpenSettings} aria-label="Settings" title="Settings">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
          ) : null}
        </div>
      ) : null}
    </header>
  )
}
