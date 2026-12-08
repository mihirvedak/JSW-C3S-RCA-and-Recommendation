/**
 * One device of a line, edited beside the Devices list in a side drawer: how it is read, its name,
 * its display groups and its sensors — named, unnamed, graded, hidden. Every change goes into the
 * draft at once; the drawer saves nothing itself.
 */

import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { DeviceKind, DeviceSpec, LineConfig, SignalQuality } from '../../types/config'
import { nextGroupId, referencesTo, removeSensor, setGroups, setHidden, updateDevice, upsertSensor } from '../../lib/settings-model'
import { ConfirmDialog } from './ConfirmDialog'
import { SensorModal } from './SensorModal'
import { matchesWords, sensorDraft } from './helpers'
import type { SensorDraft } from './helpers'
import { Muted } from './parts'
import { Badge, Button, Checkbox, Drawer, IconButton, RadioGroup, TextField } from './ui'
import type { Tone } from './ui'

interface Row {
  id: string
  name: string | null
  unit: string | null
  group: string
  groupLabel: string
  quality: SignalQuality | null
  hidden: boolean
}

const QUALITY_TONE: Record<SignalQuality, Tone> = { usable: 'ok', flag: 'warn', unreliable: 'low', drop: 'neutral' }
const PAGE = 25

export function DeviceDrawer({
  line,
  devID,
  readOnly,
  onChange,
  onClose,
}: {
  line: LineConfig
  devID: string | null
  readOnly: boolean
  onChange: (next: LineConfig) => void
  onClose: () => void
}) {
  const device = devID ? line.devices.find((d) => d.devID === devID) : undefined
  if (!device) return null
  return (
    <Drawer isOpen onClose={onClose} title={device.label || device.devID} subtitle={device.label !== device.devID ? device.devID : undefined}>
      <DeviceEditor line={line} device={device} readOnly={readOnly} onChange={onChange} />
    </Drawer>
  )
}

