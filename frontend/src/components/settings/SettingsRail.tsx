/**
 * The Settings rail: the line picker and Add line on top, then the open line's sections and the
 * account's, each a button that opens its section.
 */

import { Plus } from 'lucide-react'
import type { AppSettings, LineConfig } from '../../types/config'
import { lineDraftState } from '../../lib/draft-diff'
import { ACCOUNT_SECTIONS, LINE_SECTIONS } from './helpers'
import type { SectionId } from './helpers'
import { Badge, Button, SelectField } from './ui'

export function SettingsRail({
  lines,
  saved,
  lineId,
  section,
  canEdit,
  problemCount,
  onLine,
  onSection,
  onAddLine,
}: {
  lines: readonly LineConfig[]
  saved: AppSettings | null
  lineId: string | null
  section: SectionId
  canEdit: boolean
  /** Problems the last Save found, by line and section (null for the account). */
  problemCount: (lineId: string | null, section: SectionId) => number
  onLine: (id: string) => void
  onSection: (section: SectionId) => void
  onAddLine: () => void
}) {
  const item = (lineKey: string | null, s: (typeof LINE_SECTIONS)[number], disabled = false) => {
    const n = problemCount(lineKey, s.id)
    const Icon = s.icon
    return (
      <button
        key={s.id}
        type="button"
        className={`st-rail__item${section === s.id ? ' is-active' : ''}`}
        aria-current={section === s.id ? 'page' : undefined}
        disabled={disabled}
        onClick={() => onSection(s.id)}
      >
        <Icon size={15} />
        {s.title}
        {n ? <Badge tone="low">{`${n} to fix`}</Badge> : null}
      </button>
    )
  }

  return (
    <aside className="panel st-rail">
      <div className="panel__head">
        <h2 className="panel__title">Settings</h2>
      </div>
      <div className="panel__body">
        <div className="st-rail__line">
          {lines.length ? (
            <SelectField
              label="Line"
              value={lineId ?? ''}
              onChange={(id) => id && onLine(id)}
              options={lines.map((l) => {
                const state = lineDraftState(saved, l)
                const mark = state === 'new' ? ' · new' : state === 'unchanged' ? '' : ' · edited'
                return { value: l.id, label: `${l.name || l.id}${l.plant ? ` (${l.plant})` : ''}${mark}` }
              })}
            />
          ) : null}
          {canEdit ? <Button size="sm" label="Add line" leadingIcon={<Plus />} onClick={onAddLine} /> : null}
        </div>
        <nav aria-label="Settings sections" className="st-rail__group">
          <h3 className="st-rail__heading">This line</h3>
          {LINE_SECTIONS.map((s) => item(lineId, s, !lineId))}
          {!lineId ? <span className="st-rail__hint">Add a line first.</span> : null}
          <h3 className="st-rail__heading">Account</h3>
          {ACCOUNT_SECTIONS.map((s) => item(null, s))}
        </nav>
      </div>
    </aside>
  )
}
