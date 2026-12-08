/**
 * Adding a device to a line: one step in a dialog.
 * The device is found in the account, read as laboratory or process data, and can start with the
 * sensors IOsense names for it; unnamed tags are listed as unnamed, never given a guessed name.
 */

import { useState } from 'react'
import type { FormEvent } from 'react'
import type { DeviceKind, DeviceSpec, LineConfig } from '../../types/config'
import { deviceFromIosense } from '../../lib/settings-model'
import { newDevice } from '../../lib/settings-defaults'
import { DeviceAutoComplete } from './DeviceSearch'
import { useDeviceSearch } from './useDeviceSearch'
import { Button, Checkbox, Modal, RadioGroup, TextField } from './ui'

export function AddDeviceModal({ isOpen, line, onCancel, onAdd }: { isOpen: boolean; line: LineConfig; onCancel: () => void; onAdd: (device: DeviceSpec) => void }) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      title="Add a device"
      subtitle={`To ${line.name || 'this line'}`}
      footer={
        <>
          <Button label="Cancel" onClick={onCancel} />
          <Button variant="primary" type="submit" form="st-add-device" label="Add device" />
        </>
      }
    >
      <AddDeviceForm line={line} onAdd={onAdd} />
    </Modal>
  )
}

function AddDeviceForm({ line, onAdd }: { line: LineConfig; onAdd: (device: DeviceSpec) => void }) {
  const [devID, setDevID] = useState<string | null>(null)
  const [kind, setKind] = useState<DeviceKind | ''>('')
  const [label, setLabel] = useState('')
  const [withSensors, setWithSensors] = useState(true)
  const [errors, setErrors] = useState<{ device?: string; kind?: string }>({})
  const search = useDeviceSearch([], devID, true)
  const option = devID ? search.known.get(devID) : undefined

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const next: typeof errors = {}
    if (!devID) next.device = 'Find the device in the account and pick it.'
    else if (line.devices.some((d) => d.devID === devID)) next.device = `${devID} is already on this line.`
    if (!kind) next.kind = 'Choose how the device is read.'
    setErrors(next)
    if (next.device || next.kind || !devID || !kind) return
    const name = label.trim() || option?.devName || devID
    onAdd(withSensors && option ? deviceFromIosense(devID, kind, name, option.sensors) : newDevice(devID, kind, name))
  }

  return (
    <form id="st-add-device" noValidate onSubmit={submit} className="st-fields">
      <DeviceAutoComplete
        search={search}
        value={devID}
        onChange={(id) => {
          setDevID(id)
          setLabel(id ? (search.known.get(id)?.devName ?? id) : '')
          setErrors((e) => ({ ...e, device: undefined }))
        }}
        helpText="Type part of the device id or name."
        errorText={errors.device}
      />
      <RadioGroup
        label="How is it read? *"
        value={kind}
        onChange={(value) => {
          setKind(value as DeviceKind)
          setErrors((e) => ({ ...e, kind: undefined }))
        }}
        errorText={errors.kind}
        options={[
          { value: 'lab', label: 'Laboratory', help: 'Samples now and then, from a laboratory or a model.' },
          { value: 'process', label: 'Process', help: 'A reading every minute, from the DCS.' },
        ]}
      />
      <TextField label="Name on the dashboard" helpText="How the Data sources panel names it, such as Kiln DCS." value={label} onChange={setLabel} />
      <Checkbox
        checked={withSensors}
        onChange={setWithSensors}
        label="List the sensors IOsense knows for this device"
        help={
          option
            ? `${option.sensors.filter((s) => s.name).length} of ${option.sensors.length} sensors have a name in IOsense; the rest are listed as unnamed.`
            : 'Pick the device to see what IOsense knows about it.'
        }
      />
    </form>
  )
}
