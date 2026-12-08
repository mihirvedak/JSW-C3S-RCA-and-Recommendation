/**
 * One line of a row-format (v17) RCA card, laid out as the insight's row format specifies:
 *
 *   ① Fuel ash entering clinker      4.69 → 5.03 % of clinker  ↓ −0.34   → +1.25 % C3S
 *        Kiln-coal ash               2.37 → 2.62 % of clinker  ↓ −0.25   → +0.4 % C3S
 *
 * The label sits on the left, the numbers on the right; `actual → target unit`, then the arrow
 * and the deviation coloured by the row's own `level`, then the fitted effect on C3S. A
 * recommendation carries `move` (target − actual) in place of the deviation. A row with no
 * numbers shows its `text` on the right instead.
 *
 * The insight's `basis` (how a number was worked out, "basis: ash from the coal-flow change …")
 * and `note` (why a row sits where it does, "pushes C3S the other way (not a cause of this
 * event)") are read but not shown: the user asked for the cards without them (2026-12-08).
 *
 * Nothing here is computed: every number, sign and band is the insight's own. The only
 * arithmetic is choosing the arrow from the sign the insight already gave, and printing a pair
 * at one precision (`lib/rcaRowFormat.ts`). A band is printed as given; whether a value is
 * inside it is the row's own `level`, never judged here.
 */

import type { RcaRow } from '../services/rcaService'
import { arrow, decimalsOf, impact, pairDecimals, signed } from '../lib/rcaRowFormat'

/** `→ +1.1 % C3S`: the fitted effect, signed in the direction of C3S, never bare as "+0". */
function Impact({ value }: { value: number }) {
  return (
    <span className="rrow__impact" title="Fitted effect on C3S, in percentage points">
      → {impact(value)} % C3S
    </span>
  )
}

/** The precision a row's band is printed at: its pair's, else the band's own (at most 3 places). */
function bandDp(row: RcaRow, pairDp: number): number {
  if (row.actual != null && row.target != null) return pairDp
  const [lo, hi] = row.band ?? [0, 0]
  return Math.min(3, Math.max(decimalsOf(lo), decimalsOf(hi)))
}

function Row({ row, depth }: { row: RcaRow; depth: number }) {
  const numeric = row.actual != null && row.target != null
  const delta = row.move ?? row.deviation
  // A monitor-only row (clinker LSF) is never styled as a cause, whatever it carries.
  const level = row.monitorOnly ? 'neutral' : row.level
  const dp = numeric ? pairDecimals(row.actual as number, row.target as number) : 0
  // A recommendation states why its target is what it is ("lower ash 4.69 vs 5.03 % of clinker").
  // That is a reason, not a unit, so it reads under the row instead of crowding the numbers.
  const refBelow = row.move != null && row.ref != null

  return (
    <li className={`rrow rrow--${level} ${depth > 0 ? 'rrow--sub' : ''}`} data-level={level}>
      <div className="rrow__line">
        <span className="rrow__label">
          {row.rank != null && depth === 0 ? <span className="rrow__rank" aria-hidden="true">{row.rank}</span> : null}
          <span className="rrow__name">{row.label}</span>
          {row.events != null && row.events > 1 ? (
            <span className="rrow__events" title="Events of this shift that carried this row">
              {row.events} events
            </span>
          ) : null}
        </span>

        <span className="rrow__value">
          {numeric ? (
            <>
              <span className="rrow__numbers">
                {(row.actual as number).toFixed(dp)}
                <span aria-hidden="true"> → </span>
                <strong>{(row.target as number).toFixed(dp)}</strong>
                {row.unit ? <span className="rrow__unit"> {row.unit}</span> : null}
                {row.ref && !refBelow ? <span className="rrow__ref"> {row.ref}</span> : null}
              </span>
              {delta != null ? (
                <span
                  className="rrow__delta"
                  title={row.move != null ? 'The change to make' : 'Measured minus target'}
                >
                  <span aria-hidden="true">{arrow(delta)} </span>
                  {signed(delta, dp)}
                </span>
              ) : null}
            </>
          ) : row.text ? (
            <span className="rrow__text">{row.text}</span>
          ) : null}
          {row.impactC3s != null ? <Impact value={row.impactC3s} /> : null}
        </span>
      </div>

      {refBelow ? <p className="rrow__why">{row.ref}</p> : null}

      {row.band ? (
        <p className="rrow__band">
          {/* At the row's own precision: a band can arrive as 0.9299999999999999. */}
          Band {row.band[0].toFixed(bandDp(row, dp))} to {row.band[1].toFixed(bandDp(row, dp))}
          {row.unit ? ` ${row.unit}` : ''}
        </p>
      ) : null}

      {row.sub.length > 0 ? (
        <ul className="rrow__sub">
          {row.sub.map((child, i) => (
            <Row key={`${child.label}-${i}`} row={child} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

/** One section of a card: its rows in the insight's order. Empty renders nothing. */
export function RcaRows({ rows, className = '' }: { rows: readonly RcaRow[]; className?: string }) {
  if (rows.length === 0) return null
  return (
    <ul className={`rrows ${className}`}>
      {rows.map((row, i) => (
        <Row key={`${row.label}-${i}`} row={row} depth={0} />
      ))}
    </ul>
  )
}
