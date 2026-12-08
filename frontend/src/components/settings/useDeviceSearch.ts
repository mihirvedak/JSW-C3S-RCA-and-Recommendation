/**
 * The device search behind DeviceAutoComplete: the line's own devices, then whatever the account's
 * device search finds 300 ms after the last keystroke, kept once shown; a chosen device's sensors
 * are read once.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { DeviceSpec } from '../../types/config'
import { searchDevices } from '../../services/settings/settingsApi'
import type { DeviceOption } from '../../services/settings/settingsApi'

export interface DeviceSearch {
  known: ReadonlyMap<string, DeviceOption>
  query: string
  setQuery: (q: string) => void
  searching: boolean
  searchError: string | null
  ids: string[]
  filteredValues: string[] | undefined
  title: (devID: string) => string
  description: (devID: string) => string
}

export function useDeviceSearch(lineDevices: readonly DeviceSpec[], selected: string | null, isActive: boolean): DeviceSearch {
  const [known, setKnown] = useState<Map<string, DeviceOption>>(() => new Map())
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const loaded = useRef(new Set<string>())

  const remember = (found: DeviceOption[]) =>
    setKnown((prev) => {
      const next = new Map(prev)
      for (const d of found) next.set(d.devID, d)
      return next
    })

  const lineLabel = (id: string) => lineDevices.find((d) => d.devID === id)?.label
  const title = (id: string) => lineLabel(id) ?? known.get(id)?.devName ?? id
  const description = (id: string) => (lineLabel(id) ? `${id} · on this line` : (known.get(id)?.devTypeName ? `${id} · ${known.get(id)!.devTypeName}` : id))

  // Text equal to the chosen device's title is that pick, not a search (AutoComplete Silent).
  const typed = query.trim() && !(selected && query === title(selected)) ? query.trim() : ''

  useEffect(() => {
    if (!isActive || !typed) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setSearching(true)
      searchDevices(typed, controller.signal)
        .then((found) => {
          remember(found)
          setSearchError(null)
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) setSearchError(err instanceof Error ? err.message : String(err))
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false)
        })
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [typed, isActive])

  // The chosen device's own sensor names and units, once per device.
  useEffect(() => {
    if (!isActive || !selected || loaded.current.has(selected) || known.get(selected)?.sensors.length) return
    loaded.current.add(selected)
    const controller = new AbortController()
    searchDevices(selected, controller.signal)
      .then((found) => remember(found.filter((d) => d.devID === selected)))
      .catch(() => {
        // The line's own names still list its sensors; IOsense's are extra.
        loaded.current.delete(selected)
      })
    return () => controller.abort()
  }, [selected, isActive, known])

  const ids = useMemo(() => {
    const out = new Set<string>(lineDevices.map((d) => d.devID))
    for (const id of known.keys()) out.add(id)
    return [...out]
  }, [lineDevices, known])

  const filteredValues = useMemo(() => {
    if (!typed) return undefined
    const q = typed.toLowerCase()
    return ids.filter((id) => {
      const fromSearch = known.has(id) && !lineDevices.some((d) => d.devID === id)
      return fromSearch || id.toLowerCase().includes(q) || (lineDevices.find((d) => d.devID === id)?.label ?? '').toLowerCase().includes(q)
    })
  }, [typed, ids, known, lineDevices])

  return { known, query, setQuery, searching, searchError, ids, filteredValues, title, description }
}

