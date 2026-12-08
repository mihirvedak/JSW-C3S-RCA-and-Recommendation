/**
 * Recommendations for the selected RCA event, exactly as the insight gives them.
 *
 * Which part of the result is shown is the line's choice (Settings → Insight →
 * Recommendations key):
 *   - a named key (`rows.recommendations`, `brief.do`, `actions_detail`, …): that field of the
 *     result, exactly as the insight published it (`PublishedValueView`). A result that does not
 *     carry the key says so, and the automatic reading follows, so no event goes blank;
 *   - automatic (no key): a row-format (v17) result's recommendation rows, each the parameter
 *     with its current and recommended value and the move to make, and under it the step to take
 *     and what the insight expects; a result from before v17 is read from its sentences into
 *     parameter, current, suggested and limits (`lib/recommendations.ts`).
 *
 * The card's own hand-off to the SHC optimizer is the button under the list. Nothing here is
 * computed, sized or applied: these are the insight's recommendations for an engineer to validate.
 */

import { useLine } from '../config/LineContext'
import type { RcaFinding, RcaHandoff } from '../services/rcaService'
import { findingActions } from '../lib/recommendations'
import type { Action } from '../lib/recommendations'
import { EmptyState } from './primitives'
import { ShcOptimizerLink } from './ShcOptimizerLink'
import { RcaRows } from './RcaRows'
import { PublishedValueView } from './PublishedValueView'

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(1) : String(v))

function ActionRow({ a, showLink }: { a: Action; showLink: boolean }) {
  const numeric = a.from != null && a.to != null
  return (
    <li className={`rec__action ${a.hold ? 'is-hold' : ''}`}>
      <div className="rec__head">
        <span className="rec__param">{a.parameter || (a.hold ? 'Set points' : 'Action')}</span>
        {numeric ? (
          <span className="rec__values">
            <span title="Current value, as the insight states it">{fmt(a.from!)}</span>
            <span aria-hidden="true"> → </span>
            <strong title="Suggested value">{fmt(a.to!)}</strong>
            {a.unit ? <span className="muted"> {a.unit}</span> : null}
            {a.change ? <span className={`rec__delta ${a.to! >= a.from! ? 'is-up' : 'is-down'}`}>{a.change}</span> : null}
          </span>
        ) : null}
      </div>
      {a.lo != null && a.hi != null ? (
        <p className="rec__limits">
          Operating limits {fmt(a.lo)} to {fmt(a.hi)} {a.unit}
          {numeric && (a.to! < a.lo || a.to! > a.hi) ? (
            <strong className="rec__warn"> · suggested value is outside these limits</strong>
          ) : null}
        </p>
      ) : null}
      <p className="rec__text">{a.text}</p>
      {showLink && a.shcOptimizer ? <ShcOptimizerLink /> : null}
    </li>
  )
}

/** The card's own hand-off button, when it asks for one. */
function Handoff({ handoff }: { handoff: RcaHandoff | null }) {
  return handoff?.show ? (
    <div className="rec__handoff">
      <ShcOptimizerLink section={handoff.section} label={handoff.label} />
    </div>
  ) : null
}

/** A result from before v17: its recommendations read from the sentences, as they always were. */
function SentenceRecommendations({ finding }: { finding: RcaFinding }) {
  const actions = findingActions(finding)
  const moves = actions.filter((a) => !a.hold)
  // The card's own hand-off, when it states one, replaces the per-sentence wording test.
  const perAction = finding.handoff == null
  return (
    <>
      {moves.length === 0 ? (
        <p className="rec__none" role="note">
          <strong>No set-point change is recommended</strong> for this event.
        </p>
      ) : null}

      {actions.length > 0 ? (
        <ul className="rec__actions">
          {(moves.length > 0 ? moves : actions).map((a, i) => (
            <ActionRow key={`${a.parameter}|${i}`} a={a} showLink={perAction} />
          ))}
        </ul>
      ) : (
        <p className="muted small">The insight supplied no recommendation for this event.</p>
      )}

      {finding.outcomes.length > 0 ? (
        <section className="rec__section">
          <h4>Expected outcome</h4>
          <ul className="rca__items">
            {finding.outcomes.map((o) => (
              <li key={o.label}>
                <span className="rca__item-label">{o.label}</span>
                <span className="rca__item-text">{o.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Handoff handoff={finding.handoff} />
    </>
  )
}

/** No key chosen: the row-format recommendations, else the sentences. */
function AutomaticRecommendations({ finding }: { finding: RcaFinding }) {
  const rows = finding.rows
  if (!rows) return <SentenceRecommendations finding={finding} />
  return (
    <>
      {rows.recommendations.length === 0 ? (
        <p className="muted small">The insight supplied no recommendation for this event.</p>
      ) : (
        <RcaRows rows={rows.recommendations} className="rrows--recs" />
      )}
      <Handoff handoff={finding.handoff} />
    </>
  )
}

export function RecommendationsPanel({ finding }: { finding: RcaFinding | null }) {
  const line = useLine()
  if (!finding) return <EmptyState message="Select an RCA event to see its recommendations." />

  const key = line.recommendationKey
  // Read with the key now set (a result read under an earlier key is not this key's).
  const published = key && finding.published?.key === key ? finding.published : null

  return (
    <div className="rec">
      {key && published?.present ? (
        <>
          <p className="rec__source">
            As published under <code>{key}</code>
          </p>
          {published.value ? (
            <PublishedValueView value={published.value} />
          ) : (
            <p className="muted small">The insight published {key} empty for this event.</p>
          )}
          <Handoff handoff={finding.handoff} />
        </>
      ) : (
        <>
          {key ? (
            <p className="notice notice--warn rec__missing" role="note">
              This result has no <code>{key}</code>. Showing the recommendations read automatically.
            </p>
          ) : null}
          <AutomaticRecommendations finding={finding} />
        </>
      )}

      <p className="rec__foot">
        From the RCA insight. Nothing is applied automatically: validate with the process engineer before changing a
        set point.
      </p>
    </div>
  )
}
