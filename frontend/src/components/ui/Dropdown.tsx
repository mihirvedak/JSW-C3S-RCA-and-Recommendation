/**
 * The app's dropdown: one value picked from a list, drawn with App.css's tokens instead of the
 * browser's native select popup, and used for every single-value choice in the app (the shift day,
 * the RCA event, the line, and Settings' select fields).
 *
 * - The trigger is a `combobox` button labelled by its visible label (or `ariaLabel`); its text is
 *   the chosen option's label.
 * - The list opens in a portal under the trigger (flipping above it when there is no room), so a
 *   scrolling panel or a dialog never clips it, and it stays as wide as the trigger at least.
 * - A list longer than `SEARCH_THRESHOLD` options gets a filter box at its top; typing narrows the
 *   list by label. A shorter list jumps to an option as its first letters are typed.
 * - Keys: ↓ ↑ Enter or Space open; ↓ ↑ Home End PageUp PageDown move; Enter picks; Escape closes
 *   without changing the value; Tab closes. Escape and Tab never reach a dialog the dropdown sits in.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { FloatingPortal, autoUpdate, flip, offset, shift, size as sizeMiddleware, useFloating } from '@floating-ui/react'
import { Check, ChevronDown, Search } from 'lucide-react'
import './dropdown.css'

export interface DropdownOption<V extends string = string> {
  value: V
  label: string
  disabled?: boolean
}

/** A list with more options than this gets a filter box at its top. */
export const SEARCH_THRESHOLD = 8

/** Options PageUp / PageDown move by. */
const PAGE = 8

/** Typed letters within this many milliseconds form one search ("ki" finds "Kiln …"). */
const TYPEAHEAD_MS = 600

export interface DropdownProps<V extends string = string> {
  value: V
  options: readonly DropdownOption<V>[]
  onChange: (value: V) => void
  /** Visible label above the trigger. */
  label?: string
  /** The accessible name when there is no visible label. */
  ariaLabel?: string
  /** Id of an element elsewhere that labels the trigger (a form field's own label). */
  labelledBy?: string
  describedBy?: string
  /** Shown when the value matches no option. */
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
  /** `md` is the shared control height (`--ctl-h`), `sm` the compact one (`--ctl-h-sm`). */
  size?: 'md' | 'sm'
  /** Fill the width of the container instead of fitting the chosen label. */
  fullWidth?: boolean
  /** Force the filter box on or off; by default it shows past `SEARCH_THRESHOLD` options. */
  searchable?: boolean
  searchPlaceholder?: string
  /** Id of the trigger button (a `<label htmlFor>` can point at it). */
  id?: string
  className?: string
}

function filterOptions<V extends string>(options: readonly DropdownOption<V>[], query: string): readonly DropdownOption<V>[] {
  const q = query.trim().toLowerCase()
  if (!q) return options
  return options.filter((o) => o.label.toLowerCase().includes(q))
}

/** The nearest enabled option from `from` in direction `step`, or `from` when there is none. */
function nextEnabled<V extends string>(list: readonly DropdownOption<V>[], from: number, step: number): number {
  for (let i = from + step; i >= 0 && i < list.length; i += step) if (!list[i].disabled) return i
  return from
}

function firstEnabled<V extends string>(list: readonly DropdownOption<V>[]): number {
  return list.findIndex((o) => !o.disabled)
}

function lastEnabled<V extends string>(list: readonly DropdownOption<V>[]): number {
  for (let i = list.length - 1; i >= 0; i--) if (!list[i].disabled) return i
  return -1
}

