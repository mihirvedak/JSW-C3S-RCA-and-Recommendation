# Requirements and decisions — C3S RCA and Recommendation

Every decision, dated, with who decided. Per-client facts are in their own sections, never in code.
The architecture follows [docs/CONFIGURABLE_APP_PLAYBOOK.md](docs/CONFIGURABLE_APP_PLAYBOOK.md); where this app
differs from the playbook's reference app, the difference is listed here.

## Making the app configurable (decided with the user, 2026-11-20)

The app was written for two clients in code (`frontend/src/config/clients/jsw.ts`, `adani.ts`). It now serves every
client from one codebase: each IOsense account keeps its own Settings document, edited in the app.

| Topic | Decision | Notes |
|---|---|---|
| Framework | Stay on Vite (React 19, TypeScript) | The playbook's reference app is Next.js; the project template fixes Vite. Vite builds static files too. |
| Sign-in | Keep the app's own gate: the `?token=` SSO exchange, a pasted session token, ~~and Sign out~~ (Sign out removed 2026-12-08, see "Top bar" below) | Not `@faclon-labs/app-sdk`. The template's username/password login from `.env` is not used: the API has no such route. The account and master user come from `getSubUsers`. |
| Who sees what | One Settings document per account (`configType` `C3S_RCA`); an account sees only its own lines | The plant dropdown is gone. |
| Entity | A kiln line, with the plant name as a field; `?line=<id>` | |
| Who edits | The account's master user only; sub-users see Settings read-only with the master's email | If the role check fails, Settings says so and never tells a possible master they are not one. |
| Design system | ~~`@faclon-labs/fds` everywhere, light and dark~~ Superseded 2026-12-08: the earlier design language (`App.css`) on every screen, Settings included | FDS stays installed, unused. Highcharts stays 12.6.2. See "Back to the earlier design" below. |
| Sensor meaning | The role list stays in code (predicted C3S, lab C3S, free lime required; ~30 optional); Settings maps each role to a device + sensor | An unmapped role switches its feature off and says so. |
| Sensor names | Tag-map files are imported per device in Settings (preview, never overwrite unless Replace); every name stays editable | Format `c3s-tag-map` v1. |
| Insight wording | The wording rules stay in code (`config/rcaParameters.ts`); each line can add extra names per role (`insightAliases`) | A line's own names are tried first. |
| Timezone | The viewer's browser zone, everywhere | Asked for by the user. Insight event times and shift hours are plant-local text: a viewer whose computer is not on the plant's zone sees them offset. Tests pin `Asia/Kolkata`. |
| Data cut-off | Hard cut-off per line in Settings (`dataEnd`, an ISO instant): nothing after it is fetched or shown | As Adani asked; the playbook's "opening days" were not adopted. |
| SHC Optimizer link | Per line in Settings; empty = no link | |
| C3S match tolerance | Fixed 15 min in code | Same for every plant so far. |
| Environment variables | `VITE_DISPLAY_TIMEZONE`, `VITE_DATA_END`, `VITE_SHC_OPTIMIZER_URL`, `VITE_C3S_MATCH_TOLERANCE_MIN` removed | One build serves every client. |
| Logo | No logos; the header shows the plant and line names | Adani's bundled logo was removed. |
| Reference values | Kept as a worked example (the kiln filling formula and bin thresholds), shown without the client's name | User, 2026-11-20. |
| Refresh | Live ranges reload every `refreshSeconds` (Settings, ≥ 60 s, default 300 s) while the tab is visible; Refresh stays | A reload keeps the data on screen. Fixed (custom) ranges never reload. |
| Opening range | Account-wide in Settings, default 7 days | Adani's request of 2026-10-28 made 7 days the default. |
| Doc-only fields | `outputs` and `notes` moved here (below), not into Settings | |
| Migration | A one-off script writes each account's first document through the app's own save code | Run on 2026-11-20 after the user's go-ahead: JSW `6b0007b10ae0c0923acc7fc9`, Adani `6b0007b9c08a07202f246c88` (see iosense.md). |
| Tests | Unit tests on Vitest; end-to-end on Playwright against live IOsense, every write to `userConfig` blocked | The replayed-payload scripts were retired. |
| Deploy | Static build through the IOsense deployer; the build calls the connector directly | The connector answers CORS for any origin (verified 2026-11-20). The `/api` proxy is for development only. |
| Delivery | Work on the user's branch; the user commits | |

