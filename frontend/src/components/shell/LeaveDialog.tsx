/**
 * "Leave without saving?" — asked before a way out of Settings drops unsaved changes. A native
 * <dialog>: it traps focus, Escape means stay, and focus returns to the trigger on close.
 */

import { useEffect, useRef } from 'react'
import './shell.css'

export function LeaveDialog({
  isOpen,
  summary,
  onStay,
  onLeave,
}: {
  isOpen: boolean
  summary: string
  onStay: () => void
  onLeave: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const stayRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (isOpen && !d.open) {
      d.showModal()
      stayRef.current?.focus()
    } else if (!isOpen && d.open) d.close()
  }, [isOpen])

  return (
    <dialog
      ref={ref}
      className="leave"
      aria-labelledby="leave-title"
      onCancel={(e) => {
        e.preventDefault()
        onStay()
      }}
    >
      <div className="leave__body">
        <h2 id="leave-title" className="leave__title">
          Leave without saving?
        </h2>
        <p className="leave__text">
          {summary ? `Your unsaved Settings changes (${summary}) will be lost.` : 'Your unsaved Settings changes will be lost.'}
        </p>
        <div className="leave__actions">
          <button ref={stayRef} type="button" className="btn" onClick={onStay}>
            Stay here
          </button>
          <button type="button" className="btn btn--danger" onClick={onLeave}>
            Leave
          </button>
        </div>
      </div>
    </dialog>
  )
}
