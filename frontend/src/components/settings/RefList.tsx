/**
 * A list of sensors in Settings (cooler fans, trend lists, the never-charted list): each with its
 * name and newest reading, moved with up/down buttons when the order matters, removed with its own
 * button, and added through the sensor picker. A sensor no device of the line lists is said to be so.
 */

import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { LineConfig, SensorRef } from '../../types/config'
import type { PickedSensor } from '../../lib/settings-model'
import { moveItem, removeRef } from '../../lib/settings-model'
import { isListed } from '../../lib/line-readiness'
import { SensorPickerDrawer } from './SensorPicker'
import { sensorText } from './helpers'
import { Muted } from './parts'
import { liveKey, useLiveValues } from './useLiveValues'
import { Button, IconButton } from './ui'

export function RefList({
  line,
  refs,
  onChange,
  onAdd,
  readOnly,
  ordered = false,
  addLabel,
  pickerTitle,
  emptyText,
  isActive,
}: {
  line: LineConfig
  refs: readonly SensorRef[]
  onChange: (refs: SensorRef[]) => void
  /** A sensor picked to add: the caller lists it on the line and adds it. */
  onAdd: (pick: PickedSensor) => void
  readOnly: boolean
  ordered?: boolean
  addLabel: string
  pickerTitle: string
  emptyText: string
  isActive: boolean
}) {
  const [picking, setPicking] = useState(false)
  const live = useLiveValues(refs, isActive)
  return (
    <div className="st-fields">
      {refs.length === 0 ? <Muted>{emptyText}</Muted> : null}
      {refs.length ? (
        <ol className="st-list">
          {refs.map((r, i) => {
            const text = sensorText(line, r, live.values.get(liveKey(r)))
            return (
              <li key={`${r.devID}:${r.sensorId}`} className="st-list__item">
                <span className="st-list__text">
                  <span className="st-text st-wrap">{ordered ? `${i + 1}. ${text}` : text}</span>
                  {isListed(line, r) ? null : <span className="st-role__error">No device on this line lists this sensor any more.</span>}
                </span>
                {readOnly ? null : (
                  <span className="st-icons">
                    {ordered ? (
                      <>
                        <IconButton icon={ArrowUp} isDisabled={i === 0} label={`Move ${r.sensorId} up`} onClick={() => onChange(moveItem(refs, i, -1))} />
                        <IconButton icon={ArrowDown} isDisabled={i === refs.length - 1} label={`Move ${r.sensorId} down`} onClick={() => onChange(moveItem(refs, i, 1))} />
                      </>
                    ) : null}
                    <IconButton icon={Trash2} label={`Remove ${r.devID} ${r.sensorId}`} onClick={() => onChange(removeRef(refs, r))} />
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      ) : null}
      {readOnly ? null : (
        <div className="st-actions st-actions--start">
          <Button size="sm" label={addLabel} leadingIcon={<Plus />} onClick={() => setPicking(true)} />
        </div>
      )}
      <SensorPickerDrawer
        isOpen={picking}
        title={pickerTitle}
        line={line}
        onClose={() => setPicking(false)}
        onUse={(pick) => {
          onAdd(pick)
          setPicking(false)
        }}
      />
    </div>
  )
}
