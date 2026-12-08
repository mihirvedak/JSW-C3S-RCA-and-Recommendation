/**
 * Adding a kiln line: a small dialog with the line's name and plant, Cancel then Add line. The line
 * goes into the draft; the caller says so in a toast once the dialog has closed.
 */

import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Modal, TextField } from './ui'

export function AddLineModal({
  isOpen,
  defaultName,
  defaultPlant,
  takenNames,
  onCancel,
  onAdd,
}: {
  isOpen: boolean
  defaultName: string
  defaultPlant: string
  takenNames: readonly string[]
  onCancel: () => void
  onAdd: (name: string, plant: string) => void
}) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      title="Add a kiln line"
      size="sm"
      footer={
        <>
          <Button label="Cancel" onClick={onCancel} />
          <Button variant="primary" type="submit" form="st-add-line" label="Add line" />
        </>
      }
    >
      {/* A closed dialog is removed from the page, so the form starts from the defaults on every open. */}
      <AddLineForm defaultName={defaultName} defaultPlant={defaultPlant} takenNames={takenNames} onAdd={onAdd} />
    </Modal>
  )
}

function AddLineForm({
  defaultName,
  defaultPlant,
  takenNames,
  onAdd,
}: {
  defaultName: string
  defaultPlant: string
  takenNames: readonly string[]
  onAdd: (name: string, plant: string) => void
}) {
  const [name, setName] = useState(defaultName)
  const [plant, setPlant] = useState(defaultPlant)
  const [error, setError] = useState<string | undefined>()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return setError('Give the line a name.')
    if (takenNames.some((t) => t.trim().toLowerCase() === n.toLowerCase())) return setError(`Another line is already called ${n}.`)
    onAdd(n, plant.trim())
  }

  return (
    <form id="st-add-line" noValidate onSubmit={submit} className="st-fields">
      <TextField
        label="Line name"
        isRequired
        value={name}
        errorText={error}
        onChange={(v) => {
          setName(v)
          setError(undefined)
        }}
      />
      <TextField label="Plant" helpText="Shown beside the line name on the dashboard." value={plant} onChange={setPlant} />
    </form>
  )
}