### Back to the earlier design (asked by the user, 2026-12-08)

Everything stays configurable, but the UI looks as it did before Settings existed.

- Dashboard views (Executive View, C3S Analysis, Trend Analysis) restored exactly as at commit `f110e7c` (components and
  `App.css`), with only the configuration wiring kept: the line comes from Settings, plus its plant name, data cut-off
  and SHC Optimizer link. The brief's fixed zone colours, the old time picker (with "End: Now") and mouse-wheel zoom are
  back. (Mouse-wheel zoom was removed again later the same day: see "UI and UX pass" below.)
- The single top bar is kept (view tabs inside it, Settings gear, line picker when there is more than one line), drawn
  in the earlier `.appbar` look.
- Settings is rebuilt in the earlier design language with every feature kept; the Appearance section is gone, because
  the earlier design is light-only.
- `@faclon-labs/fds` stays installed (user's choice) but no screen uses it; the FDS sections below describe the
  2026-11-20 build and no longer apply.
- Fixed while restoring: list keys in the shift summaries (an insight can repeat a line within one shift, which made
  React report duplicate keys on Adani's Executive View); IOsense's "." placeholder is no longer taken as a sensor name.

### Work ported from the other client's app (decided with the user, 2026-12-08)

The user built new features in another workspace serving another client (workspace `ec084593…`, branch `adani-aws`,
commits `f37bb69` "freelime added" to `344be15`, the SHC Optimizer hand-off) and wrote them up as
`RECENT_CHANGES_PROMPT.md` (workstreams A–G). They are ported here from that app's code, configurable per line, in the
earlier design language. Asked and answered before building:

| Topic | Decision | Notes |
|---|---|---|
| Scope | Workstreams A–G only | Not ported: that app's trend card dialog, RangeStats, Dropdown and Reset-zoom button (from before "freelime added"), nor its ADN connector, SSO and environment changes. |
| Layout | The source app's layout | Executive View is a 2 × 2 grid (C3S and free lime distributions, then trends) over the last shifts beside the compliance table. The C3S tab is now **C3S and Free Lime Analysis**: the C3S and free lime trends beside RCA over Recommendations, laboratory quality full width below. Process Monitoring left it and became **Process Parameters** on Trend Analysis (`ProcessMonitor.tsx` deleted). |
| Free lime prediction | New optional role `predictedFreeLime`, mapped in Settings → Roles by the master user | Until it is mapped (or while it has no readings), the free lime charts show the laboratory free lime alone and say so. No tag was invented: neither client's predicted free lime tag is known. |
| Recommendations key | Per line, Settings → Insight → Recommendations: Automatic, or one key of `result.rca` shown exactly as the insight published it | Settings only, no control on the panel. The keys offered are those the insight's latest results carry (`rows.recommendations`, `recommendations`, `brief.do`, `detail.recommendations`, `actions_detail`, `do`, `raw` …); any path can be typed. A result without the key says so on the panel and the automatic reading follows. |
| RCA sections (v17) | Per line, Settings → Insight → RCA sections: Quality and SHC, both off by default | Causes and watch rows always show; the C3S and free lime change of the quality rows is always in the RCA panel's header. Off by default as the other client's plant asked (2026-12-03). |
| Parameter groups | Stored per line in the Settings document; set up in the new Settings → Parameter groups section only | The dashboard bar only applies them. Up to 8 process parameters a group, 30 groups a line. The viewer's current pick and chart mode stay in the browser, per line (`c3s.processParams.pick.v1:<account>/<line>`). |
| Optimizer hand-off | The line's SHC Optimizer link (unchanged, Settings → General) with the card's section appended as `section=` (`?` or `&` from the link itself) | The button's wording is the card's own (`rows.handoff.label`). A result from before v17 that states `shc_optimizer` / `_section` / `_label` uses those; one that states nothing keeps the sentence test. |
| Live Settings documents | Not written | Every new field has a default in `normalizeSettings`, so the stored JSW and Adani documents read as before. |

Choices made in porting (not asked):

- A band on a v17 row is printed as given, at the row's own precision; whether a reading is inside it is the row's own
  `level`, never judged by the app (the source app printed "inside" / "outside").
- The comparison palette alternates mid and dark colours: the source app's palette had neighbours of almost the same
  lightness (contrast 1.09–1.75), which the prompt's "distinct in hue and lightness" rule does not allow. Every colour
  keeps 3:1 against the white plot (unit-tested).
- A long text on a v17 row wraps under its label instead of running past the panel.
- A v17 row's sub-rows sit indented in a tinted block, without the source app's coloured left strip: the earlier
  design uses only 1px neutral dividers, and colour stays on the deviations. (Since the UI and UX pass below: indented
  behind a 1px neutral rule, with no tint, because a card holds no box of its own.)
- Each time picker gets its own element ids (three can be on one page now).

### UI and UX pass (decided with the user, 2026-12-08)

The user asked for the nested boxes to line up, for the mouse wheel to stop zooming the charts (drag-to-zoom is the
way to zoom), for the browser's native dropdowns to become one app-level dropdown built on the design tokens and used
everywhere, and for any other UI improvement worth making. Asked and answered before building:

| Topic | Decision | Notes |
|---|---|---|
| Boxes inside boxes | Keep the nesting, align it: at most panel → card, never a third level | Every card in a panel has the same border, radius and inset (`--inset-card`) and the same gap (`--gap-card`). The third levels became dividers or indents: a shift card's Recommendations (now under a divider) and a v17 row's sub-rows (now behind a 1px rule). |
| Dropdown | One `Dropdown` (`components/ui/Dropdown.tsx`), in App.css tokens, replacing every native `<select>`: the shift day, the RCA event, the top-bar line, Settings' `SelectField` (line, recommendation key, opening range, sensor group) | A filter box shows on lists of more than 8 options. Two-line options, option groups and merging Settings' typing `Combobox` were offered and not chosen. |
| Mouse wheel on charts | Never zooms, on every chart; the page scrolls | The `mouse-wheel-zoom` module is no longer loaded, and `lib/highchartsTheme.ts` turns the option off for every chart. Drag to zoom, Shift-drag to pan and Reset zoom stay. |
| Highcharts credit | Hidden on every chart | |
| Empty trend cards | Collapsed into one line per panel | On Trend Analysis, a laboratory or process trend with no reading in the window is named in one dashed card under the grid instead of drawing an empty card (JSW: 19 of 20 laboratory trends on 2026-12-08). |
| RCA column (C3S and Free Lime Analysis) | Each panel as tall as its content | The column ends where the RCA and its recommendations end, never past the two charts; when they are longer they share the height and scroll inside. No panel carries a block of empty white. |
| Control height | One token for every control | `--ctl-h` 32 px (buttons, toggles, dropdowns, fields, time picker, Data sources), `--ctl-h-sm` 28 px for compact ones; panel headers at least 52 px, so panels side by side keep one header height. |

Choices made in building (not asked):

- New tokens in `App.css` `:root`: `--c-hover`, `--c-focus`, `--c-focus-tint`, `--c-brand-hover`, `--radius-xs`,
  `--shadow-pop`, `--ctl-h`, `--ctl-h-sm`, `--ctl-px`, `--ctl-font`, `--panel-head-h`, `--inset`, `--inset-card`,
  `--gap-card`, `--z-pop`, `--dur-fast`. Chart options repeat the colour values they need (`CHART_TOKENS`), since SVG
  attributes cannot read CSS variables.
- The dropdown list opens in a portal above everything but toasts (`--z-pop` 150, over Settings' dialogs at 100), so
  a scrolling panel or a dialog never clips it. Escape and Tab inside an open list never reach a dialog around it.
- The Specification Compliance table runs edge to edge in its panel (`.panel--table`), its parameter names on the
  panel title's edge; its header row stays pinned while the table scrolls.
- Highcharts' own Reset zoom button (event trends, Process Parameters) is drawn like the app's small button.
- C3S vs Free Lime Zones (Trend Analysis), asked by the user with a screenshot: the target box is a dark outline only,
  so the zone colours and the samples inside it show. It had rendered as a solid dark rectangle hiding them, because
  Highcharts' polygon series fills with its colour whatever `fillColor` says; it is now a line through its corners.
  The box and the zone fills are kept out of the charts' keyboard navigation (they are a backdrop).
- Every chart loads Highcharts' accessibility module through `lib/highchartsTheme.ts` (the C3S distribution
  never loaded it, and warned when it rendered first).
- Settings: single-line panel titles are centred in their header; the file picker's "Choose file" button is drawn
  as the app's button. On Trend Analysis the RCA event picker's label matches the figures beside it.
- End-to-end: `tests/e2e/ui.e2e.ts` covers the dropdown (keyboard, filter, Escape, outside click, focus) and the
  charts (the wheel scrolls the page, a drag zooms, no credit); the line picker and recommendation-key steps in
  `frame.e2e.ts` and `port.e2e.ts` now open the dropdown and click the option.

### Top bar (asked by the user, 2026-12-08)

- The product name ("C3S Quality Intelligence") is gone from the bar. In its place: the kiln line's name as the page
  heading, with the plant's name under it. On Settings the bar names the line open in the rail (as typed in the draft),
  or says "Settings" before the account has a line; on the dashboard's loading and first-run screens, before a line is
  known, the left of the bar is empty. The browser tab title is unchanged.
- The data clock ("Data through …", the live / behind dot and "refreshed … ago") is gone from the bar. The page still
  says when the feed is behind (the "Feed is behind" notice) and the time picker still names the newest data.
- Sign out is gone. The launchpad's link signs the viewer in, and a new link replaces the stored session; a session the
  platform rejects returns to the sign-in gate by itself. There is no in-app way to switch accounts without a new link.
- Refresh, Settings, the view tabs and the line picker (with more than one line) stay.

### RCA cards (asked by the user, 2026-12-08)

- The insight's `basis` lines ("basis: ash from the coal-flow change at reference ash %, …"; four kinds on JSW) and the
  grey line under a row (`note`: "pushes C3S the other way (not a cause of this event)", "moved with C3S; verify the raw
  mix with QC, …") are no longer shown. The insight writes them under Root cause and Watch on the RCA panel (JSW, newest
  50 results); the Recommendations panel and the Settings key preview draw rows the same way, so they show neither
  either. The shift cards are built from the shift summary, not from these rows. The parser still reads both.
- "reference" after the numbers stays as the insight writes it, with no definition added to the card: the user says the
  data-science team will remove it from the insight. What the reference is: iosense.md, "What the RCA card's reference
  is".

### FDS rulings (asked of the user, 2026-11-20) — superseded 2026-12-08

FDS asks for a person's ruling where its rules are silent (G27). These were given:

- **Top bar only, no side nav.** The three views (Executive View, C3S Analysis, Trend Analysis) are tabs in the top bar,
  with a Settings icon in the top-right corner. FDS's AppShell always draws a side nav, so the bar is a composite of FDS
  parts (G18) in `frontend/src/components/shell/`.
- **Sticky Save bar on Settings.** FormGroup R17 leaves a sticky action bar "not decided, ask"; it is allowed here,
  using the pattern's own sticky stylesheet.
- **Settings layout.** FDS's Settings pattern: the sections in a left rail, with a line picker and "Add line" above them.

### What the move to FDS changed for the reader (2026-11-20) — reverted 2026-12-08

- Zone colours come from the FDS chart palette; the original brief's fixed hues (yellow, orange, light blue, dark blue,
  green) are no longer used. Actual (laboratory) C3S is the first palette colour in every chart, predicted C3S the
  prediction colour.
- Root-cause severity badges: a cause is Negative (red), a watch Notice (amber). Zone badges: Good clinker Positive, any
  deviation Notice, Not classified Neutral.
- Charts: the mouse wheel no longer zooms (FDS charts never zoom on the wheel); drag to zoom and FDS's Reset zoom remain,
  Shift-drag pans. Details the FDS tooltip cannot hold (band position, class, prediction error, lime level) show under
  the chart; the event trends lose their "+N min from the event" tooltip line.
- The time picker is FDS's date-range picker; the old "End: Now" shortcut is gone ("Last …" ranges still end at the
  newest data and stay live).