export function Dropdown<V extends string = string>({
  value,
  options,
  onChange,
  label,
  ariaLabel,
  labelledBy,
  describedBy,
  placeholder = 'Choose…',
  disabled = false,
  invalid = false,
  size = 'md',
  fullWidth = false,
  searchable,
  searchPlaceholder = 'Type to filter…',
  id,
  className = '',
}: DropdownProps<V>) {
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const baseId = id ?? `dd-${autoId}`
  const labelId = `${baseId}-label`
  const listId = `${baseId}-list`
  const optionId = (i: number) => `${baseId}-opt-${i}`

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const withSearch = searchable ?? options.length > SEARCH_THRESHOLD

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const typed = useRef({ text: '', at: 0 })

  const selectedIndex = options.findIndex((o) => o.value === value)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null
  const shown = useMemo(() => (withSearch ? filterOptions(options, query) : options), [options, query, withSearch])
  // The name the list and the filter box carry, from whichever label the trigger has.
  const name = label ?? ariaLabel ?? (labelledBy ? document.getElementById(labelledBy)?.textContent?.trim() : undefined) ?? 'options'

  const openList = () => {
    if (disabled) return
    setQuery('')
    setActive(selectedIndex >= 0 && !options[selectedIndex].disabled ? selectedIndex : firstEnabled(options))
    setOpen(true)
  }

  const close = (returnFocus: boolean) => {
    setOpen(false)
    setQuery('')
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true })
  }

  const pick = (o: DropdownOption<V> | undefined) => {
    if (!o || o.disabled) return
    close(true)
    if (o.value !== value) onChange(o.value)
  }

  const { refs, floatingStyles, isPositioned } = useFloating({
    open,
    placement: 'bottom-start',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip({ padding: 8, fallbackPlacements: ['top-start', 'bottom-end', 'top-end'] }),
      shift({ padding: 8 }),
      sizeMiddleware({
        padding: 8,
        apply({ rects, availableHeight, elements }) {
          elements.floating.style.minWidth = `${Math.round(rects.reference.width)}px`
          elements.floating.style.maxHeight = `${Math.max(140, Math.min(380, Math.floor(availableHeight)))}px`
        },
      }),
    ],
  })
  // A press anywhere outside the trigger and the list closes it, leaving the focus where it went.
  // (Escape is handled with the other keys, so it never also closes a dialog the dropdown sits in.)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (target && (triggerRef.current?.contains(target) || popRef.current?.contains(target))) return
      setOpen(false)
      setQuery('')
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [open])

  // The filter box takes the focus while the list is open; without one the trigger keeps it.
  useEffect(() => {
    if (open && withSearch && document.activeElement !== searchRef.current) searchRef.current?.focus({ preventScroll: true })
  }, [open, withSearch, isPositioned])

  // Keep the active option in view inside the list (never scrolls the page).
  useEffect(() => {
    const list = listRef.current
    if (!open || !list || active < 0) return
    const el = list.querySelector<HTMLElement>(`[data-index="${active}"]`)
    if (!el) return
    const top = el.offsetTop
    const bottom = top + el.offsetHeight
    if (top < list.scrollTop) list.scrollTop = top - 4
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 4
  }, [open, active, isPositioned, shown])

  const typeahead = (key: string, now: number) => {
    const t = typed.current
    t.text = now - t.at > TYPEAHEAD_MS ? key : t.text + key
    t.at = now
    const q = t.text.toLowerCase()
    const start = t.text.length === 1 ? active + 1 : Math.max(active, 0)
    for (let k = 0; k < shown.length; k++) {
      const i = (start + k) % shown.length
      if (!shown[i].disabled && shown[i].label.toLowerCase().startsWith(q)) {
        setActive(i)
        return
      }
    }
  }

  const isPrintable = (e: ReactKeyboardEvent) => e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey

  const onKeyDown = (e: ReactKeyboardEvent, fromSearch: boolean) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        openList()
      } else if (!fromSearch && isPrintable(e)) {
        openList()
        if (withSearch) {
          // The letter typed on the trigger starts the filter, in the box that now takes the focus.
          e.preventDefault()
          setQuery(e.key)
          setActive(firstEnabled(filterOptions(options, e.key)))
        } else {
          typeahead(e.key, e.timeStamp)
        }
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActive((a) => (a < 0 ? firstEnabled(shown) : nextEnabled(shown, a, 1)))
        return
      case 'ArrowUp':
        e.preventDefault()
        setActive((a) => (a < 0 ? lastEnabled(shown) : nextEnabled(shown, a, -1)))
        return
      case 'PageDown':
        e.preventDefault()
        setActive((a) => {
          let i = Math.max(a, 0)
          for (let k = 0; k < PAGE; k++) i = nextEnabled(shown, i, 1)
          return i
        })
        return
      case 'PageUp':
        e.preventDefault()
        setActive((a) => {
          let i = Math.max(a, 0)
          for (let k = 0; k < PAGE; k++) i = nextEnabled(shown, i, -1)
          return i
        })
        return
      case 'Home':
      case 'End':
        // In the filter box these keys move the text cursor.
        if (fromSearch) return
        e.preventDefault()
        setActive(e.key === 'Home' ? firstEnabled(shown) : lastEnabled(shown))
        return
      case 'Enter':
        e.preventDefault()
        pick(shown[active])
        return
      case ' ':
        if (fromSearch) return
        e.preventDefault()
        pick(shown[active])
        return
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        close(true)
        return
      case 'Tab':
        // The filter box sits in a portal at the end of the page: Tab returns to the trigger.
        if (fromSearch) {
          e.preventDefault()
          e.stopPropagation()
          close(true)
        } else {
          close(false)
        }
        return
      default:
        if (!fromSearch && isPrintable(e)) typeahead(e.key, e.timeStamp)
    }
  }

  const setTrigger = (el: HTMLButtonElement | null) => {
    triggerRef.current = el
    refs.setReference(el)
  }
  const setPop = (el: HTMLDivElement | null) => {
    popRef.current = el
    refs.setFloating(el)
  }

  const activeId = open && active >= 0 && shown[active] ? optionId(active) : undefined

  const trigger = (
    <button
      ref={setTrigger}
      id={baseId}
      type="button"
      role="combobox"
      className={[
        'dd',
        `dd--${size}`,
        fullWidth ? 'dd--full' : '',
        open ? 'is-open' : '',
        invalid ? 'is-invalid' : '',
        label ? '' : className,
      ]
        .filter(Boolean)
        .join(' ')}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-labelledby={label ? labelId : labelledBy}
      aria-label={label || labelledBy ? undefined : ariaLabel}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      aria-activedescendant={withSearch ? undefined : activeId}
      disabled={disabled}
      title={selected?.label}
      onClick={() => (open ? close(false) : openList())}
      onKeyDown={(e) => onKeyDown(e, false)}
    >
      <span className={`dd__value${selected ? '' : ' is-placeholder'}`}>{selected?.label ?? placeholder}</span>
      <ChevronDown className="dd__chevron" size={16} aria-hidden="true" />
    </button>
  )

  const popup = open ? (
    <FloatingPortal>
      <div
        ref={setPop}
        className={`dd-pop dd-pop--${size}`}
        // Transparent (still focusable) until it has its place, so it never flashes at the corner.
        style={{ ...floatingStyles, opacity: isPositioned ? undefined : 0 }}
      >
        {withSearch ? (
          <div className="dd-search">
            <Search className="dd-search__icon" size={14} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              className="dd-search__input"
              role="combobox"
              aria-label={`Filter ${name}`}
              aria-controls={listId}
              aria-expanded="true"
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              placeholder={searchPlaceholder}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => {
                const q = e.target.value
                setQuery(q)
                setActive(firstEnabled(filterOptions(options, q)))
              }}
              onKeyDown={(e) => onKeyDown(e, true)}
            />
          </div>
        ) : null}
        <ul ref={listRef} id={listId} role="listbox" aria-label={name} className="dd-list" tabIndex={-1}>
          {shown.length === 0 ? (
            <li className="dd-empty" role="presentation">
              {query.trim() ? `Nothing matches “${query.trim()}”.` : 'Nothing to choose from.'}
            </li>
          ) : (
            shown.map((o, i) => {
              const isSelected = o.value === value
              return (
                <li
                  key={o.value}
                  id={optionId(i)}
                  role="option"
                  data-index={i}
                  aria-selected={isSelected}
                  aria-disabled={o.disabled || undefined}
                  className={['dd-opt', i === active ? 'is-active' : '', isSelected ? 'is-selected' : '', o.disabled ? 'is-disabled' : '']
                    .filter(Boolean)
                    .join(' ')}
                  onMouseMove={() => {
                    if (i !== active && !o.disabled) setActive(i)
                  }}
                  // Keep the focus where it is (the trigger or the filter box).
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o)}
                >
                  <span className="dd-opt__label">{o.label}</span>
                  {isSelected ? <Check className="dd-opt__check" size={14} aria-hidden="true" /> : null}
                </li>
              )
            })
          )}
        </ul>
        {withSearch && query.trim() && shown.length > 0 ? (
          <p className="dd-count" aria-live="polite">
            {shown.length} of {options.length}
          </p>
        ) : null}
      </div>
    </FloatingPortal>
  ) : null

  if (!label) {
    return (
      <>
        {trigger}
        {popup}
      </>
    )
  }
  return (
    <div className={`field dd-field${fullWidth ? ' dd-field--full' : ''} ${className}`.trim()}>
      <span id={labelId} className="field__label">
        {label}
      </span>
      {trigger}
      {popup}
    </div>
  )
}
