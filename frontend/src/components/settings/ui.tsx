/**
 * The Settings page's own small controls, in the dashboard's design language (App.css: `.btn`,
 * `.field`, `.panel`, `.notice`, `.badge`, `.state`, `.comp`): buttons, fields, notices, a
 * combobox, a dialog, a side drawer and toasts. Plain React; nothing here depends on a library.
 */

import { forwardRef, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Dropdown } from '../ui/Dropdown'
import { ToastContext } from './toast-context'
import type { ToastEntry, ToastOptions } from './toast-context'

/* ------------------------------ buttons ------------------------------ */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export interface ButtonProps {
  label: string
  variant?: ButtonVariant
  size?: 'sm' | 'md'
  leadingIcon?: ReactNode
  onClick?: () => void
  type?: 'button' | 'submit'
  form?: string
  isDisabled?: boolean
  isLoading?: boolean
  ariaLabel?: string
}

const VARIANT_CLASS: Record<ButtonVariant, string> = { primary: 'btn btn--primary', secondary: 'btn', ghost: 'btn btn--ghost', danger: 'btn st-btn--danger' }

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { label, variant = 'secondary', size = 'md', leadingIcon, onClick, type = 'button', form, isDisabled, isLoading, ariaLabel },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      form={form}
      className={`${VARIANT_CLASS[variant]}${size === 'sm' ? ' btn--sm' : ''} st-btn`}
      disabled={isDisabled || isLoading}
      aria-busy={isLoading || undefined}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {isLoading ? <span className="spinner st-btn__spinner" aria-hidden="true" /> : leadingIcon ? <span className="st-btn__icon" aria-hidden="true">{leadingIcon}</span> : null}
      {label}
    </button>
  )
})

export type IconComponent = React.ComponentType<{ size?: number | string }>

export const IconButton = forwardRef<HTMLButtonElement, { icon: IconComponent; label: string; onClick: () => void; isDisabled?: boolean }>(function IconButton(
  { icon: Icon, label, onClick, isDisabled },
  ref,
) {
  return (
    <button ref={ref} type="button" className="btn btn--ghost btn--icon st-iconbtn" aria-label={label} title={label} disabled={isDisabled} onClick={onClick}>
      <Icon size={15} />
    </button>
  )
})

/* ------------------------------ fields ------------------------------ */

