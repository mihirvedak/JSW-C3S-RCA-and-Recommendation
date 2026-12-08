/**
 * The line's parameter groups on Process Parameters: apply one with a click. Groups are set up by
 * the account's master user in Settings → Parameter groups, so this bar only applies them; the
 * way there is one click away.
 */

import { sameSet } from '../lib/paramGroups'
import type { ApplicableGroup } from '../hooks/useParameterGroups'
import { useUrlState } from '../services/url-state'

export function ParameterGroupsBar({
  groups,
  selected,
  onApply,
  lineId,
  labelOf,
}: {
  groups: readonly ApplicableGroup[]
  /** The current pick: the group it equals is marked as applied. */
  selected: readonly string[]
  onApply: (group: ApplicableGroup) => void
  lineId: string
  labelOf: (key: string) => string
}) {
  const url = useUrlState()
  const openSettings = () => url.navigate({ page: 'settings', line: lineId, tab: 'groups' })

  return (
    <div className="pgroups" role="region" aria-label="Parameter groups">
      <div className="pgroups__row">
        <span className="pgroups__label">Groups</span>
        {groups.length === 0 ? (
          <span className="pgroups__none">No parameter groups are set up for this line.</span>
        ) : (
          <ul className="pgroups__list">
            {groups.map((g) => {
              const applied = g.keys.length > 0 && sameSet(g.keys, selected)
              const usable = g.keys.length > 0
              return (
                <li key={g.id}>
                  <button
                    type="button"
                    className={`pgroups__chip ${applied ? 'is-active' : ''}`}
                    aria-pressed={applied}
                    disabled={!usable}
                    onClick={() => onApply(g)}
                    title={
                      usable
                        ? `${g.keys.map(labelOf).join(', ')}${g.missing ? ` (${g.missing} parameter${g.missing === 1 ? '' : 's'} this line no longer lists left out)` : ''}`
                        : 'None of this group’s parameters is listed on this line any more. Fix the group in Settings.'
                    }
                  >
                    {g.name}
                    <span className="pgroups__count">{g.keys.length}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        <button type="button" className="pgroups__settings" onClick={openSettings}>
          {groups.length === 0 ? 'Set up groups in Settings' : 'Edit groups in Settings'}
        </button>
      </div>
    </div>
  )
}
