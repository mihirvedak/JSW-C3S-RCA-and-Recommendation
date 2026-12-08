/**
 * The account-wide sections: how the dashboard opens and reloads (saved with the settings), and the
 * change log.
 */

import type { AppSettings, ChangeLogEntry, OpeningRange } from '../../../types/config'
import { MIN_REFRESH_SECONDS, OPENING_RANGES } from '../../../types/config'
import { setDefaults } from '../../../lib/settings-model'
import { formatFull } from '../../../lib/time'
import { Muted, NumberField, Section, SettingsCard } from '../parts'
import { SelectField } from '../ui'

const RANGE_LABELS: Readonly<Record<OpeningRange, string>> = {
  '1h': 'Last 1 hour',
  '6h': 'Last 6 hours',
  '12h': 'Last 12 hours',
  '24h': 'Last 24 hours',
  '48h': 'Last 48 hours',
  '3d': 'Last 3 days',
  '7d': 'Last 7 days',
}

export function DisplaySection({
  settings,
  onChange,
  readOnly,
  errors,
  hidden,
}: {
  settings: AppSettings
  onChange: (next: AppSettings) => void
  readOnly: boolean
  errors: ReadonlyMap<string, string>
  hidden: boolean
}) {
  const { refreshSeconds, openingRange } = settings.defaults
  return (
    <Section id="display" title="Display" lead="How the dashboard opens and reloads, for everyone on this account." hidden={hidden}>
      <SettingsCard title="Dashboard">
        <div className="st-pair">
          <NumberField
            label="Reload a live range every"
            suffix="s"
            helpText={`At least ${MIN_REFRESH_SECONDS} seconds. A fixed range never reloads.`}
            value={refreshSeconds}
            isReadOnly={readOnly}
            errorText={errors.get('refreshSeconds')}
            onChange={(n) => onChange(setDefaults(settings, { refreshSeconds: n ?? Number.NaN }))}
          />
          <SelectField
            label="Open on"
            value={openingRange}
            isDisabled={readOnly}
            errorText={errors.get('openingRange')}
            options={OPENING_RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))}
            onChange={(value) => onChange(setDefaults(settings, { openingRange: value as OpeningRange }))}
          />
        </div>
      </SettingsCard>
    </Section>
  )
}

export function ChangeLogSection({ log, hidden }: { log: readonly ChangeLogEntry[]; hidden: boolean }) {
  return (
    <Section id="changelog" title="Change log" lead="Every save, newest first: when, who, and what changed. The last 50 are kept." hidden={hidden}>
      <SettingsCard title="Saves">
        {log.length === 0 ? (
          <Muted>Nothing has been saved yet.</Muted>
        ) : (
          <div className="st-table-wrap">
            <table className="st-table" aria-label="Change log">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Who</th>
                  <th scope="col">What changed</th>
                </tr>
              </thead>
              <tbody>
                {log.map((e, i) => (
                  <tr key={i}>
                    <td className="muted st-nowrap">
                      {formatFull(Date.parse(e.at))}
                    </td>
                    <td>{e.by}</td>
                    <th scope="row" className="st-wrap">
                      {e.summary}
                    </th>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SettingsCard>
    </Section>
  )
}
