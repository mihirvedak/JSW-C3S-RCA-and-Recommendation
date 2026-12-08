/**
 * Trend Analysis' Process Parameters: the line's parameter groups (set up in Settings) as this
 * line can apply them, and the viewer's current pick and chart mode, remembered in this browser
 * per line (see lib/paramGroups.ts).
 */

import { useMemo, useState } from 'react'
import type { LineModel } from '../config/lineModel'
import { applicableKeys, browserStorage, loadPick, savePick } from '../lib/paramGroups'
import type { StoredPick } from '../lib/paramGroups'

export interface ApplicableGroup {
  id: string
  name: string
  /** The group's parameters this line lists on a process device, in the group's order. */
  keys: string[]
  /** Parameters of the group the line no longer lists (left out, never guessed). */
  missing: number
}

/** The line's groups, each with the parameters it can compare here. */
export function useParameterGroups(line: LineModel, known: ReadonlySet<string>): ApplicableGroup[] {
  return useMemo(
    () =>
      line.parameterGroups.map((g) => {
        const keys = applicableKeys(g, known)
        return { id: g.id, name: g.name, keys, missing: g.keys.length - keys.length }
      }),
    [line, known],
  )
}

/** The current pick on this line, remembered across visits. Null until the viewer first picks. */
export function useStoredPick(lineKey: string): [StoredPick | null, (pick: StoredPick) => void] {
  const [state, setState] = useState(() => ({ lineKey, pick: loadPick(browserStorage(), lineKey) }))
  // Another line: its own pick.
  const current = state.lineKey === lineKey ? state : { lineKey, pick: loadPick(browserStorage(), lineKey) }
  if (current !== state) setState(current)
  const set = (pick: StoredPick) => {
    setState({ lineKey, pick })
    savePick(browserStorage(), lineKey, pick)
  }
  return [current.pick, set]
}
