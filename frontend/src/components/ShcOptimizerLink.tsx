/**
 * Hand-off to the plant's SHC Optimizer, shown on a recommendation the insight sends there. It
 * opens in a new tab so the RCA stays on screen. A line with no optimizer set in Settings gets a
 * note instead of a dead link.
 *
 * A row-format (v17) card states the hand-off itself (`result.rca.rows.handoff`): whether to show
 * it, which part of the optimizer to open (`cooler_airflow`, `increase_tsr`,
 * `optimize_shc_golden_batch`, …) and the button's wording. The section is passed on in the link
 * (`lib/optimizerLink.ts`); the wording is the card's own and never made up here. A result from
 * before v17 gets the plain "Open SHC Optimizer".
 */

import { useLine } from '../config/LineContext'
import { optimizerHref } from '../lib/optimizerLink'

export function ShcOptimizerLink({
  section = null,
  label = null,
}: {
  /** The part of the optimizer the card points at. */
  section?: string | null
  /** The card's own wording, e.g. "Optimize SHC referred to Golden Batch". */
  label?: string | null
} = {}) {
  const line = useLine()
  const url = line.shcOptimizerUrl
  if (!url) {
    return (
      <span className="shc-link shc-link--none" title="No SHC Optimizer link is set for this line (Settings, General).">
        SHC Optimizer not configured for {line.name}
        {label ? ` (the insight asks for: ${label})` : ''}
      </span>
    )
  }
  return (
    <a
      className={`shc-link ${label ? 'shc-link--handoff' : ''}`}
      href={optimizerHref(url, section)}
      target="_blank"
      rel="noopener noreferrer"
      data-section={section ?? undefined}
    >
      {label ? `Proceed to the SHC optimizer → ${label}` : 'Open SHC Optimizer'}
      <span aria-hidden="true"> ↗</span>
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  )
}
