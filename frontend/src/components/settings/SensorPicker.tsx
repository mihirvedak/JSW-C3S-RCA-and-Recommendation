/**
 * Choosing a sensor (playbook §9.1): a field that says what is mapped, with its live value, and a
 * Drawer that finds the device, then the sensor, then "Use sensor".
 *
 * The device list holds the line's own devices and whatever the account's device search finds; a
 * sensor of a device the line does not list yet is listed when it is used (`ensureListed`).
 * Names follow the line first, then IOsense, then the bare id; IOsense's placeholder units are
 * dropped. Nothing changes until "Use sensor".
 */

import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { DeviceKind, LineConfig, SensorRef } from '../../types/config'
import type { PickedSensor } from '../../lib/settings-model'
import { DeviceAutoComplete } from './DeviceSearch'
import { useDeviceSearch } from './useDeviceSearch'
import type { LastReading } from '../../services/deviceDataService'
import { cleanUnit, lineSensor, matchesWords, readingText, sensorText } from './helpers'
import { liveKey, useLiveValues } from './useLiveValues'
import { Badge, Button, Drawer, Loading, Notice, RadioGroup, TextField } from './ui'

const MAX_ROWS = 100

/** A mapped sensor, or "Not mapped", with Choose / Change and Clear. */
export function SensorField({
  label,
  marker,
  value,
  line,
  live,
  readOnly,
  errorText,
  onChoose,
  onClear,
  children,
}: {
  label: string
  /** A word beside the label, such as Required. */
  marker?: string
  value: SensorRef | null
  line: LineConfig
  live?: LastReading
  readOnly: boolean
  errorText?: string
  onChoose: () => void
  onClear: () => void
  /** Fields that belong to this sensor, under it (the insight's extra names). */
  children?: ReactNode
}) {
  return (
    <div className="st-fields st-rolebox">
      <div className="st-role">
        <div className="st-role__head">
          <span className="st-role__name">
            {label}
            {marker ? <Badge>{marker}</Badge> : null}
          </span>
          <span className="st-role__value">{value ? sensorText(line, value, live) : 'Not mapped'}</span>
          {value && !lineSensor(line, value).listed ? <span className="st-role__error">No device on this line lists this sensor.</span> : null}
          {errorText ? <span className="st-role__error">{errorText}</span> : null}
        </div>
        {readOnly ? null : (
          <div className="st-icons">
            <Button size="sm" label={value ? 'Change' : 'Choose'} onClick={onChoose} />
            {value ? <Button variant="ghost" size="sm" label="Clear" onClick={onClear} /> : null}
          </div>
        )}
      </div>
      {children}
    </div>
  )
}

interface SensorRow {
  sensorId: string
  title: string
  unit: string | null
  /** Text the filter matches: id, names, unit and group. */
  haystack: string
}

export function SensorPickerDrawer({
  isOpen,
  title,
  line,
  onClose,
  onUse,
}: {
  isOpen: boolean
  title: string
  line: LineConfig
  onClose: () => void
  onUse: (pick: PickedSensor) => void
}) {
  // A closed drawer is removed from the page, so each opening starts from nothing.
  return isOpen ? <PickerBody title={title} line={line} onClose={onClose} onUse={onUse} /> : null
}

