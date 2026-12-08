/**
 * An import card (playbook §9.4): a client file in through the UI.
 *
 *   pick a .json file → read it (empty / invalid with the reason / ok) → preview what it changes →
 *   Apply → into the draft only, with a toast saying to save.
 *
 * Only the latest pick lands: a slow read of an earlier file never replaces a newer one.
 */

import { useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ReadResult } from '../../lib/imports'
import { IMPORT_MAX_BYTES } from '../../lib/imports'
import { Button } from './ui'
import { useToast } from './toast-context'

export function ImportField<T>({
  label,
  helpText,
  read,
  preview,
  applyLabel,
  onApply,
  appliedMessage,
}: {
  label: string
  helpText: string
  read: (text: string) => ReadResult<T>
  /** What applying the file would change, drawn from the file's value. */
  preview: (value: T) => ReactNode
  applyLabel: string
  onApply: (value: T) => void
  appliedMessage: string
}) {
  const { show } = useToast()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<ReadResult<T> | null>(null)
  const pick = useRef(0)

  const onFile = async (file: File | undefined) => {
    const n = ++pick.current
    if (!file) {
      setResult(null)
      return
    }
    if (file.size > IMPORT_MAX_BYTES) {
      setResult({ kind: 'invalid', message: `The file is larger than ${IMPORT_MAX_BYTES / 1_000_000} MB.` })
      return
    }
    let text = ''
    try {
      text = await file.text()
    } catch (err) {
      if (n === pick.current) setResult({ kind: 'invalid', message: `The file could not be read: ${err instanceof Error ? err.message : String(err)}` })
      return
    }
    if (n === pick.current) setResult(read(text))
  }

  const error = result?.kind === 'invalid' ? result.message : result?.kind === 'empty' ? 'The file is empty.' : undefined

  return (
    <div className="st-fields">
      <div className="field st-field">
        <label className="field__label st-field__label" htmlFor={id}>
          {label}
        </label>
        <input
          ref={input}
          id={id}
          className="st-file"
          type="file"
          accept=".json,application/json"
          aria-invalid={error ? true : undefined}
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        {error ? <span className="st-error">{error}</span> : <span className="st-help">{helpText}</span>}
      </div>
      {result?.kind === 'ok' ? (
        <>
          {preview(result.value)}
          <div className="st-actions st-actions--start">
            <Button
              label={applyLabel}
              onClick={() => {
                onApply(result.value)
                pick.current++
                if (input.current) input.current.value = ''
                setResult(null)
                show({ tone: 'info', content: appliedMessage })
              }}
            />
          </div>
        </>
      ) : null}
    </div>
  )
}
