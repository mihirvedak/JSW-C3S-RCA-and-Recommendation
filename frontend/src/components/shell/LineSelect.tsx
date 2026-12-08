/** The line picker in the top bar, shown only when the account has more than one line. */

import { Dropdown } from '../ui/Dropdown'

export interface LineOption {
  id: string
  name: string
  plant: string
}

export function LineSelect({ lines, value, onChange }: { lines: readonly LineOption[]; value: string; onChange: (id: string) => void }) {
  return (
    <Dropdown
      label="Line"
      value={value}
      onChange={onChange}
      options={lines.map((l) => ({ value: l.id, label: l.plant ? `${l.name} · ${l.plant}` : l.name }))}
      searchPlaceholder="Find a line…"
    />
  )
}
