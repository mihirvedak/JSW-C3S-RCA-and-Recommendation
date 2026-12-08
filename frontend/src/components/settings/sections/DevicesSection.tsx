/**
 * Devices: the line's laboratory and process devices and their sensors' names. A device is added
 * from the account's device search, or its names come in from a tag-map file (c3s-tag-map), which
 * never overwrites a name already set unless "Replace" is ticked.
 */

import { useState } from 'react'
import { Download, Pencil, Plus, Trash2 } from 'lucide-react'
import type { LineConfig } from '../../../types/config'
import { addDevice, referencesTo, removeDevice } from '../../../lib/settings-model'
import { applyTagMap, readTagMapFile, summarizeTagMap, writeTagMapFile } from '../../../lib/imports'
import { AddDeviceModal } from '../AddDeviceModal'
import { ConfirmDialog } from '../ConfirmDialog'
import { DeviceDrawer } from '../DeviceDrawer'
import { ImportField } from '../ImportCard'
import { Muted, Section, SettingsCard } from '../parts'
import { downloadText } from '../helpers'
import { Badge, Button, Checkbox, EmptyBlock, IconButton } from '../ui'
import { useToast } from '../toast-context'

const KIND_LABEL = { lab: 'Laboratory', process: 'Process' } as const

export function DevicesSection({
  line,
  onChange,
  readOnly,
  errors,
  hidden,
}: {
  line: LineConfig
  onChange: (next: LineConfig) => void
  readOnly: boolean
  errors: ReadonlyMap<string, string>
  hidden: boolean
}) {
  const { show } = useToast()
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [removing, setRemoving] = useState<{ devID: string; refs: string[] } | null>(null)
  const [replace, setReplace] = useState(false)
  const deviceErrors = [...errors.entries()].filter(([k]) => k.startsWith('devices')).map(([, m]) => m)

  return (
    <Section id="devices" title="Devices" lead="The IOsense devices this line reads, how each is read, and what its sensors are called." hidden={hidden}>
      <SettingsCard
        title="Devices on this line"
        subtitle={`${line.devices.length} device${line.devices.length === 1 ? '' : 's'}`}
        action={readOnly ? undefined : <Button variant="primary" size="sm" label="Add device" leadingIcon={<Plus />} onClick={() => setAdding(true)} />}
      >
        <div className="st-fields">
          {deviceErrors.length ? <span className="st-err-text">{deviceErrors[0]}</span> : null}
          {line.devices.length === 0 ? (
            <EmptyBlock title="No devices on this line yet" description="Add the laboratory and process devices the line reads, or import a tag map below." />
          ) : (
            <div className="st-table-wrap">
              <table className="st-table" aria-label="Devices on this line">
                <thead>
                  <tr>
                    <th scope="col">Device</th>
                    <th scope="col">Id</th>
                    <th scope="col">Read as</th>
                    <th scope="col" className="num">
                      Sensors
                    </th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {line.devices.map((d) => (
                    <tr key={d.devID} className="is-clickable" onClick={() => setOpen(d.devID)}>
                      <th scope="row">{d.label}</th>
                      <td>
                        <code>{d.devID}</code>
                      </td>
                      <td>
                        <Badge tone={d.kind === 'process' ? 'info' : 'neutral'}>{KIND_LABEL[d.kind]}</Badge>
                      </td>
                      <td className="num">{`${d.sensors.length}${d.unnamed.length ? ` + ${d.unnamed.length} unnamed` : ''}`}</td>
                      <td className="st-table__actions" onClick={(e) => e.stopPropagation()}>
                        <IconButton icon={Pencil} label={`${readOnly ? 'View' : 'Edit'} ${d.devID}`} onClick={() => setOpen(d.devID)} />
                        <IconButton icon={Download} label={`Export the tag map of ${d.devID}`} onClick={() => downloadText(`${d.devID}.tag-map.json`, writeTagMapFile(d))} />
                        {readOnly ? null : (
                          <IconButton icon={Trash2} label={`Remove ${d.devID}`} onClick={() => setRemoving({ devID: d.devID, refs: referencesTo(line, d.devID) })} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </SettingsCard>

      {readOnly ? null : (
        <SettingsCard title="Import a tag map" subtitle="One device's sensors, names, units, groups and grading, as a c3s-tag-map file.">
          <ImportField
            label="Tag map"
            helpText="A .json file of format c3s-tag-map, version 1, up to 2 MB. Export one from a device above to see the shape."
            read={readTagMapFile}
            preview={(device) => {
              const sum = summarizeTagMap(line, device)
              return (
                <div className="st-fields">
                  <Muted>
                    {sum.newDevice
                      ? `${device.devID} is not on this line yet: it is added as ${device.kind === 'process' ? 'a process' : 'a laboratory'} device with ${sum.added} sensors and ${sum.groupsAdded} groups.`
                      : `${device.devID}: ${sum.added} new sensors, ${sum.filled} with empty fields to fill, ${sum.differing} that differ from what is set, ${sum.unchanged} unchanged; ${sum.groupsAdded} new groups.`}
                  </Muted>
                  {!sum.newDevice && sum.differing > 0 ? (
                    <Checkbox
                      checked={replace}
                      onChange={setReplace}
                      label="Replace values already set with the file's"
                      help={`Off: the ${sum.differing} differing sensors keep their names, units and groups.`}
                    />
                  ) : null}
                </div>
              )
            }}
            applyLabel="Apply tag map"
            onApply={(device) => {
              onChange(applyTagMap(line, device, replace))
              setReplace(false)
            }}
            appliedMessage="Tag map applied. Save the settings to keep it."
          />
        </SettingsCard>
      )}

      <AddDeviceModal
        isOpen={adding}
        line={line}
        onCancel={() => setAdding(false)}
        onAdd={(device) => {
          onChange(addDevice(line, device))
          setAdding(false)
          show({ tone: 'ok', content: `${device.devID} added. Save the settings to keep it.` })
        }}
      />
      <DeviceDrawer line={line} devID={open} readOnly={readOnly} onChange={onChange} onClose={() => setOpen(null)} />
      <ConfirmDialog
        isOpen={removing != null}
        title={`Remove ${removing?.devID ?? ''}?`}
        description={
          removing?.refs.length
            ? `It is still named by: ${removing.refs.join(', ')}. Those settings will point at a device the line no longer lists.`
            : 'Its sensors and their names leave the draft. Discard before saving to get them back.'
        }
        confirmLabel="Remove"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) onChange(removeDevice(line, removing.devID))
          setRemoving(null)
        }}
      />
    </Section>
  )
}
