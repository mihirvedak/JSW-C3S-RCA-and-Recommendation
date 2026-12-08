/**
 * Finding a device: the line's own devices, then whatever the account's device search finds
 * (`PUT /api/account/devices/{page}/{limit}`, 300 ms after the last keystroke), in a combobox whose
 * matching is ours (`filteredValues`). Rows stay once shown, so a chosen device never loses its
 * title. A chosen device's sensors are read once.
 */

import type { DeviceSearch } from './useDeviceSearch'
import { Combobox } from './ui'

export function DeviceAutoComplete({
  search,
  value,
  onChange,
  label = 'Device',
  helpText,
  errorText,
}: {
  search: DeviceSearch
  value: string | null
  onChange: (devID: string | null) => void
  label?: string
  helpText?: string
  errorText?: string
}) {
  const error = errorText ?? (search.searchError ? `The device search failed: ${search.searchError}` : undefined)
  const ids = search.filteredValues ?? search.ids
  return (
    <Combobox
      label={label}
      listLabel="Devices"
      placeholder="Search by device id or name"
      inputValue={search.query}
      onInputChange={(v) => {
        search.setQuery(v)
        if (value && v !== search.title(value)) onChange(null)
      }}
      options={ids.map((id) => ({ value: id, title: search.title(id), description: search.description(id) }))}
      onSelect={(id) => {
        search.setQuery(search.title(id))
        onChange(id)
      }}
      isLoading={search.searching && ids.length === 0}
      helpText={search.searching ? 'Searching the account’s devices…' : helpText}
      errorText={error}
      emptyText="No device matches; keep typing to search the account."
    />
  )
}
