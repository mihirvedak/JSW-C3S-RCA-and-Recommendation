/**
 * Limits: the plant's specification limits per quantity or sensor, its kiln-feed bin limit table
 * (imported from a c3s-bin-limits file), its kiln filling degree formula and the cooler fans whose
 * flows are summed.
 */

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { KilnFillingSpec, LineConfig } from '../../../types/config'
import { ROLE_LABELS } from '../../../lib/line-readiness'
import { ALL_ROLES } from '../../../lib/settings-defaults'
import {
  addRef,
  addSpecLimit,
  ensureListed,
  patchLine,
  referenceKilnFilling,
  removeSpecLimit,
  setKilnFilling,
  updateSpecLimit,
} from '../../../lib/settings-model'
import { applyBinLimits, readBinLimitsFile, summarizeBinLimits, writeBinLimitsFile } from '../../../lib/imports'
import { ImportField } from '../ImportCard'
import { RefList } from '../RefList'
import { SensorPickerDrawer } from '../SensorPicker'
import { Muted, NumberField, Section, SettingsCard } from '../parts'
import { downloadText, filterOptions, sensorText } from '../helpers'
import { Button, Combobox, IconButton, RadioGroup, TextField } from '../ui'

export function LimitsSection({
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
  const [pickingLimit, setPickingLimit] = useState(false)
  const kf = line.kilnFilling
  const setKf = (patch: (k: KilnFillingSpec) => KilnFillingSpec) => kf && onChange(setKilnFilling(line, patch(kf)))
  const bins = line.binLimits
  const [roleQuery, setRoleQuery] = useState('')
  const roleOptions = filterOptions(
    ALL_ROLES.map((r) => ({ value: r, title: ROLE_LABELS[r], description: line.roles[r] ? `${line.roles[r]!.devID} · ${line.roles[r]!.sensorId}` : 'Not mapped' })),
    roleQuery,
  )

  return (
    <Section id="limits" title="Limits" lead="What each reading is judged against, and the formulas the plant supplied." hidden={hidden}>
      <SettingsCard title="Specification limits" subtitle="LSL and USL per quantity or sensor, with where they come from. One side may stay open.">
        <div className="st-fields">
          {line.specLimits.length === 0 ? <Muted>No limits yet. Without them the compliance table falls back to the insight's own target bands for C3S and free lime.</Muted> : null}
          {line.specLimits.map((s, i) => (
            <div key={i} className="st-limit">
              <div className="st-limit__head">
                <span className="st-wrap">{s.role ? ROLE_LABELS[s.role] : s.ref ? sensorText(line, s.ref) : 'Unknown'}</span>
                {readOnly ? null : <IconButton icon={Trash2} label={`Remove the limit ${i + 1}`} onClick={() => onChange(removeSpecLimit(line, i))} />}
              </div>
              <div className="st-triple">
                <NumberField
                  label="LSL"
                  allowEmpty
                  value={s.lsl}
                  isReadOnly={readOnly}
                  errorText={errors.get(`specLimits.${i}.lsl`)}
                  onChange={(n) => onChange(updateSpecLimit(line, i, { lsl: n }))}
                />
                <NumberField
                  label="USL"
                  allowEmpty
                  value={s.usl}
                  isReadOnly={readOnly}
                  errorText={errors.get(`specLimits.${i}.usl`)}
                  onChange={(n) => onChange(updateSpecLimit(line, i, { usl: n }))}
                />
                <TextField
                  label="Basis"
                  placeholder="Plant: 43 ± 1.5"
                  value={s.basis ?? ''}
                  isReadOnly={readOnly}
                  onChange={(value) => onChange(updateSpecLimit(line, i, { basis: value.trim() ? value : null }))}
                />
              </div>
            </div>
          ))}
          {readOnly ? null : (
            <div className="st-row">
              <div className="st-grow">
                <Combobox
                  label="Add a limit for a quantity"
                  listLabel="Quantities"
                  placeholder="Search quantities"
                  inputValue={roleQuery}
                  onInputChange={setRoleQuery}
                  options={roleOptions}
                  onSelect={(r) => {
                    onChange(addSpecLimit(line, { role: r as (typeof ALL_ROLES)[number] }))
                    setRoleQuery('')
                  }}
                />
              </div>
              <Button label="Another sensor" leadingIcon={<Plus />} onClick={() => setPickingLimit(true)} />
            </div>
          )}
        </div>
      </SettingsCard>

      <SettingsCard title="Kiln-feed bin limits" subtitle="Process limits by kiln-feed band, from the plant's golden-period table.">
        <div className="st-fields">
          {errors.get('binLimits') ? <span className="st-err-text">{errors.get('binLimits')}</span> : null}
          {bins ? (
            <>
              <Muted>
                {`${bins.bins.length} bins on ${ROLE_LABELS[bins.binRole].toLowerCase()} (${bins.bins[0]?.min ?? '—'}–${bins.bins.at(-1)?.max ?? '—'}), ${bins.parameters.length} parameters. Good from ${bins.thresholds.good} % of time in range, attention from ${bins.thresholds.attention} %.${bins.source ? ` Source: ${bins.source}.` : ''}`}
              </Muted>
              <div className="st-actions st-actions--start">
                <Button size="sm" label="Export table" onClick={() => downloadText(`${line.id}.bin-limits.json`, writeBinLimitsFile(bins))} />
                {readOnly ? null : <Button variant="danger" size="sm" label="Remove table" onClick={() => onChange(patchLine(line, { binLimits: null }))} />}
              </div>
            </>
          ) : (
            <Muted>No bin table. Without it the compliance table judges laboratory rows only.</Muted>
          )}
          {readOnly ? null : (
            <ImportField
              label={bins ? 'Replace with a bin table' : 'Import a bin table'}
              helpText="A .json file of format c3s-bin-limits, version 1, up to 2 MB."
              read={readBinLimitsFile}
              preview={(spec) => {
                const sum = summarizeBinLimits(line, spec)
                return (
                  <Muted>
                    {`${sum.bins} bins, ${sum.parameters} parameters.${sum.unlisted.length ? ` Not listed on this line: ${sum.unlisted.join(', ')}.` : ''}${sum.replaces ? ` Replaces the table in use (${sum.replaces.bins} bins, ${sum.replaces.parameters} parameters).` : ''}`}
                  </Muted>
                )
              }}
              applyLabel="Apply bin table"
              onApply={(spec) => onChange(applyBinLimits(line, spec))}
              appliedMessage="Bin table applied. Save the settings to keep it."
            />
          )}
        </div>
      </SettingsCard>

      <SettingsCard title="Kiln filling degree" subtitle="filling % = anchor % × (feed ÷ anchor feed) × (anchor speed ÷ speed); needs the kiln feed and kiln speed roles.">
        <div className="st-fields">
          <RadioGroup
            label="Formula"
            value={kf ? 'used' : 'none'}
            isDisabled={readOnly}
            onChange={(value) => onChange(setKilnFilling(line, value === 'used' ? (kf ?? referenceKilnFilling()) : null))}
            options={[
              { value: 'none', label: 'Not used', help: 'No filling degree trend.' },
              { value: 'used', label: "This plant's formula", help: 'Starts from the reference values below.' },
            ]}
          />
          {kf ? (
            <>
              <div className="st-triple">
                <NumberField label="Anchor filling" suffix="%" value={kf.anchor.percent} isReadOnly={readOnly} errorText={errors.get('kilnFilling.anchor.percent')} onChange={(n) => setKf((k) => ({ ...k, anchor: { ...k.anchor, percent: n ?? Number.NaN } }))} />
                <NumberField label="Anchor kiln feed" suffix="t/h" value={kf.anchor.feed} isReadOnly={readOnly} errorText={errors.get('kilnFilling.anchor.feed')} onChange={(n) => setKf((k) => ({ ...k, anchor: { ...k.anchor, feed: n ?? Number.NaN } }))} />
                <NumberField label="Anchor kiln speed" suffix="rpm" value={kf.anchor.rpm} isReadOnly={readOnly} errorText={errors.get('kilnFilling.anchor.rpm')} onChange={(n) => setKf((k) => ({ ...k, anchor: { ...k.anchor, rpm: n ?? Number.NaN } }))} />
              </div>
              <div className="st-pair">
                <NumberField label="Normal band from" suffix="%" value={kf.norm.lo} isReadOnly={readOnly} errorText={errors.get('kilnFilling.norm.lo')} onChange={(n) => setKf((k) => ({ ...k, norm: { ...k.norm, lo: n ?? Number.NaN } }))} />
                <NumberField label="Normal band to" suffix="%" value={kf.norm.hi} isReadOnly={readOnly} errorText={errors.get('kilnFilling.norm.hi')} onChange={(n) => setKf((k) => ({ ...k, norm: { ...k.norm, hi: n ?? Number.NaN } }))} />
              </div>
              <div className="st-triple">
                <NumberField label="Flag above" suffix="%" value={kf.flagAbove} isReadOnly={readOnly} errorText={errors.get('kilnFilling.flagAbove')} onChange={(n) => setKf((k) => ({ ...k, flagAbove: n ?? Number.NaN }))} />
                <NumberField label="Speed target" suffix="%" helpText="The filling the speed advice aims at." value={kf.speedTarget} isReadOnly={readOnly} errorText={errors.get('kilnFilling.speedTarget')} onChange={(n) => setKf((k) => ({ ...k, speedTarget: n ?? Number.NaN }))} />
                <NumberField label="Stopped below" suffix="rpm" value={kf.minRpm} isReadOnly={readOnly} errorText={errors.get('kilnFilling.minRpm')} onChange={(n) => setKf((k) => ({ ...k, minRpm: n ?? Number.NaN }))} />
              </div>
              {readOnly ? null : (
                <div className="st-actions st-actions--start">
                  <Button size="sm" label="Reset to reference values" onClick={() => onChange(setKilnFilling(line, referenceKilnFilling()))} />
                </div>
              )}
              <Muted>Reference values: a worked example of 22.56 % at 448 t/h and 3.31 rpm, normal 14–16 %, flagged above 18 %. Replace them with this plant's own.</Muted>
            </>
          ) : null}
        </div>
      </SettingsCard>

      <SettingsCard title="Cooler fan flows" subtitle="Summed into one cooler air trend, at moments when every fan reports. Fans graded drop are left out.">
        <RefList
          line={line}
          refs={line.coolerFanFlows}
          onChange={(coolerFanFlows) => onChange(patchLine(line, { coolerFanFlows }))}
          onAdd={(pick) => {
            const listed = ensureListed(line, pick)
            onChange(patchLine(listed, { coolerFanFlows: addRef(listed.coolerFanFlows, pick) }))
          }}
          readOnly={readOnly}
          addLabel="Add a fan"
          pickerTitle="Cooler fan flow"
          emptyText="No cooler fans: the cooler air trend is not shown."
          isActive={isActive}
        />
      </SettingsCard>

      <SensorPickerDrawer
        isOpen={pickingLimit}
        title="Sensor for a specification limit"
        line={line}
        onClose={() => setPickingLimit(false)}
        onUse={(pick) => {
          onChange(addSpecLimit(ensureListed(line, pick), { ref: { devID: pick.devID, sensorId: pick.sensorId } }))
          setPickingLimit(false)
        }}
      />
    </Section>
  )
}
