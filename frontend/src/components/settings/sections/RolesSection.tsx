/**
 * Roles: which sensor is each quantity the dashboard reasons about. The three C3S roles are needed
 * before the dashboard shows the line; every other role switches its feature on. Each role can
 * also carry the names the RCA insight uses for it, beside the wording rules in code.
 */

import { useMemo, useState } from 'react'
import type { LineConfig, Role, SensorRef } from '../../../types/config'
import { ROLE_GROUPS } from '../helpers'
import { REQUIRED_ROLES } from '../../../types/config'
import { ROLE_LABELS, lineProblems } from '../../../lib/line-readiness'
import { pickSensorForRole, setAliases, setRole } from '../../../lib/settings-model'
import { cleanNames } from '../../../lib/settings-defaults'
import { SensorField, SensorPickerDrawer } from '../SensorPicker'
import { Section, SettingsCard } from '../parts'
import { liveKey, useLiveValues } from '../useLiveValues'
import { Notice, TextField } from '../ui'

/**
 * Comma-separated names: the text stays as typed (a trailing comma, a half word) and the names it
 * reads as are passed on; new names from outside replace the text.
 */
function NamesField({ label, value, onChange, isReadOnly }: { label: string; value: readonly string[]; onChange: (text: string) => void; isReadOnly: boolean }) {
  const joined = value.join(', ')
  const [text, setText] = useState(joined)
  const [seen, setSeen] = useState(joined)
  if (seen !== joined) {
    setSeen(joined)
    if (cleanNames(text.split(',')).join(', ') !== joined) setText(joined)
  }
  return (
    <TextField
      label={label}
      helpText="Other names the RCA insight uses for this, separated by commas."
      value={text}
      isReadOnly={isReadOnly}
      onChange={(t) => {
        setText(t)
        setSeen(cleanNames(t.split(',')).join(', '))
        onChange(t)
      }}
    />
  )
}

export function RolesSection({
  line,
  onChange,
  readOnly,
  errors,
  hidden,
  isActive,
}: {
  line: LineConfig
  onChange: (next: LineConfig) => void
  readOnly: boolean
  errors: ReadonlyMap<string, string>
  hidden: boolean
  isActive: boolean
}) {
  const [picking, setPicking] = useState<Role | null>(null)
  const mapped = useMemo(() => Object.values(line.roles).filter((r): r is SensorRef => r != null), [line.roles])
  const live = useLiveValues(mapped, isActive)
  const missing = lineProblems(line).filter((p) => p.tab === 'roles' && p.blocking)

  return (
    <Section id="roles" title="Roles" lead="The sensor behind each quantity the dashboard reasons about. A role left unmapped switches its feature off." hidden={hidden}>
      {missing.length ? (
        <Notice tone="warn" title="The dashboard cannot show this line yet">
          {missing.map((p) => p.message).join(' ')}
        </Notice>
      ) : null}
      {live.failed.length ? (
        <Notice tone="warn">{`The latest readings could not be read from ${live.failed.join(', ')}.`}</Notice>
      ) : null}
      {ROLE_GROUPS.map((group) => (
        <SettingsCard key={group.title} title={group.title} subtitle={group.subtitle}>
          <div className="st-fields">
            {group.roles.map((role) => {
              const ref = line.roles[role] ?? null
              return (
                <SensorField
                  key={role}
                  label={ROLE_LABELS[role]}
                  marker={REQUIRED_ROLES.includes(role) ? 'Required' : undefined}
                  value={ref}
                  line={line}
                  live={ref ? live.values.get(liveKey(ref)) : undefined}
                  readOnly={readOnly}
                  errorText={errors.get(`roles.${role}`)}
                  onChoose={() => setPicking(role)}
                  onClear={() => onChange(setRole(line, role, null))}
                >
                  <NamesField
                    label={`Insight names for ${ROLE_LABELS[role]}`}
                    value={line.insightAliases[role] ?? []}
                    isReadOnly={readOnly}
                    onChange={(text) => onChange(setAliases(line, role, text))}
                  />
                </SensorField>
              )
            })}
          </div>
        </SettingsCard>
      ))}
      <SensorPickerDrawer
        isOpen={picking != null}
        title={picking ? `Sensor for ${ROLE_LABELS[picking]}` : 'Sensor'}
        line={line}
        onClose={() => setPicking(null)}
        onUse={(pick) => {
          if (picking) onChange(pickSensorForRole(line, picking, pick))
          setPicking(null)
        }}
      />
    </Section>
  )
}