function FieldShell({
  id,
  label,
  isRequired,
  helpText,
  errorText,
  children,
}: {
  id: string
  label?: string
  isRequired?: boolean
  helpText?: string
  errorText?: string
  children: ReactNode
}) {
  return (
    <div className="field st-field">
      {label ? (
        <label id={`${id}-label`} className="field__label st-field__label" htmlFor={id}>
          {label}
          {isRequired ? (
            <span className="st-required" aria-hidden="true">
              {' '}
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {children}
      {errorText ? (
        <span id={`${id}-error`} className="st-error">
          {errorText}
        </span>
      ) : helpText ? (
        <span id={`${id}-help`} className="st-help">
          {helpText}
        </span>
      ) : null}
    </div>
  )
}

export interface TextFieldProps {
  label: string
  value: string
  onChange: (text: string) => void
  type?: 'text' | 'number' | 'url' | 'search'
  placeholder?: string
  helpText?: string
  errorText?: string
  suffix?: string
  isReadOnly?: boolean
  isRequired?: boolean
  /** Hides the visible label; the field keeps it as its accessible name. */
  hideLabel?: boolean
}

export function TextField({ label, value, onChange, type = 'text', placeholder, helpText, errorText, suffix, isReadOnly, isRequired, hideLabel }: TextFieldProps) {
  const id = useId()
  const described = errorText ? `${id}-error` : helpText ? `${id}-help` : undefined
  const input = (
    <input
      id={id}
      className={`st-input${errorText ? ' is-invalid' : ''}`}
      type={type}
      value={value}
      placeholder={placeholder}
      readOnly={isReadOnly}
      required={isRequired}
      aria-invalid={errorText ? true : undefined}
      aria-describedby={described}
      aria-label={hideLabel ? label : undefined}
      step={type === 'number' ? 'any' : undefined}
      onChange={(e) => onChange(e.target.value)}
    />
  )
  return (
    <FieldShell id={id} label={hideLabel ? undefined : label} isRequired={isRequired} helpText={helpText} errorText={errorText}>
      {suffix ? (
        <span className="st-input-wrap">
          {input}
          <span className="st-input-suffix" aria-hidden="true">
            {suffix}
          </span>
        </span>
      ) : (
        input
      )}
    </FieldShell>
  )
}

export interface Option {
  value: string
  label: string
}

/** A labelled select field: the app's own Dropdown (`components/ui/Dropdown.tsx`) in the field shell. */
export function SelectField({
  label,
  value,
  options,
  onChange,
  helpText,
  errorText,
  isDisabled,
}: {
  label: string
  value: string
  options: readonly Option[]
  onChange: (value: string) => void
  helpText?: string
  errorText?: string
  isDisabled?: boolean
}) {
  const id = `sf-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <FieldShell id={id} label={label} helpText={helpText} errorText={errorText}>
      <Dropdown
        id={id}
        labelledBy={`${id}-label`}
        describedBy={errorText ? `${id}-error` : helpText ? `${id}-help` : undefined}
        value={value}
        options={options}
        onChange={onChange}
        disabled={isDisabled}
        invalid={Boolean(errorText)}
        fullWidth
      />
    </FieldShell>
  )
}

export interface RadioOption {
  value: string
  label: string
  help?: string
}

export function RadioGroup({
  label,
  value,
  options,
  onChange,
  isDisabled,
  errorText,
}: {
  label: string
  value: string
  options: readonly RadioOption[]
  onChange: (value: string) => void
  isDisabled?: boolean
  errorText?: string
}) {
  const name = useId()
  return (
    <fieldset className="st-radios" disabled={isDisabled} aria-invalid={errorText ? true : undefined}>
      <legend className="field__label st-field__label">{label}</legend>
      {options.map((o) => (
        <label key={o.value} className="st-choice">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span className="st-choice__text">
            <span className="st-choice__label">{o.label}</span>
            {o.help ? <span className="st-help">{o.help}</span> : null}
          </span>
        </label>
      ))}
      {errorText ? <span className="st-error">{errorText}</span> : null}
    </fieldset>
  )
}

export function Checkbox({
  checked,
  onChange,
  label,
  help,
  ariaLabel,
  isDisabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  help?: string
  ariaLabel?: string
  isDisabled?: boolean
}) {
  const box = <input type="checkbox" checked={checked} disabled={isDisabled} aria-label={label ? undefined : ariaLabel} onChange={(e) => onChange(e.target.checked)} />
  if (!label) return box
  return (
    <label className="st-choice">
      {box}
      <span className="st-choice__text">
        <span className="st-choice__label">{label}</span>
        {help ? <span className="st-help">{help}</span> : null}
      </span>
    </label>
  )
}

/* ------------------------------ combobox ------------------------------ */

export interface ComboOption {
  value: string
  title: string
  description?: string
}

/**
 * A text box that narrows a list as you type and picks one value from it. The list opens under the
 * field (in the flow, so a drawer or a panel never clips it); arrows move, Enter picks, Escape closes.
 */
export function Combobox({
  label,
  listLabel,
  inputValue,
  onInputChange,
  options,
  onSelect,
  placeholder,
  helpText,
  errorText,
  isLoading,
  emptyText = 'Nothing matches.',
}: {
  label: string
  listLabel: string
  inputValue: string
  onInputChange: (text: string) => void
  options: readonly ComboOption[]
  onSelect: (value: string) => void
  placeholder?: string
  helpText?: string
  errorText?: string
  isLoading?: boolean
  emptyText?: string
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const shown = options.slice(0, 100)
  const pick = (v: string) => {
    onSelect(v)
    setOpen(false)
  }
  return (
    <FieldShell id={id} label={label} helpText={helpText} errorText={errorText}>
      <input
        id={id}
        className={`st-input${errorText ? ' is-invalid' : ''}`}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-opt-${active}` : undefined}
        aria-invalid={errorText ? true : undefined}
        placeholder={placeholder}
        value={inputValue}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          onInputChange(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setActive((a) => Math.min(a + 1, shown.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter' && open && shown[active]) {
            e.preventDefault()
            pick(shown[active].value)
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation()
            setOpen(false)
          }
        }}
      />
      {open ? (
        <ul id={`${id}-list`} role="listbox" aria-label={listLabel} className="st-listbox">
          {isLoading ? <li className="st-listbox__note">Loading…</li> : null}
          {!isLoading && shown.length === 0 ? <li className="st-listbox__note">{emptyText}</li> : null}
          {shown.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              className={`st-listbox__item${i === active ? ' is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o.value)}
            >
              <span className="st-listbox__title">{o.title}</span>
              {o.description ? <span className="st-listbox__desc">{o.description}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </FieldShell>
  )
}

/* ------------------------------ display ------------------------------ */

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'low' | 'high'

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge--${tone}`}>{children}</span>
}

export function Notice({
  tone,
  title,
  children,
  actions,
  onDismiss,
}: {
  tone: 'info' | 'warn' | 'error'
  title?: string
  children: ReactNode
  actions?: ReactNode
  onDismiss?: () => void
}) {
  const cls = tone === 'error' ? 'notice--error' : tone === 'warn' ? 'notice--warn' : 'st-notice--info'
  return (
    <div className={`notice ${cls} st-notice`} role={tone === 'error' ? 'alert' : 'status'}>
      <div className="st-notice__text">
        {title ? <strong className="st-notice__title">{title}</strong> : null}
        <span>{children}</span>
      </div>
      {actions ? <div className="st-notice__actions">{actions}</div> : null}
      {onDismiss ? <IconButton icon={X} label="Dismiss" onClick={onDismiss} /> : null}
    </div>
  )
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="state state--loading" role="status">
      <span className="spinner spinner--lg" aria-hidden="true" />
      <p className="state__msg">{label}</p>
    </div>
  )
}

export function EmptyBlock({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="state st-empty">
      <h3 className="state__msg st-empty__title">{title}</h3>
      {description ? <p className="state__hint">{description}</p> : null}
      {children ? <div className="st-actions st-actions--centre">{children}</div> : null}
    </div>
  )
}

/* ------------------------------ dialogs ------------------------------ */

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Open dialogs, innermost last: only the innermost one answers the keyboard. */
const openDialogs: object[] = []

/** Focus moves in on open, stays inside while open (Tab wraps), Escape closes, focus returns on close. */
function useDialogFocus(isOpen: boolean, box: RefObject<HTMLElement | null>, onClose: () => void, initialFocus?: RefObject<HTMLElement | null>) {
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    if (!isOpen) return
    const me = {}
    openDialogs.push(me)
    const before = document.activeElement as HTMLElement | null
    const el = box.current
    const first = initialFocus?.current ?? el?.querySelector<HTMLElement>(FOCUSABLE) ?? el
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== me) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab' || !el) return
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null)
      if (!items.length) return
      const a = items[0]
      const z = items[items.length - 1]
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault()
        z.focus()
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault()
        a.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      openDialogs.splice(openDialogs.indexOf(me), 1)
      document.removeEventListener('keydown', onKey)
      if (before && document.contains(before)) before.focus()
    }
  }, [isOpen, box, initialFocus])
}

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  hideHeader,
  size = 'md',
  initialFocus,
  footer,
  children,
}: {
  isOpen: boolean
  onClose: () => void
  title: string
  subtitle?: string
  /** No header bar; `title` still names the dialog. */
  hideHeader?: boolean
  size?: 'sm' | 'md'
  initialFocus?: RefObject<HTMLElement | null>
  footer?: ReactNode
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useDialogFocus(isOpen, box, onClose, initialFocus)
  if (!isOpen) return null
  return createPortal(
    <div className="st-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={hideHeader ? undefined : titleId}
        aria-label={hideHeader ? title : undefined}
        tabIndex={-1}
        className={`st-modal st-modal--${size}`}
      >
        {hideHeader ? null : (
          <div className="st-modal__head">
            <div className="st-modal__titles">
              <h2 id={titleId} className="st-modal__title">
                {title}
              </h2>
              {subtitle ? <span className="st-modal__subtitle">{subtitle}</span> : null}
            </div>
            <IconButton icon={X} label="Close" onClick={onClose} />
          </div>
        )}
        <div className="st-modal__body">{children}</div>
        {footer ? <div className="st-modal__foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

export function Drawer({
  isOpen,
  onClose,
  title,
  subtitle,
  footer,
  children,
}: {
  isOpen: boolean
  onClose: () => void
  title: string
  subtitle?: string
  footer?: ReactNode
  children: ReactNode
}) {
  const box = useRef<HTMLElement>(null)
  const titleId = useId()
  useDialogFocus(isOpen, box, onClose)
  if (!isOpen) return null
  return createPortal(
    <div className="st-overlay st-overlay--drawer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="st-drawer">
        <div className="st-modal__head">
          <div className="st-modal__titles">
            <h2 id={titleId} className="st-modal__title">
              {title}
            </h2>
            {subtitle ? <span className="st-modal__subtitle">{subtitle}</span> : null}
          </div>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <div className="st-drawer__body">{children}</div>
        {footer ? <div className="st-modal__foot">{footer}</div> : null}
      </aside>
    </div>,
    document.body,
  )
}

/* ------------------------------ toasts ------------------------------ */

/** One stack of toasts, top centre, for the Settings page. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([])
  const counter = useRef(0)
  const dismiss = useCallback((id: string) => setToasts((all) => all.filter((t) => t.id !== id)), [])
  const show = useCallback(
    (t: ToastOptions) => {
      const id = `toast-${++counter.current}`
      setToasts((all) => [...all.slice(-3), { ...t, id }])
      if (t.autoDismiss !== false) window.setTimeout(() => dismiss(id), 5000)
      return id
    },
    [dismiss],
  )
  const value = useMemo(() => ({ show, dismiss }), [show, dismiss])
  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div className="st-toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`st-toast st-toast--${t.tone ?? 'neutral'}`} role="status">
              <span className="st-toast__text">{t.content}</span>
              {t.action ? (
                <button type="button" className="st-toast__action" onClick={() => t.action!.onClick({ toastId: t.id })}>
                  {t.action.text}
                </button>
              ) : null}
              <button type="button" className="st-toast__close" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  )
}
