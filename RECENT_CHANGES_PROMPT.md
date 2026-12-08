# Port the recent C3S dashboard work to another account

A ready-to-use prompt for an AI coding agent. Paste everything from
**"Prompt begins"** onward into the agent working on the target app, after filling in
[§1 Values you must supply](#1-values-you-must-supply).

Covers the work done between `freelime added` and `trend analysis page c3s selection,
executive view freelime addition and new root cause and recommendation changes`, plus the
SHC Optimizer hand-off.

**No device IDs, sensor/tag IDs or insight IDs appear below.** Every one is a placeholder.
The target account has its own devices and its own tag layout; substitute them once, in
config, and nothing else changes.

---

## 1. Values you must supply

Fill these in before handing the prompt over. The agent must not invent any of them.

| Placeholder | What it is | Where it goes |
|---|---|---|
| `<LAB_DEVICE>` | Device holding laboratory/quality samples | `config/deviceMappings.ts` |
| `<PROCESS_DEVICE>` | Device holding high-frequency process signals | `config/deviceMappings.ts` |
| `<INSIGHT_ID>` | RCA insight that emits the event and shift results | `config/environment.ts` |
| `<PREDICTED_PRIMARY_TAG>` | Model-predicted primary quality value | `config/deviceMappings.ts` |
| `<ACTUAL_PRIMARY_TAG>` | Laboratory-measured primary quality value | `config/deviceMappings.ts` |
| `<LIVE_SECONDARY_TAG>` | Laboratory-measured secondary value (the "free lime" analogue) | `config/deviceMappings.ts` |
| `<PREDICTED_SECONDARY_TAG>` | Model-predicted secondary value | `config/deviceMappings.ts` |
| `<LAB_TAG_MAP>` | Tag → name/unit/meaning map for the lab device | `config/tagMaps.ts` |
| `<PROCESS_TAG_MAP>` | Tag → name/unit/section/quality map for the process device | `config/tagMaps.ts` |
| `<OPTIMIZER_URL>` | Launchpad URL of the downstream optimizer app | `config/links.ts` |
| `<CONNECTOR_ORIGIN>` | Connector host for the target account | `config/environment.ts` |

**Two rules about these.** The pair `(device, tag)` is the only valid key — tag numbers are
not unique across devices, so never index by tag alone. And a tag whose name is unknown is
labelled by category and position, never given an invented name.

---

## 2. Assumed starting point

The target app is a React + Vite + TypeScript dashboard reading an IOsense connector, with:

- an API client that unwraps `{success, data}` (the platform returns failures as HTTP 200
  with `success:false`, so status codes are never trusted alone);
- device-data services for latest value (`lastDP`) and range (`getDataByStEt`);
- a paginated insight-result service;
- Highcharts for charts, a global time-range picker, and an RCA panel.

If any is missing, build it first — the work below sits on top.

---

# Prompt begins

You are extending an industrial quality dashboard. Implement the workstreams below.
Work in the order given: each builds on the last.

## Ground rules (apply to every workstream)

1. **Never fabricate a reading, label, target or recommendation.** If the insight or device
   does not supply a field, the UI renders an explicit "not supplied" state. Absent stays
   absent — never fill, interpolate or default.
2. **Do no arithmetic the source already did.** Where the insight supplies a value, a
   deviation, a target or a sign, print it. The only permitted arithmetic is choosing an
   arrow from a sign you were given, and printing a pair of numbers at one precision.
3. **Every lookup is keyed by `(device, tag)`.**
4. **Pure logic goes in `lib/`, data loading in `hooks/`, rendering in `components/`,
   IDs and tag maps in `config/`.** Anything pure takes its dependencies as arguments
   (pass storage in rather than touching `localStorage` inside the logic) so it is testable
   without a browser.
5. **Unit-test every `lib/` module you add.** Add browser coverage for each new panel.

---

## Workstream A — Secondary quality series as a first-class citizen

Today the app plots one quality value. Add a second, parallel series throughout.

**Config.** In `config/deviceMappings.ts` export `<LIVE_SECONDARY_TAG>`,
`<PREDICTED_SECONDARY_TAG>` and a display label for each. Export the labels as constants —
the panels must not hard-code wording.

**Data.** In the dashboard data hook, load both secondary series from the same lab range
fetch that already loads the primary ones. Expose them as `liveSecondary` and
`predictedSecondary` alongside the existing arrays. No extra request.

**New component `SecondaryTrend.tsx`** (Highcharts), read exactly like the primary trend:

- x axis is the selected range in plant time; drag to zoom, "Reset zoom" returns;
- the live series is laboratory-sampled (hours apart), the predicted series is model output;
- a line **breaks across a silence longer than ~2.5× the series' own median sample
  interval** rather than drawing a straight line through a gap — compute the interval from
  the data, do not hard-code it;
- band and target line come from the insight's own targets when it supplies them, otherwise
  nothing is drawn;
- RCA events are marked at the secondary value the insight reported for that event, coloured
  by the event's zone;
- **if the predicted tag has no readings in the range, draw the laboratory series alone and
  say in the legend that the prediction has no readings.** Do not substitute, and do not
  hide the chart. (Expect this: a newly specified predicted tag often is not reporting yet.)

**Acceptance.** With the predicted tag absent the chart still renders with one series and an
explicit note. With both present, two series, correct gaps, events marked.

---

## Workstream B — Executive View as a 2 × 2 grid

Restructure the management summary into two rows:

```
left column                          right column
─ primary distribution (actual|pred)  ─ secondary distribution (live|pred)
─ primary trend (actual vs pred)      ─ secondary trend (pred vs live)
─ last two completed shifts           ─ specification compliance table
```

- Each distribution has a **two-way toggle** and a sample count (`n = …`) beside it. Build
  both histograms with a shared helper that takes a bin width, and choose bin width per
  measure — the two quantities have very different ranges.
- When a dataset has no samples in the range, show an empty state that **names the tag and
  says what to do** ("pick a longer range, or one of the 'Last …' ranges, which end at the
  newest data"). A silent empty chart is a bug.
- Charts in a row must be one size, so the columns read as a pair. The compliance table is
  the exception: cap its height and scroll it inside its panel so the row ends where the
  panel beside it ends.
- Everything except the shift cards is driven by the **same global time selection and the
  same already-loaded data** as the analysis tab. Only the shift cards fetch their own
  windows.

**Acceptance.** Resizing the window keeps both columns aligned with no horizontal scroll.
Toggling a dataset changes only that panel.

---

## Workstream C — Process-parameter comparison workspace

Replace the old fixed process-monitor panel with a workspace. **Delete the old component**
rather than leaving it unused.

New files: `components/ProcessParameters.tsx`, `components/CompareChart.tsx`,
`components/ParameterGroupsBar.tsx`, `lib/compare.ts`, `lib/paramGroups.ts`,
`hooks/useParameterGroups.ts`.

### Picking

- List every process parameter **grouped by the tag map's sections**, searchable by name,
  section or tag.
- Tick up to `MAX_COMPARED` (use 8 — beyond that the chart stops being readable).

### Charting — `CompareChart.tsx`, two modes

- **Overlay** — one plot; **one y axis per unit**, so same-unit parameters share an axis and
  compare directly while different units keep their own scale.
- **Stacked** — one strip per parameter, sharing the time axis, the zoom and the event line,
  so shapes and timing align without scales fighting.

Both: plant time on x, a shared tooltip listing every parameter's reading at that moment,
gaps left as gaps, the RCA event marked, drag to zoom, "Reset zoom".

### `lib/compare.ts` (pure, fully unit-tested)

- `seriesStats(points)` → `{n, min, max, mean, std (population), latest}`, or `null` when
  empty.
- `pearson(a, b)` → `{r, pairs}` over **timestamps where both reported** — never interpolate
  to manufacture a pair. Return `null` below `MIN_PAIRS` (use 3) or when either series is
  flat (zero variance ⇒ r is undefined, not 0).
- `compareCsv(...)` → the compared readings as CSV for download.
- A fixed palette of 8 colours, **distinct in both hue and lightness** so neighbours stay
  apart for colour-blind readers.

### Saved groups — `lib/paramGroups.ts` (pure; storage injected)

- A group is `{id, name, sensorIds, updatedAt}`: a named set always compared together.
- Persist groups **and** the current pick + mode in local storage, **keyed per process
  device**, so another line gets its own groups. Suggested keys:
  `app.processParams.groups.v1:<devID>` and `app.processParams.pick.v1:<devID>`.
- Parsing **drops anything malformed rather than throwing** — a corrupt entry must never
  break the page.
- `cleanName` trims and single-spaces to a max length; ids are de-duplicated preserving
  first order and capped at `MAX_COMPARED`. Cap group count (30 is plenty).
- Bar actions: apply, save current pick as new, update group with current pick, rename,
  delete.

### Table

Under the chart, one row per parameter: latest, min, mean, max, std, reading count, and how
closely it moves with **the first parameter picked** (the Pearson figure, with its pair
count). Offer the CSV download.

**Acceptance.** Pick 3 parameters with mixed units → overlay shows the right number of axes;
stacked shows 3 strips sharing one zoom. Save a group, reload the page, apply it. Corrupt
the storage key by hand → page still loads with no groups.

---

## Workstream D — Per-view time ranges

Several views need a range **independent of the page**. Add one hook,
`hooks/useProcessRange.ts`, used by the process comparison, the full trend view and the lab
parameter dialog.

- Passing `null` means "follow the page": **fetch nothing** and use the rows the page
  already holds. This is the default and must stay instant.
- Given a window, fetch for that view alone, leaving the page's range untouched.
- **Process data**: day-sized parallel requests, thinned into ~5-minute buckets above a day,
  and at most the newest 7 days of a longer range — report that it was capped through a flag
  so the UI can say so rather than silently showing less.
- **Laboratory data**: samples are hours apart, so fetch the range **whole and unthinned**.
  Give lab loading its own rule object rather than reusing the process one.

Each view gets the **same picker control as the global scope bar** plus an explicit
"Follow page" affordance to return.

**Acceptance.** Changing a panel's own range leaves every other panel unchanged. Returning
to follow mode issues no request.

---

## Workstream E — Structured RCA card format

The insight gains a **row format**: the same content as structured rows, in the sections the
card renders. Treat the version as part of the result name (e.g. `… v17`), and **keep
reading the older sentence format** — results of both kinds coexist, and the views driven by
the legacy keys (zones, timeline, shift cards) must be unaffected.

### Parsing (`services/rcaService.ts`)

Add to the finding: `format` (the version string, `null` on older results) and `rows` (the
sections, `null` on older results).

Sections, rendered in this order: **quality, shc, causes, watch, recommendations, events,
handoff.** A section the insight omits is simply absent.

A row:

```ts
interface RcaRow {
  label: string | null
  actual: number | null
  target: number | null
  unit: string | null
  deviation: number | null   // what is wrong now
  move: number | null        // target − actual; recommendations carry this instead
  impact: number | null      // fitted effect on the primary value
  level: 'cause' | 'watch' | 'neutral' | ...
  monitorOnly: boolean       // never styled as a cause, whatever it carries
  rank: number | null
  events: number | null      // for shift cards: events carrying this row
  ref: string | null         // the reason behind a recommended target
  basis: string | null       // the evidence line under the sub-rows
  sub: RcaRow[]              // one nesting level
  text: string | null        // shown when the row has no numbers
}
```

Parser requirements:

- a row with **no label carries nothing to put on the left** → drop it;
- guard the recursion against cycles while still allowing the real two-level nesting;
- if every section is empty **and** there is no hand-off, return `null` rather than
  rendering a set of empty panels.

### Printing (`lib/rcaRowFormat.ts`, pure, unit-tested)

The insight has already rounded every value, so **print each row at its own precision**:

- `decimalsOf(v)` — decimals from the number's own text; 0 for integers and for exponent form;
- `pairDecimals(actual, target)` — **the longer of the two**, so the eye can compare them
  (`3.95 → 3.70`, not `3.95 → 3.7`);
- `signed(v, dp)` — a **true minus sign** (`−`, U+2212), not a hyphen;
- `arrow(v)` — `↓` / `↑` / nothing at all for no change;
- `impact(v)` — at least 1 decimal, so a fitted effect never prints bare as `+0`.

### Rendering

**`components/RcaRows.tsx`** — label left, numbers right:

```
① Fuel ash entering clinker   4.69 → 5.03 % of clinker  ↓ −0.34  → +1.25 % <primary>
     Kiln-coal ash             2.37 → 2.62 % of clinker  ↓ −0.25  → +0.4 % <primary>
     basis: historical fit per 1 % ash: …
```

Deviation coloured by the row's own `level`; a `monitorOnly` row always renders neutral.
A row with no numbers shows its `text` on the right instead.

**RCA panel** — render the ranked causes and the watch rows with their sub-rows and basis.
Per the plant's request, the quality and SHC sections are **not** separate panels: carry the
quality change in the panel header instead. The insight emits no confidence score, so never
show one.

**Recommendations panel** — each recommendation is a row carrying `move`, with the step to
take and the expected outcome beneath. A recommendation's `ref` explains *why* the target is
what it is — that is a reason, not a unit, so render it **under** the row rather than
crowding the numbers. Pre-format results keep being parsed from their sentences into the
same shape.

**Acceptance.** A legacy result and a row-format result both render correctly, side by side
in the same list. A result with rows but no hand-off shows no button.

---

## Workstream F — Laboratory parameter dialog

Clicking a parameter in the laboratory quality list opens a dialog with its full history.

- Opens **on the page's current range, charted from rows already loaded** — instant, no fetch.
- The dialog then has its own picker (Workstream D); a new range fetches for the dialog alone.
- Lab samples are hours apart (some parameters daily), so fetch whole and unthinned and
  **break the line across silences longer than ~8 h** rather than drawing through a sampleless
  day.
- Render through a portal; trap focus; close on `Esc` and on backdrop click.

---

## Workstream G — Optimizer hand-off

A recommendation may hand off to a downstream optimizer app.

- Put the URL in `config/links.ts` as a single default, overridable by an environment
  variable. Nothing else may hard-code it.
- When the card names a section of the optimizer, append it as a query parameter, choosing
  `?` or `&` by **inspecting the URL for an existing query string**. The optimizer ignoring
  an unknown parameter is fine — the link must still open.
- The card supplies whether to show the button and its wording. Never invent the label.
- `target="_blank"` with `rel="noopener noreferrer"`, and a visually hidden "(opens in a new
  tab)" for screen readers.

**Test the click, not just the attribute.** Assert that clicking opens a new tab whose URL
matches, with the optimizer host stubbed so the suite makes no outbound request. An
href-only assertion passes even when the link does not open.

---

## Verification before you report done

Run and make pass, in this order:

1. `tsc -b` and a production build — zero errors.
2. Unit tests for every new `lib/` module: comparison statistics, correlation (including the
   flat-series and too-few-pairs cases), group parsing (including malformed input), row
   formatting (precision pairing, signs, arrows).
3. Browser tests for each new panel, with **zero console errors**, covering: both compare
   modes, saving and applying a group, a per-view range diverging from the page's, a
   legacy *and* a row-format RCA result, the hand-off click, and an empty-dataset state.
4. Mobile width: no horizontal overflow on any tab.

Pin the e2e dev server to a **fixed free port with a strict-port flag**. A dev server that
silently moves to another port makes the suite test a stale app and report confusing
failures.

## Report honestly

State what passed, what you skipped, and anything you could not verify. If a predicted tag
turns out not to be reporting, say so plainly and leave the "no readings" state in place —
do not paper over it with a substituted series.

# Prompt ends