function DeviceEditor({ line, device, readOnly, onChange }: { line: LineConfig; device: DeviceSpec; readOnly: boolean; onChange: (next: LineConfig) => void }) {
  const [editing, setEditing] = useState<SensorDraft | null>(null)
  const [removing, setRemoving] = useState<{ id: string; refs: string[] } | null>(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const edit = (fn: (d: DeviceSpec) => DeviceSpec) => onChange(updateDevice(line, device.devID, fn))
  const groupLabel = (g: string) => device.groups.find((x) => x.id === g)?.label ?? 'Other'
  const isHidden = (id: string) => line.hidden.some((r) => r.devID === device.devID && r.sensorId === id)

  const rows: Row[] = [
    ...device.sensors.map((s) => ({ id: s.id, name: s.name || null, unit: s.unit, group: s.group, groupLabel: groupLabel(s.group), quality: s.quality ?? null, hidden: isHidden(s.id) })),
    ...device.unnamed.map((u) => ({ id: u.id, name: null, unit: null, group: u.group, groupLabel: groupLabel(u.group), quality: null, hidden: isHidden(u.id) })),
  ]
  const matching = rows.filter((r) => matchesWords(`${r.id} ${r.name ?? ''} ${r.unit ?? ''} ${r.groupLabel}`.toLowerCase(), query))
  const pages = Math.max(1, Math.ceil(matching.length / PAGE))
  const current = Math.min(page, pages - 1)
  const shown = matching.slice(current * PAGE, current * PAGE + PAGE)

  return (
    <div className="st-fields">
      <TextField
        label="Name on the dashboard"
        value={device.label}
        isReadOnly={readOnly}
        helpText="How the Data sources panel names it, such as Kiln DCS."
        onChange={(value) => edit((d) => ({ ...d, label: value }))}
      />
      <RadioGroup
        label="How is it read?"
        value={device.kind}
        isDisabled={readOnly}
        onChange={(value) => edit((d) => ({ ...d, kind: value as DeviceKind }))}
        options={[
          { value: 'lab', label: 'Laboratory', help: 'Samples now and then: each window is read whole, a week at a time.' },
          { value: 'process', label: 'Process', help: 'A reading a minute: read in day-sized pieces, thinned past a day.' },
        ]}
      />

      <section aria-labelledby="st-groups-title" className="st-fields">
        <h3 id="st-groups-title" className="st-subhead">
          Groups
        </h3>
        <Muted>The headings the dashboard lists this device's sensors under, in this order. A sensor whose group is gone is listed under Other.</Muted>
        {device.groups.map((g, i) => (
          <div key={g.id} className="st-row">
            <div className="st-grow">
              <TextField
                label={`Group ${i + 1} (id ${g.id})`}
                value={g.label}
                isReadOnly={readOnly}
                onChange={(value) => edit((d) => setGroups(d, d.groups.map((x) => (x.id === g.id ? { ...x, label: value } : x))))}
              />
            </div>
            {readOnly ? null : (
              <IconButton icon={Trash2} label={`Remove group ${g.label || g.id}`} onClick={() => edit((d) => setGroups(d, d.groups.filter((x) => x.id !== g.id)))} />
            )}
          </div>
        ))}
        {readOnly ? null : (
          <div className="st-actions st-actions--start">
            <Button size="sm" label="Add group" leadingIcon={<Plus />} onClick={() => edit((d) => setGroups(d, [...d.groups, { id: nextGroupId(d), label: 'New group' }]))} />
          </div>
        )}
      </section>

      <section aria-labelledby="st-sensors-title" className="st-fields">
        <div className="st-tablebar">
          <h3 id="st-sensors-title" className="st-subhead">
            Sensors
          </h3>
          <span className="st-help">{`${device.sensors.length} named, ${device.unnamed.length} unnamed`}</span>
        </div>
        <TextField
          label="Search sensors"
          type="search"
          hideLabel
          placeholder="Search sensors"
          value={query}
          onChange={(v) => {
            setQuery(v)
            setPage(0)
          }}
        />
        <div className="st-table-wrap">
          <table className="st-table" aria-label={`Sensors of ${device.devID}`}>
            <thead>
              <tr>
                <th scope="col">Tag</th>
                <th scope="col">Name</th>
                <th scope="col">Unit</th>
                <th scope="col">Group</th>
                <th scope="col">Grading</th>
                <th scope="col">Hidden</th>
                {readOnly ? null : (
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 6 : 7} className="muted">
                    {rows.length ? 'No sensor matches.' : 'No sensors listed yet.'}
                  </td>
                </tr>
              ) : null}
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>
                    <code>{r.id}</code>
                  </td>
                  <th scope="row">
                    {r.name ? r.name : <span className="unverified">alias not set</span>}
                  </th>
                  <td className="muted">{r.unit ?? '—'}</td>
                  <td>{r.groupLabel}</td>
                  <td>{r.quality ? <Badge tone={QUALITY_TONE[r.quality]}>{r.quality}</Badge> : '—'}</td>
                  <td>
                    <Checkbox
                      ariaLabel={`Hide ${r.id} on the dashboard`}
                      checked={r.hidden}
                      isDisabled={readOnly}
                      onChange={(checked) => onChange(setHidden(line, { devID: device.devID, sensorId: r.id }, checked))}
                    />
                  </td>
                  {readOnly ? null : (
                    <td className="st-table__actions">
                      <IconButton
                        icon={Pencil}
                        label={`${r.name ? 'Edit' : 'Name'} ${r.id}`}
                        onClick={() => {
                          const s = device.sensors.find((x) => x.id === r.id)
                          setEditing(sensorDraft(s ?? { id: r.id, group: r.group }))
                        }}
                      />
                      <IconButton icon={Trash2} label={`Remove ${r.id}`} onClick={() => setRemoving({ id: r.id, refs: referencesTo(line, device.devID, r.id) })} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pages > 1 ? (
          <div className="st-pager">
            <span>{`${current * PAGE + 1}–${Math.min(matching.length, current * PAGE + PAGE)} of ${matching.length}`}</span>
            <Button size="sm" label="Previous" isDisabled={current === 0} onClick={() => setPage(current - 1)} />
            <Button size="sm" label="Next" isDisabled={current >= pages - 1} onClick={() => setPage(current + 1)} />
          </div>
        ) : null}
      </section>

      <SensorModal
        device={device}
        sensor={editing}
        onCancel={() => setEditing(null)}
        onSave={(s) => {
          edit((d) => upsertSensor(d, s))
          setEditing(null)
        }}
      />
      <ConfirmDialog
        isOpen={removing != null}
        title={`Remove ${removing?.id ?? ''}?`}
        description={
          removing?.refs.length
            ? `It is still named by: ${removing.refs.join(', ')}. Those settings will point at a sensor the line no longer lists.`
            : 'Its name and grading leave the draft. Discard before saving to get them back.'
        }
        confirmLabel="Remove"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) onChange(setHidden(updateDevice(line, device.devID, (d) => removeSensor(d, removing.id)), { devID: device.devID, sensorId: removing.id }, false))
          setRemoving(null)
        }}
      />
    </div>
  )
}
