/** Whether a media query matches now, kept current as the window changes. */

import { useSyncExternalStore } from 'react'

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', onChange)
      return () => mql.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** FDS's narrow edge: stacked actions and one-column layouts below 768px. */
export const NARROW = '(max-width: 767px)'
