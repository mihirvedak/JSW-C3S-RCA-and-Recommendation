/**
 * General: the line's name and plant, its data cut-off and SHC Optimizer link, its shift pattern,
 * the plausible C3S range, a whole line in or out as a file, and deleting the line.
 */

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { LineConfig } from '../../../types/config'
import { DEFAULT_SHIFTS } from '../../../config/shifts'
import { DISPLAY_TIMEZONE } from '../../../lib/time'
import { readLineFile, summarizeLine, writeLineFile } from '../../../lib/imports'
import { addShift, cutoffText, cutoffValue, patchLine, resetPlausibility, setShifts, updateShift } from '../../../lib/settings-model'
import { ImportField } from '../ImportCard'
import { Muted, NumberField, Section, SettingsCard } from '../parts'
import { downloadText } from '../helpers'
import { Button, IconButton, RadioGroup, TextField } from '../ui'

function CutoffField({ value, onChange, errorText, isReadOnly }: { value: string | null; onChange: (v: string | null) => void; errorText?: string; isReadOnly: boolean }) {
  const [text, setText] = useState(() => cutoffText(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (cutoffValue(text) !== value) setText(cutoffText(value))
  }
  return (
    <TextField
      label="Data cut-off"
      placeholder="YYYY-MM-DD HH:mm"
      helpText={`Nothing after this moment is loaded. Your time (${DISPLAY_TIMEZONE}); leave it empty to load everything.`}
      value={text}
      isReadOnly={isReadOnly}
      errorText={errorText}
      onChange={(t) => {
        setText(t)
        const next = cutoffValue(t)
        setSeen(next)
        onChange(next)
      }}
    />
  )
}

export function GeneralSection({
  line,
  onChange,
  readOnly,
  errors,
  hidden,
  onImport,
  onDelete,
}: {
  line: LineConfig
  onChange: (next: LineConfig) => void
  readOnly: boolean
  errors: ReadonlyMap<string, string>
  hidden: boolean
  onImport: (imported: LineConfig, replace: boolean) => void
  onDelete: () => void
}) {
  const [importMode, setImportMode] = useState<'add' | 'replace'>('add')
  const custom = line.shifts != null
  const shifts = line.shifts ?? []

  return (
    <Section id="general" title="General" lead="The line's name, where its data stops, its shifts and the readings that cannot be C3S." hidden={hidden}>
      <SettingsCard title="Line">
        <div className="st-pair">
          <TextField
            label="Line name"
            isRequired
            value={line.name}
            isReadOnly={readOnly}
            errorText={errors.get('name')}
            onChange={(value) => onChange(patchLine(line, { name: value }))}
          />
          <TextField
            label="Plant"
            helpText="Shown beside the line name on the dashboard."
            value={line.plant}
            isReadOnly={readOnly}
            onChange={(value) => onChange(patchLine(line, { plant: value }))}
          />
        </div>
      </SettingsCard>

      <SettingsCard title="Data and links">
        <div className="st-fields">
          <CutoffField value={line.dataEnd} isReadOnly={readOnly} errorText={errors.get('dataEnd')} onChange={(dataEnd) => onChange(patchLine(line, { dataEnd }))} />
          <TextField
            label="SHC Optimizer link"
            type="url"
            placeholder="https://iosense.io/launchpad/view?id=…"
            helpText="Opened from a recommendation that calls for SHC optimisation. Leave it empty for no link."
            value={line.shcOptimizerUrl ?? ''}
            isReadOnly={readOnly}
            errorText={errors.get('shcOptimizerUrl')}
            onChange={(value) => onChange(patchLine(line, { shcOptimizerUrl: value.trim() || null }))}
          />
        </div>
      </SettingsCard>

      <SettingsCard title="Shift pattern" subtitle="Shift summaries and the shift report follow it, in each viewer's own time.">
        <div className="st-fields">
          <RadioGroup
            label="Shifts"
            value={custom ? 'custom' : 'default'}
            isDisabled={readOnly}
            onChange={(value) => onChange(setShifts(line, value === 'custom' ? DEFAULT_SHIFTS.map((s) => ({ ...s })) : null))}
            errorText={errors.get('shifts')}
            options={[
              { value: 'default', label: 'Default pattern', help: 'A 06:00–14:00, B 14:00–22:00, C 22:00–06:00' },
              { value: 'custom', label: "This plant's own shifts", help: 'Name each shift and give its start and end; an end at or before the start runs into the next day.' },
            ]}
          />
          {custom
            ? shifts.map((s, i) => (
                <div key={i} className="st-row">
                  <div className="st-triple st-grow">
                    <TextField
                      label="Shift"
                      value={s.id}
                      isReadOnly={readOnly}
                      errorText={errors.get(`shifts.${i}.id`)}
                      onChange={(value) => onChange(setShifts(line, updateShift(shifts, i, { id: value })))}
                    />
                    <TextField
                      label="Starts"
                      placeholder="HH:mm"
                      value={s.start}
                      isReadOnly={readOnly}
                      errorText={errors.get(`shifts.${i}.start`)}
                      onChange={(value) => onChange(setShifts(line, updateShift(shifts, i, { start: value.trim() })))}
                    />
                    <TextField
                      label="Ends"
                      placeholder="HH:mm"
                      value={s.end}
                      isReadOnly={readOnly}
                      errorText={errors.get(`shifts.${i}.end`)}
                      onChange={(value) => onChange(setShifts(line, updateShift(shifts, i, { end: value.trim() })))}
                    />
                  </div>
                  {readOnly ? null : (
                    <IconButton icon={Trash2} label={`Remove shift ${s.id || i + 1}`} onClick={() => onChange(setShifts(line, shifts.filter((_, j) => j !== i)))} />
                  )}
                </div>
              ))
            : null}
          {custom && !readOnly ? (
            <div className="st-actions st-actions--start">
              <Button size="sm" label="Add shift" leadingIcon={<Plus />} onClick={() => onChange(setShifts(line, addShift(shifts)))} />
            </div>
          ) : null}
        </div>
      </SettingsCard>

      <SettingsCard title="Plausible C3S" subtitle="A laboratory or predicted C3S outside the range, or a prediction above the cap, is treated as missing.">
        <div className="st-fields">
          <div className="st-triple">
            <NumberField
              label="Lowest C3S"
              suffix="%"
              value={line.c3sRange.min}
              isReadOnly={readOnly}
              errorText={errors.get('c3sRange.min')}
              onChange={(n) => onChange(patchLine(line, { c3sRange: { ...line.c3sRange, min: n ?? Number.NaN } }))}
            />
            <NumberField
              label="Highest C3S"
              suffix="%"
              value={line.c3sRange.max}
              isReadOnly={readOnly}
              errorText={errors.get('c3sRange.max')}
              onChange={(n) => onChange(patchLine(line, { c3sRange: { ...line.c3sRange, max: n ?? Number.NaN } }))}
            />
            <NumberField
              label="Prediction cap"
              suffix="%"
              value={line.predictedC3SMax}
              isReadOnly={readOnly}
              errorText={errors.get('predictedC3SMax')}
              onChange={(n) => onChange(patchLine(line, { predictedC3SMax: n ?? Number.NaN }))}
            />
          </div>
          {readOnly ? null : (
            <div className="st-actions st-actions--start">
              <Button size="sm" label="Reset to reference values" onClick={() => onChange(resetPlausibility(line))} />
            </div>
          )}
          <Muted>Reference values: 0–80 %, no extra cap on predictions.</Muted>
        </div>
      </SettingsCard>

      <SettingsCard title="Line set-up file" subtitle="Everything set for this line, as one c3s-line file.">
        <div className="st-fields">
          {readOnly ? null : (
            <ImportField
              label="Import a line set-up"
              helpText="A .json file of format c3s-line, version 1, up to 2 MB."
              read={readLineFile}
              preview={(imported) => {
                const sum = summarizeLine(imported)
                return (
                  <div className="st-fields">
                    <Muted>
                      {`${imported.name || 'Unnamed line'}${imported.plant ? ` (${imported.plant})` : ''}: ${sum.devices} devices, ${sum.sensors} sensors, ${sum.roles} roles, ${sum.specLimits} specification limits, ${sum.bins} kiln-feed bins, insight ${sum.insight ?? 'none'}.`}
                    </Muted>
                    <RadioGroup
                      label="Use it"
                      value={importMode}
                      onChange={(value) => setImportMode(value as 'add' | 'replace')}
                      options={[
                        { value: 'add', label: 'As a new line', help: 'This line stays as it is.' },
                        { value: 'replace', label: `In place of ${line.name || 'this line'}`, help: `Everything set for ${line.name || 'this line'} is replaced; its link stays the same.` },
                      ]}
                    />
                  </div>
                )
              }}
              applyLabel="Apply line set-up"
              onApply={(imported) => onImport(imported, importMode === 'replace')}
              appliedMessage="Line set-up applied. Save the settings to keep it."
            />
          )}
          <div className="st-actions st-actions--start">
            <Button size="sm" label="Export line" onClick={() => downloadText(`${line.id}.line.json`, writeLineFile(line))} />
          </div>
        </div>
      </SettingsCard>

      {readOnly ? null : (
        <SettingsCard title="Delete this line">
          <div className="st-fields">
            <Muted>The line and everything set for it are removed from the draft, and deleted for everyone when you save.</Muted>
            <div className="st-actions st-actions--start">
              <Button variant="danger" size="sm" label="Delete line" leadingIcon={<Trash2 />} onClick={onDelete} />
            </div>
          </div>
        </SettingsCard>
      )}
    </Section>
  )
}
