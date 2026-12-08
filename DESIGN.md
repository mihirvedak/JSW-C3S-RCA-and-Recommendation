# Design

The app keeps its own design language, the one it had before Settings existed (user ruling, 2026-12-08): the
industrial analytics theme in `frontend/src/App.css`. Every screen, Settings included, is built from it.
`@faclon-labs/fds` stays installed but no screen uses it.

## Rules

- Colours, spacing, radii and type come from the variables at the top of `App.css` (`--c-*`, `--sp-*`, `--radius*`):
  page `--c-page`, cards `--c-surface`, lines `--c-border`, text `--c-ink` / `--c-ink-2` / `--c-ink-3`, brand
  `--c-brand`, laboratory C3S `--c-actual` (blue), predicted C3S `--c-pred` (green), status `--c-low` / `--c-high` /
  `--c-ok` / `--c-warn` / `--c-info` with their `-bg` tints; interaction `--c-hover`, `--c-focus`, `--c-focus-tint`;
  popovers `--shadow-pop` at `--z-pop`.
- One control height: every button, segmented toggle, dropdown, text field and the time picker is `--ctl-h` (32 px);
  the compact variants (`.btn--sm`, `.dd--sm`) are `--ctl-h-sm` (28 px). Every panel header is at least
  `--panel-head-h` (52 px), so panels side by side keep one header height whatever their controls.
- Insets and nesting: a panel's header and body share `--inset`, so the title and the content start on one edge.
  Nesting is panel → card and never deeper: every card inside a panel (RCA summary and sections, recommendation rows,
  shift cards, trend and laboratory cards) has a 1px `--c-border` line, `--radius-sm` and `--inset-card` padding, and
  cards in a group sit `--gap-card` apart. Anything inside a card is split by a divider or an indent, not another box.
  A panel that is one table (`.panel--table`) runs it edge to edge, its first and last columns on the panel's inset.
- Building blocks are the App.css classes: `.panel` (with `__head`, `__title`, `__body`; `--scroll`, `--table`), `.btn`
  (`--primary`, `--ghost`, `--sm`, `--icon`), `.field`, `.badge--*`, `.notice--warn` / `--error`, `.state`, `.chip`,
  `.tabs`, `.toggle`.
- Every single-value choice is the app's Dropdown (`components/ui/Dropdown.tsx`, `dropdown.css`), never a native
  `<select>`: a `combobox` button with the chosen label and a chevron, and a list in a portal (it flips above when
  there is no room, and no panel or dialog clips it). A list of more than 8 options gets a filter box. Keys: ↓ ↑ Enter
  Space open; ↓ ↑ Home End PageUp PageDown move; Enter picks; Escape closes without a change. Settings' `SelectField`
  is the Dropdown in a field shell. Settings' typing `Combobox` (it searches devices and insights as you type) is a
  different control and stays.
- Charts (`lib/highchartsTheme.ts`, imported by every chart): the mouse wheel never zooms, so scrolling over a chart
  scrolls the page; zoom is a drag across the plot (Shift-drag pans) and Reset zoom returns. No "Highcharts.com" credit.
- Empty trends are named, not drawn: on Trend Analysis, parameters without a single reading in the window are listed
  in one dashed card under the grid ("No samples in the selected range", with their names) instead of a card each.
- A component with its own layout keeps it in a stylesheet beside it written with the same variables
  (`components/shell/shell.css`, `components/settings/settings.css`).
- Clinker zone colours are the brief's fixed ones (`lib/zones.ts`, `ZONE_STYLE`): green Good clinker, orange Overlimed,
  light blue Under burnt, dark blue Overburnt, purple Underlimed, yellow Undetermined, grey Not classified.
- Colour means status, and the status is always also a word.
- Light only: the earlier design has no dark theme.

## Frame

- One bar (`components/shell/TopBar.tsx`, the earlier `.appbar`): the kiln line's name as the page heading with its
  plant under it on the left (on Settings, the line open in the rail; "Settings" before there is a line), the line
  picker when the account has more than one line, the three view tabs on the bar's bottom edge, then Refresh and
  Settings (gear). No product name, no data clock and no Sign out (user, 2026-12-08): how fresh the data is shows on
  the page (the "Feed is behind" notice, the time picker's newest-data line).
- Below it, per view: the time-range bar (`ScopeBar`, with the Data sources toggle), then the view.
- "Leave without saving?" is a native `<dialog>` (`components/shell/LeaveDialog.tsx`).

## Settings

Same look as the dashboard (`components/settings/`): a rail with the line picker, Add line and the sections, the open
section's panels beside it, a sticky Save bar while there are unsaved changes, and its own small Modal, Drawer and Toast
(`settings/ui.tsx`) in the same style.