function PickerBody({ title, line, onClose, onUse }: { title: string; line: LineConfig; onClose: () => void; onUse: (pick: PickedSensor) => void }) {
  const [selected, setSelected] = useState<string | null>(null)
  const [sensorQuery, setSensorQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [kind, setKind] = useState<DeviceKind | ''>('')
  const [kindError, setKindError] = useState(false)
  const search = useDeviceSearch(line.devices, selected, true)
  const onLine = selected ? line.devices.find((d) => d.devID === selected) : undefined
  const option = selected ? search.known.get(selected) : undefined

  const sensors: SensorRow[] = useMemo(() => {
    if (!selected) return []
    const byId = new Map<string, SensorRow>()
    const groupLabel = (g: string) => onLine?.groups.find((x) => x.id === g)?.label ?? ''
    for (const s of onLine?.sensors ?? []) {
      byId.set(s.id, { sensorId: s.id, title: s.name || s.id, unit: cleanUnit(s.unit), haystack: `${s.id} ${s.name} ${s.unit ?? ''} ${groupLabel(s.group)}`.toLowerCase() })
    }
    for (const u of onLine?.unnamed ?? []) byId.set(u.id, { sensorId: u.id, title: u.id, unit: null, haystack: `${u.id} ${groupLabel(u.group)}`.toLowerCase() })
    for (const raw of option?.sensors ?? []) {
      // IOsense fills a placeholder (".") where no name was set: read it as none.
      const s = { ...raw, name: raw.name && /[A-Za-z0-9]/.test(raw.name) ? raw.name : null }
      const have = byId.get(s.sensorId)
      const unit = cleanUnit(s.unit)
      if (have) {
        byId.set(s.sensorId, {
          ...have,
          title: have.title !== s.sensorId ? have.title : (s.name ?? s.sensorId),
          unit: have.unit ?? unit,
          haystack: `${have.haystack} ${s.name ?? ''} ${unit ?? ''}`.toLowerCase(),
        })
      } else {
        byId.set(s.sensorId, { sensorId: s.sensorId, title: s.name ?? s.sensorId, unit, haystack: `${s.sensorId} ${s.name ?? ''} ${unit ?? ''}`.toLowerCase() })
      }
    }
    const num = (id: string) => Number(id.replace(/^\D+/, '')) || 0
    return [...byId.values()].sort((a, b) => num(a.sensorId) - num(b.sensorId) || a.sensorId.localeCompare(b.sensorId))
  }, [selected, onLine, option])

  const matching = useMemo(() => sensors.filter((s) => matchesWords(s.haystack, sensorQuery)), [sensors, sensorQuery])
  const shown = matching.slice(0, MAX_ROWS)
  const shownRefs = useMemo(() => (selected ? shown.map((s) => ({ devID: selected, sensorId: s.sensorId })) : []), [selected, shown])
  const live = useLiveValues(shownRefs, true)
  const pickedRow = picked[0] ? sensors.find((s) => s.sensorId === picked[0]) : undefined

  const use = () => {
    if (!selected || !pickedRow) return
    if (!onLine && !kind) {
      setKindError(true)
      return
    }
    onUse({
      devID: selected,
      sensorId: pickedRow.sensorId,
      name: pickedRow.title !== pickedRow.sensorId ? pickedRow.title : null,
      unit: pickedRow.unit,
      deviceLabel: option?.devName ?? selected,
      deviceKind: onLine?.kind ?? (kind || 'lab'),
    })
  }

  return (
    <Drawer
      isOpen
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button label="Cancel" onClick={onClose} />
          <Button variant="primary" label="Use sensor" onClick={use} isDisabled={!pickedRow} />
        </>
      }
    >
      <div className="st-fields">
        <DeviceAutoComplete
          search={search}
          value={selected}
          onChange={(id) => {
            setSelected(id)
            setPicked([])
            setSensorQuery('')
            setKind('')
            setKindError(false)
          }}
          helpText="The line’s devices first; type to search every device of the account."
        />

        {selected && !onLine ? (
          <RadioGroup
            label="How is this device read?"
            value={kind}
            onChange={(value) => {
              setKind(value as DeviceKind)
              setKindError(false)
            }}
            errorText={kindError ? 'Choose how the device is read; it is added to the line with this sensor.' : undefined}
            options={[
              { value: 'lab', label: 'Laboratory', help: 'Samples now and then, from a laboratory or a model.' },
              { value: 'process', label: 'Process', help: 'A reading every minute, from the DCS.' },
            ]}
          />
        ) : null}

        {selected ? (
          <>
            <TextField
              label="Find a sensor"
              type="search"
              placeholder="Words from the id, name, unit or group"
              value={sensorQuery}
              onChange={setSensorQuery}
              helpText={
                matching.length > MAX_ROWS
                  ? `Showing ${MAX_ROWS} of ${matching.length} sensors; type to narrow the list.`
                  : `${matching.length} sensor${matching.length === 1 ? '' : 's'}.`
              }
            />
            {live.failed.length ? <Notice tone="warn">The latest readings could not be read for this device; the list still shows its sensors.</Notice> : null}
            {sensors.length === 0 ? (
              <Loading label="Reading the device's sensors" />
            ) : (
              <ul role="listbox" aria-label={`Sensors of ${selected}`} className="st-options">
                {shown.map((s) => {
                  const isPicked = picked[0] === s.sensorId
                  const detail = [s.title !== s.sensorId ? s.sensorId : null, readingText(live.values.get(liveKey({ devID: selected, sensorId: s.sensorId })), s.unit) ?? s.unit]
                    .filter(Boolean)
                    .join(' · ')
                  return (
                    <li
                      key={s.sensorId}
                      role="option"
                      aria-selected={isPicked}
                      tabIndex={0}
                      className="st-options__item"
                      onClick={() => setPicked([s.sensorId])}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setPicked([s.sensorId])
                        }
                      }}
                    >
                      <span className="st-listbox__title">{s.title}</span>
                      {detail ? <span className="st-listbox__desc">{detail}</span> : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        ) : null}
      </div>
    </Drawer>
  )
}
