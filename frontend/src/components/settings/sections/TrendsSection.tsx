/**
 * Trends: what Trend Analysis charts — the mapped roles by default, or the plant's own ordered
 * lists — and the sensors it never charts, even when an RCA names them.
 */

import type { LineConfig } from '../../../types/config'
import { ROLE_LABELS } from '../../../lib/line-readiness'
import { DEFAULT_TREND_ROLES, addRef, defaultTrendRefs, ensureListed, patchLine, setTrendList } from '../../../lib/settings-model'
import type { TrendList } from '../../../lib/settings-model'
import { RefList } from '../RefList'
import { Section, SettingsCard } from '../parts'
import { RadioGroup } from '../ui'

const LISTS: ReadonlyArray<{ which: TrendList; title: string; subtitle: string; defaults: string }> = [
  {
    which: 'processTrends',
    title: 'Process trends',
    subtitle: 'Minute data charted over the range and around an RCA event. The computed filling degree and cooler air are added when their inputs exist.',
    defaults: 'The mapped kiln-operation roles',
  },
  { which: 'labTrends', title: 'Laboratory trends', subtitle: 'Quality parameters charted over the selected range.', defaults: 'The mapped laboratory roles' },
]

export function TrendsSection({
  line,
  onChange,
  readOnly,
  hidden,
  isActive,
}: {
  line: LineConfig
  onChange: (next: LineConfig) => void
  readOnly: boolean
  hidden: boolean
  isActive: boolean
}) {
  return (
    <Section id="trends" title="Trends" lead="What Trend Analysis charts for this line, and in what order." hidden={hidden}>
      {LISTS.map(({ which, title, subtitle, defaults }) => {
        const custom = line[which]
        return (
          <SettingsCard key={which} title={title} subtitle={subtitle}>
            <div className="st-fields">
              <RadioGroup
                label="Charted"
                value={custom ? 'custom' : 'default'}
                isDisabled={readOnly}
                onChange={(value) => onChange(setTrendList(line, which, value === 'custom' ? defaultTrendRefs(line, which) : null))}
                options={[
                  { value: 'default', label: defaults, help: DEFAULT_TREND_ROLES[which].map((r) => ROLE_LABELS[r]).join(', ') },
                  { value: 'custom', label: "This plant's own list, in this order", help: 'Starts from what the default charts now.' },
                ]}
              />
              {custom ? (
                <RefList
                  line={line}
                  refs={custom}
                  ordered
                  onChange={(refs) => onChange(setTrendList(line, which, refs))}
                  onAdd={(pick) => {
                    const listed = ensureListed(line, pick)
                    onChange(setTrendList(listed, which, addRef(listed[which] ?? [], pick)))
                  }}
                  readOnly={readOnly}
                  addLabel="Add a trend"
                  pickerTitle={`Sensor for ${title.toLowerCase()}`}
                  emptyText="Nothing is charted until a sensor is added."
                  isActive={isActive}
                />
              ) : null}
            </div>
          </SettingsCard>
        )
      })}
      <SettingsCard title="Never charted" subtitle="Left off Trend Analysis even when an RCA names them.">
        <RefList
          line={line}
          refs={line.trendExcluded}
          onChange={(trendExcluded) => onChange(patchLine(line, { trendExcluded }))}
          onAdd={(pick) => {
            const listed = ensureListed(line, pick)
            onChange(patchLine(listed, { trendExcluded: addRef(listed.trendExcluded, pick) }))
          }}
          readOnly={readOnly}
          addLabel="Add a sensor"
          pickerTitle="Sensor never charted"
          emptyText="None."
          isActive={isActive}
        />
      </SettingsCard>
    </Section>
  )
}
