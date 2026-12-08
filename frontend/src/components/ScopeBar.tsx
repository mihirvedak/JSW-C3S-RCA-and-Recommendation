/**
 * The time range above each view's content, with a control at its end (the Data sources toggle).
 * The line is chosen in the top bar.
 */

import type { ReactNode } from 'react'
import { TimeRangePicker } from './TimeRangePicker'
import type { TimeSelection } from '../hooks/useDashboardData'

export function ScopeBar({
  selection,
  onSelectionChange,
  windowStart,
  windowEnd,
  anchorMs,
  trailing,
}: {
  selection: TimeSelection
  onSelectionChange: (s: TimeSelection) => void
  windowStart: number | null
  windowEnd: number | null
  anchorMs: number | null
  /** A control shown at the end of the bar (the Data sources toggle). */
  trailing?: ReactNode
}) {
  return (
    <div className="scopebar" role="group" aria-label="Time range">
      <TimeRangePicker
        selection={selection}
        onChange={onSelectionChange}
        windowStart={windowStart}
        windowEnd={windowEnd}
        anchorMs={anchorMs}
      />
      {trailing ? <div className="scopebar__trailing">{trailing}</div> : null}
    </div>
  )
}
