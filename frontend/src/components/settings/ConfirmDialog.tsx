/**
 * A question before an action that loses work: the question, its consequence, Cancel then the
 * verb. The action only changes the draft, so nothing is requested and there is no loading state.
 */

import { useRef } from 'react'
import { Trash2, X } from 'lucide-react'
import { Button, IconButton, Modal } from './ui'

export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  isOpen: boolean
  /** The question, ending in "?", naming the thing. */
  title: string
  description: string
  /** Repeats the title's verb. */
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  return (
    <Modal isOpen={isOpen} onClose={onCancel} title={title} hideHeader size="sm" initialFocus={closeRef}>
      <div className="st-confirm">
        <div className="st-confirm__top">
          <span className="st-confirm__badge" aria-hidden="true">
            <Trash2 size={20} />
          </span>
          <IconButton ref={closeRef} icon={X} label="Close" onClick={onCancel} />
        </div>
        <h2 className="st-confirm__title">{title}</h2>
        <p className="st-confirm__text">{description}</p>
        <div className="st-actions">
          <Button label="Cancel" onClick={onCancel} />
          <Button variant="danger" label={confirmLabel} onClick={onConfirm} />
        </div>
      </div>
    </Modal>
  )
}