- Titles are in sentence case; compliance shares carry a Good / Attention / Poor word beside the number.

### FDS open questions (closest rule taken, 2026-11-20) — no longer apply since 2026-12-08

FDS asks for a ruling where its rules are silent or clash (G27). Each was decided by the closest rule and is open for a
ruling by the user or the FDS maintainers:

1. Dashboard pattern: the picker width token `--ds-dp-full-w` is refused by the audit (G17); the parent is
   `calc(var(--spacing-64) * 7)` instead. The pattern's layout parts are not exported in 2.0.0, so its 12-column grid is
   app CSS built the pattern's way.
2. Charts under the page's single picker use `hideTimePicker` (Dashboard pattern ruling of 2026-11-05) rather than
   `fixedRange`; charts with their own window (48 h, an event's window) use `fixedRange` with a label.
3. Samples at irregular times do not fit LineChart's one-value-per-category model without resampling, so the trend and
   zone charts are custom ChartCore charts in the Chart card (C1 vs C6). ChartCore has no `role` prop; the prediction
   colour comes from palette slot 1, which equals the prediction role colour.
4. Styled-mode limits: the palette has no grey slot (not-classified intervals are left blank and named in the note);
   zone fills cannot be made translucent; an unfilled polygon cannot be drawn (the C3S target box shows as dashed band
   lines). FDS has no empty-data state for charts (an EmptyState card replaces a chart with no data).
5. A table in a dashboard cell has no visible heading (pattern), so "Specification compliance" is its accessible name only;
   its scroll height uses a container-query unit FDS does not document.
6. Settings: ThemeTiles is not exported, so Appearance is a RadioGroup over the themes; the user-approved sticky Save bar
   also carries the unsaved-changes summary; the data cut-off is a text field ("YYYY-MM-DD HH:mm", viewer's time) because
   DatePicker takes a time only on ranges; AutoComplete cannot accept typed text, so a typed insight ID is its own field;
   removing a device or sensor asks first although Discard can undo it; Devices' table toolbar has a primary "Add device"
   beside the Save bar's primary Save (Settings pattern R9 precedent).
7. Sign-in: whether a PasswordInput fits a session token is not decided by the SignIn pattern; the legal links are the
   pattern's own iosense.io ones.

### Defaults chosen in code (2026-11-20)

- A new line puts no cap on predictions beyond the C3S range (`predictedC3SMax` 80). Adani's file keeps its own 50.
- Reference values offered by "Reset to reference values" are Adani Line 1's, labelled so in code only; the Settings page
  shows them as a worked example without naming the client, because every account's master user sees them: the kiln filling formula
  (22.56 % at 448 t/h and 3.31 rpm; norm 14–16 %, flag above 18 %, speed target 19 %, kiln stopped below 0.5 rpm) and the
  bin-status thresholds (68 % good, 50 % attention).
- Refresh interval 300 s; the minimum is 60 s, because a reload of a 7-day range is tens of requests.

## Settings document

- Stored as one IOsense userConfig document per account, `configType` `C3S_RCA`, title "C3S RCA and Recommendation -
  Settings". Created on the master user's first Save, never on page load.
- Read through `normalizeSettings` (`frontend/src/lib/settings-defaults.ts`), which never throws, fills every field and
  keeps unknown fields. Saved through `writeSettings` (`services/settings/save-settings.ts`): conflict check, write,
  read-back comparison. Every save adds a change-log line (newest first, 50 kept).
- Client files are imported through the app (`frontend/src/lib/imports.ts`): `c3s-line` (a whole line), `c3s-tag-map`
  (one device's sensors), `c3s-bin-limits` (the kiln-feed bin table). All carry `format` and `version: 1`.
- Per-line fields added on 2026-12-08, read with defaults from older documents and files (no migration):
  `recommendationKey` (null), `rcaSections` (`{ quality: false, shc: false }`), `parameterGroups` (`[]`), and the
  optional role `predictedFreeLime`.

## Clients

### JSW Cement, Nandyal — Kiln line

- Account: nandyal@jsw.com (master user, 77 sub-users). Token: `JSW_Nandyal_PAT` in `.env.local`.
- Line file: [clients/jsw-nandyal/line.json](clients/jsw-nandyal/line.json), exported 2026-11-20 from the code spec
  configured 2026-10-31 from the plant's two lists (the C3S model's tag list and the quality-laboratory device table).
- RCA insight `INS_c3snandyalrca` ("C3S RCA Live"). Not in the account's own insight list; read by id. Regenerated on
  2026-11-20: 1,641 results, now run on the prediction, `level` no longer the lime level (see iosense.md); the app
  confirms the zone formula from each result's `zone` instead.
- SHC Optimizer: the Kiln SHC Optimization app on iosense.io (plant, 2026-11-02).
- 2026-11-20: the laboratory feed is running again (clinker C3S sample on 19 Nov; predicted C3S 48.04, no longer the
  42.256 repeated after 16 Oct).
- 2026-12-08: the insight was regenerated again: 1,673 of its 1,674 events are in row format v17 (to 21 Nov); its newest
  live result (8 Dec 12:00) is still in the older format, so both kinds show in one list (see iosense.md). No laboratory
  free lime or clinker C3S sample since 19 Nov, so the Executive View's free lime charts say so for the last 7 days. No
  predicted free lime tag is known (role `predictedFreeLime` unmapped).

What the model writes (`devicesIn/JSW_C3S/data`); the dashboard only reads these:

| Sensor | Value | Writer |
|---|---|---|
| JSW_C3S:D0 | Kiln coal ash used | JSW_S5 |
| JSW_C3S:D1 | PC coal ash used | JSW_S5 |
| JSW_C3S:D2 | Low-NOx ash used | JSW_S5 |
| JSW_C3S:D3 | AFR ash kg/kg | JSW_S5 |
| JSW_C3S:D4 | Total ash | JSW_S5 |
| JSW_C3S:D5 | Old physics C3S (hidden) | JSW_S5 |
| JSW_C3S:D6 | Scaled AFR ash % | JSW_S5 |
| JSW_C3S:D7 | Bogue + Ridge C3S (predicted C3S) | JSW_S9 |
| JSW_C3S:D8 | Ridge residual | JSW_S9 |

Open points from the plant's lists (2026-10-31, unchanged):

- No kiln speed, burning zone, secondary / tertiary air, kiln inlet O2 or cooler fan tags were supplied: the
  kiln-operation trends, kiln filling degree and cooler flow are not shown until they are. Calciner temperatures
  (JSWCALN_A1 D0 / D1) are listed but their ABB source tag is still to be confirmed.
- The quality table marked the clinker C3S (FLSCLINKER:D18) and free lime (D24) as "data not being captured" and the
  kiln-feed XRF as 1 or no samples a day against 12 expected.
- No AFR ash laboratory tag was supplied (the model writes its own AFR ash to JSW_C3S:D3 / D6).
- Specification limits come from the targets in the quality table headers; no kiln-feed bin limit table was supplied, so
  the compliance table judges laboratory rows only.
- Shift pattern not supplied: the default A 06–14 / B 14–22 / C 22–06 is used.
- The tag list gives the device of "Low-NOx ash used" as JSW_S5 (the writer); it is read as JSW_C3S:D2.
- C3S readings (laboratory and predicted) above 80 % or below 0 % are treated as missing (plant request, 2026-11-02).
- FLSBALLMILL:D161 "Remarks" is free text and is not listed as a sensor.

### Adani Cement — Line 1

- Account: datascience@faclon.com (Faclon Labs; master user). Token: `Data_Science_PAT` in `.env.local` (user,
  2026-11-20).
- Line file: [clients/adani/line.json](clients/adani/line.json), exported 2026-11-20 from the code spec built from the two
  tag maps (`adani_lab_tag_map.json`, `adani_raw_tag_map.json`) and `adani_lsl_usl_K05_round5.json`. The original files
  were not available on 2026-11-20; the line file carries their content as the code had it.
- RCA insight `INS_df1b3c1a11de`. Not in the account's own insight list; read by id.
- Data cut-off 28 Aug 2026, 03:00 IST (plant request, 2026-10-28). Prediction cap 50 %.
- SHC Optimizer: the Kiln SHC Optimiser app on demo.iosense.io.
- Insight results renamed "C3S RCA Live v17" / "C3S RCA Shift v17" on 2026-12-02, all in row format (see iosense.md).
  Predicted free lime: the other client's app names `ADANI_LAB:D60` (on its own IOsense deployment), which never reported
  there and is in neither of this line's tag maps, so the role `predictedFreeLime` is left unmapped here until the user
  maps it.

## Waiting on

- The original client files (Adani's two tag maps and bin-limit JSON; JSW's tag list and quality table), to keep beside
  the line files under `clients/`.
- JSW: the kiln-operation tags listed above.
