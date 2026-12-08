/**
 * Naming or editing one sensor of a device: a short form in a dialog, Cancel then Update. Its values
 * land in the draft.
 */

import { useState } from 'react'
import type { FormEvent } from 'react'
import type { DeviceSpec, SensorSpec } from '../../types/config'
import { sensorFromDraft } from './helpers'
import type { SensorDraft } from './helpers'
import { Button, Modal, RadioGroup, SelectField, TextField } from './ui'

const QUALITY: ReadonlyArray<{ value: SensorDraft['quality']; label: string; help: string }> = [
  { value: 'none', label: 'Not graded', help: 'No grading supplied.' },
  { value: 'usable', label: 'Usable', help: 'Fit for set points.' },
  { value: 'flag', label: 'Flag', help: 'Use with care.' },
  { value: 'unreliable', label: 'Unreliable', help: 'Not a set point.' },
  { value: 'drop', label: 'Drop', help: 'Left out of sums such as cooler air.' },
]

export function SensorModal({
  device,
  sensor,
  onCancel,
  onSave,
}: {
  device: DeviceSpec
  /** The sensor being edited; null when closed. */
  sensor: SensorDraft | null
  onCancel: () => void
  onSave: (s: SensorSpec) => void
}) {
  return (
    <Modal
      isOpen={sensor != null}
      onClose={onCancel}
      title={sensor?.name ? `Edit ${sensor.id}` : `Name ${sensor?.id ?? ''}`}
      subtitle={device.label || device.devID}
      footer={
        <>
          <Button label="Cancel" onClick={onCancel} />
          <Button variant="primary" type="submit" form="st-sensor" label="Update" />
        </>
      }
    >
      {sensor ? <SensorForm device={device} initial={sensor} onSave={onSave} /> : null}
    </Modal>
  )
}

function SensorForm({ device, initial, onSave }: { device: DeviceSpec; initial: SensorDraft; onSave: (s: SensorSpec) => void }) {
  const [d, setD] = useState(initial)
  const [error, setError] = useState<string | undefined>()
  const set = (patch: Partial<SensorDraft>) => setD((prev) => ({ ...prev, ...patch }))
  const groups = [...device.groups, ...(device.groups.some((g) => g.id === 'other') ? [] : [{ id: 'other', label: 'Other' }])]

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!d.name.trim()) return setError('Give the sensor its name, as the plant calls it.')
    onSave(sensorFromDraft(d))
  }

  return (
    <form id="st-sensor" noValidate onSubmit={submit} className="st-fields">
      <div className="st-pair">
        <TextField
          label="Name"
          isRequired
          value={d.name}
          errorText={error}
          onChange={(value) => {
            set({ name: value })
            setError(undefined)
          }}
        />
        <TextField label="Unit" placeholder="%, t/h, °C" value={d.unit} onChange={(value) => set({ unit: value })} />
      </div>
      <SelectField
        label="Group"
        helpText="Where the sensor is listed on the dashboard."
        value={d.group}
        options={[...groups, ...(groups.some((g) => g.id === d.group) ? [] : [{ id: d.group, label: d.group }])].map((g) => ({ value: g.id, label: g.label }))}
        onChange={(value) => set({ group: value || 'other' })}
      />
      <TextField label="Meaning" helpText="What the parameter is, in the plant's words." value={d.meaning} onChange={(value) => set({ meaning: value })} />
      <RadioGroup
        label="Signal grading"
        value={d.quality}
        onChange={(value) => set({ quality: value as SensorDraft['quality'] })}
        options={QUALITY.map((q) => ({ value: q.value, label: q.label, help: q.help }))}
      />
    </form>
  )
}
