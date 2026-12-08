/**
 * The latest moment the dashboard loads data for.
 *
 * A plant may ask for a cut-off (nothing after the last moment its model output is valid). Device
 * readings are then fetched only up to it, the "newest data" every preset and the 48-hour timeline
 * hang from is capped at it, and RCA events and shift summaries after it are left out. The cut-off is the selected line's (`LineConfig.dataEnd`, set in Settings) and is
 * applied with `applyDataEnd` whenever the line changes.
 *
 * The active cut-off is module state because the fetch layer (`deviceDataService`) clamps
 * every request and has no line in hand. One line is active at a time, so this is exact.
 */

import { wallClockToEpoch } from '../lib/time'

/**
 * A stored cut-off as epoch ms. Settings writes an ISO 8601 instant with its offset
 * ("2026-08-28T03:00:00+05:30"); a bare wall-clock ("2026-08-28T03:00") is read in the viewer's
 * zone. Anything else is no cut-off (Settings flags it).
 */
export function parseDataEnd(raw: string | null | undefined): number | null {
  const v = (raw ?? '').trim()
  if (!v) return null
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(v)) {
    const ms = Date.parse(v)
    return Number.isFinite(ms) ? ms : null
  }
  return wallClockToEpoch(v)
}

let active: number | null = null

/** Make a line's cut-off the active one. */
export function applyDataEnd(endMs: number | null): void {
  active = endMs
}

/** Epoch ms of the active cut-off, or null for none. */
export const dataEndMs = (): number | null => active

/** A window's end, never past the cut-off. */
export const clampEnd = (endMs: number): number => (active == null ? endMs : Math.min(endMs, active))

/** True when a moment is after the cut-off and must not be shown. */
export const afterCutoff = (ms: number | null): boolean => active != null && ms != null && ms > active
