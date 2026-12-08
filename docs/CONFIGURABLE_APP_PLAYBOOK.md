# Playbook: building a fully UI-configurable IOsense app

How the **Kiln SHC Optimization** app was built so that one codebase serves every client, with every plant-specific value set in the app's own Settings page. Use it to build a new app the same way, or to turn an app written for one client into a general one.

Reference implementation: this repository (`frontend/`). File paths below point into it. Where a pattern matters, the essential code is included, so the guide still works in a repo that cannot see this one.

---

## 0. How to use this file

1. Copy this file into the new repo (e.g. `docs/CONFIGURABLE_APP_PLAYBOOK.md`).
2. Add one line to the new repo's `CLAUDE.md`: `Follow docs/CONFIGURABLE_APP_PLAYBOOK.md for architecture, Settings, storage, testing and deploy.`
3. Start the AI session with the kickoff prompt in [Appendix A](#appendix-a--kickoff-prompt), filled in for the new app.

Vocabulary used below:

| Term | Meaning | In the kiln app |
|---|---|---|
| **Entity** | The thing an account has one or more of, each set up separately | A kiln |
| **Reading** | A value bound to an IOsense device + sensor | SHC, kiln feed, coal flow… |
| **Reference data** | Client-supplied numbers the app compares readings against | Golden bins: per kiln-feed band, target / LSL / USL / LCL / UCL per parameter |
| **Source** | An IOsense insight (Bruce) and its result type | `INS_…` + `GA_Model_RCA` |
| **Master user** | The account's parent user; the only one who can edit Settings | — |

---

## 1. The one rule

**Nothing client-specific lives in code.** No device IDs, sensor IDs, insight IDs, plant names, thresholds, bins, organisation names, or "for client X do Y" branches. The account comes from the SSO session; everything about the plant comes from that account's Settings document.

Where each kind of value lives:

| Kind of value | Where it lives | Example |
|---|---|---|
| Plant wiring (which sensor is what) | Settings document, per entity | `actual: { devID: "MODEL_PRED", sensor: "D3" }` |
| Client reference data | Settings document, **imported from the client's file** through an import card, then editable | Golden bins from `*_lsl_usl_*.json` + ranked-runs CSV |
| Insight sources | Settings document, per entity, picked from the account's insights | `{ insightID, tags: ["GA_Model_RCA"] }` |
| Method constants (filters, ranges, factors) | Settings document, with **reference defaults in code** and a "Reset to reference values" button | `runningFeedMin: 373` |
| Display defaults | Settings document, account-wide | timezone, refresh interval, data cadence, opening days |
| Human names for sensors | Settings document (`sensorLabels`), filled by imports, not typed | `MODEL_PRED/D25 → "Kiln coal (rec.)", unit t/h, plantTag` |
| One person's preference | `localStorage` / `sessionStorage`, never the shared document | Theme, extra trends added on a page, chosen RCA tab |
| View state (which entity, tab, range) | URL query string | `?kiln=kiln-5&tab=mapping&range=24h` |
| Secrets | `.env.local` (gitignored), development and tests only | `IOSENSE_PAT` |
| Domain logic that is the same for every client | Code (pure, unit-tested functions) | "inside LSL–USL is normal, outside is alarm" |

If a value would differ between two clients, it is not code.

---

## 2. Architecture at a glance

Stack used: Next.js 16 (App Router, **static export**), React 19, TypeScript strict, `@faclon-labs/app-sdk` (SSO), `@faclon-labs/fds` (design system), Highcharts through FDS ChartCore, `@dnd-kit` (reordering), Playwright (unit + e2e). Read `node_modules/next/dist/docs/` before writing Next code: this Next version differs from older training data.

Provider chain (`src/components/providers/AppProviders.tsx`):

```
ThemeProvider (FDS)
└─ IOSenseProvider            ← SSO; nothing renders without a session
   └─ IosenseClientProvider   ← API client using the signed-in token; 401 → signOut; per-sign-in cache
      └─ SettingsProvider     ← loads the account's config document + role, normalises it, exposes save()
         └─ UnsavedChangesProvider  ← leave-page guard, owned above the routes
            └─ Shell          ← top bar slot each page fills
```

Folder layout:

```
src/
├── app/                  # routes: thin <Suspense><XView/></Suspense> wrappers
├── auth/                 # IOSenseProvider
├── services/
│   ├── iosense/          # client.ts (every route), data-hooks.ts, use-async.ts
│   ├── settings/         # SettingsProvider.tsx, save-settings.ts
│   └── <entity>/         # one hook that gathers every ref an entity needs (e.g. useKilnLive)
├── lib/                  # PURE functions: normalise, resolve targets, status, bins, parsers, formatting
├── types/                # config.ts (the Settings schema), iosense.ts (API shapes)
├── components/
│   ├── shell/            # Shell, TopBar slot
│   ├── settings/         # SettingsView, shell/ (draft, save bar, validation, diff), one folder per tab
│   ├── dashboard/        # runtime views
│   └── ...
├── workers/              # heavy computation off the main thread
└── tests/{unit,e2e,fixtures}
```

Rules that kept it maintainable:

- Components render; `lib/` decides. Every interpretation of config (which target, which band, which status, is it stale) is a pure function with a unit test.
- One module (`services/iosense/client.ts`) knows the IOsense routes. Nothing else calls `fetch`.
- One provider owns the config. Pages read it through `useSettings()` only.

---

## 3. Sign-in and roles

**SSO only.** The app opens from the IOsense launchpad (`?token=`) or the IOsense Studio frame. `@faclon-labs/app-sdk` does the work:

```tsx
// src/auth/IOSenseProvider.tsx
export function IOSenseProvider({ children }: { children: ReactNode }) {
  const isBrowser = useIsBrowser();            // render nothing on the server / during hydration
  if (!isBrowser) return null;
  return (
    <IOSenseApp name="<App name>" auth="required">
      <SyncRouterUrl />                         {/* re-announce the URL after the SDK strips ?token= */}
      {children}
    </IOSenseApp>
  );
}
```

- The client takes `useIOSense().token` and calls `signOut()` on any HTTP 401, which brings the sign-in screen back.
- No sign-out button, no profile menu: the platform owns the session.
- `IOSENSE_PAT` in `.env.local` is only for exploring data and for e2e tests (see §15).
- The generic IOsense template's CLAUDE.md asks for a login page with username/password from `.env`. This app replaced that with SSO, because the app is opened from IOsense and must act as the signed-in user. Record that decision in `requirements.md` if you make the same choice.

**Who may edit.** `GET /api/account/reportLogs2/getSubUsers` returns `currentUser` and `parentUser.email` beside `data`. `isMaster = currentUser === parentUser`. Only the master saves; everyone else sees Settings read-only, with "Only <master email> can change settings".

If the role check itself fails, say that ("Could not check who may edit. Try again"), and do not tell a possible master user that they are not the master.

---

## 4. Where the settings are stored

One IOsense **userConfig** document per account, identified by a `configType` constant unique to the app (`"KILN_SHC"` here).

| Action | Route | Notes |
|---|---|---|
| Read | `GET /api/account/processFlow/byType/{configType}` | No document → HTTP 200 with `{ success: false, errors: "No config found" }`: treat as **first run**, not an error |
| Create | `POST /api/account/userConfig` | Body: `{ title, description, configType, config, autoRefresh: false, autoRefreshTimeout: 60000, reloadActive: false }` |
| Update | `PUT /api/account/userConfig/{_id}` | Body: `{ title, description, configType, config }` |

```ts
// src/types/config.ts
export const CONFIG_TYPE = "<APP_CONFIG_TYPE>";       // unique per app
export const CONFIG_TITLE = "<App name> - Settings";
export const CONFIG_VERSION = 1;
```

Consequences to design for:

- **First run.** An account without a document gets a set-up screen ("Set up <app>" → "Add first <entity>"). The document is created on the master user's first Save, never on page load.
- **Each account has its own copy.** Copying a set-up to another account means opening the app on that account and saving there (or using the app's own save code from a script). A change on one account never reaches the others.
- **Never hand-write a document into IOsense.** Go through the app's Save path so it is normalised, validated and logged.

---

## 5. Designing the config schema

Top level (`src/types/config.ts`):

```ts
export interface AppSettings {
  version: typeof CONFIG_VERSION;
  defaults: DisplayDefaults;        // account-wide
  entities: EntityConfig[];         // "kilns" in the reference app
  changeLog: ChangeLogEntry[];      // newest first, capped at 50
}

export interface DisplayDefaults {
  timezone: string;                 // IANA, e.g. "Asia/Kolkata"; plant-day boundaries use it
  trendHours: number;               // default window
  refreshSeconds: number;           // polling interval (≥ 5)
  dataIntervalMinutes: number;      // how often new readings arrive; drives "live vs stale"
  openingDays: { from: string; to: string } | null;  // open on fixed plant days (backtests); null = live
  refreshOffsetSeconds: number | null;               // poll on the clock (10:01, 10:06…) instead of from page open
}

export interface ChangeLogEntry { at: string; by: string; summary: string }
```

### 5.1 Bind readings to device + sensor

```ts
/** A device sensor in IOsense, e.g. { devID: "MODEL_PRED", sensor: "D24" }. */
export interface SensorRef {
  devID: string;
  sensor: string;
  /** Other sensors of the same device added to this one (a missing one counts as 0), e.g. ["D1"]. */
  plus?: string[];
}
```

- Every reading the app shows is a `SensorRef | null`. `null` means "not mapped yet", and the UI says so.
- `plus` was added when a second client had one quantity split over two meters. The IOsense client adds the parts for latest values and series, so every view gets the sum without knowing it was one. Plan for this kind of variation from the start.
- Display names come from `sensorLabels: Record<devID, Record<sensor, { name; unit?; plantTag?; type? }>>`, filled by imports, so a picker shows "Kiln coal · D4 · 28.2 t/h" rather than "D4".

### 5.2 Make every behaviour that varies a discriminated union

Where clients differ in *how* something is worked out, store the choice, not a flag:

```ts
export type TargetSource =
  | { kind: "bin-golden"; field: "avgSHC" | "avgTSR" }   // from the reference data's period
  | { kind: "bin-limits" }                                // from this item's limits in the current band
  | { kind: "fixed"; value: number }
  | { kind: "sensor"; sensor: SensorRef }
  | { kind: "none" };
```

The UI is a select of `kind` plus the fields that kind needs. The runtime is one `switch` in a pure function (`lib/status.ts` `resolveTarget`). Adding a new way is one union member, one case, one option.

Other per-item flags that came from a second client: `higherIsBetter`, `sensorOnly` (show the sensor, no model recommendation), `decimals`, `unit`, `insightNames` (aliases a free-text insight uses for this item).

### 5.3 Shape of an entity

```ts
export interface EntityConfig {
  id: string;                        // slug from the name, unique; used in URLs
  name: string;
  plant: string;
  kpis: KpiConfig[];                 // headline readings
  sections: { id: string; name: string }[];
  parameters: ParameterConfig[];     // grouped by sectionId, ordered by the user
  bandSource: SensorRef | null;      // reading that selects the reference band
  bands: ReferenceBand[];            // imported reference data, editable
  bottomTrends: string[];            // item ids, in order
  insight: { source: SourceConfig | null; secondSource: SourceConfig | null };
  sensorLabels: Record<string, Record<string, SensorLabel>>;
  analysis: AnalysisConfig;          // a whole feature's wiring + constants
}

export interface SourceConfig { insightID: string; tags: string[] }
```

Schema rules:

- **Ids are slugs** made from names and made unique (`makeId(name, taken)`), so URLs read well and survive renames.
- **Lists the user orders are arrays**, in display order.
- **Feature constants get reference defaults in code** (`defaultAnalysisConstants()`), every one editable, plus a "Reset to reference values" button. The defaults are the first client's values, labelled as such.
- **Factories for new things** (`newKiln`, `newParameter`) give a valid, empty-but-usable shape: the headline KPIs with no sensors, one default section.
- **Nothing optional that the runtime has to guess.** The normaliser fills every field; the runtime never checks `?.` on config shape.

---

## 6. The normaliser: read any stored document safely

`lib/settings-defaults.ts` `normalizeSettings(raw: unknown): AppSettings` is the single entry point for stored config. It is called once in `SettingsProvider`, and again in the save read-back comparison.

Contract:

1. **Never throws.** Stored documents can be older, hand-edited or broken, and every page reads them.
2. **Every field comes out with the right type.** Wrong-typed lists become `[]`; non-object entries are dropped; a bad number becomes `NaN` (shown as "—" and flagged by validation, so the user fixes it before the next save).
3. **Unsafe values fall back.** A timezone `Intl` rejects becomes the default (an unknown zone makes every time label throw); a refresh below 5 s becomes the default (0 would poll IOsense in a tight loop).
4. **Ids are made unique** (two entities without ids must not collide in links).
5. **Unknown fields are kept** (`{ ...raw, id, name, ... }`), so a newer app version's fields survive an older one's save.
6. **Old shapes read as the new shape.** When the schema changes, read the old field into the new one here. Do not migrate stored documents in place:

```ts
// Before 2026-10-23 an entity held lists of sources; read the first matching one as the new single source.
const source =
  normalizeSource(insight.source) ??
  legacy.find((s) => s.tags.includes(STATEMENT_RESULT_TYPE)) ??
  legacy[0] ??
  null;

// A document saved before "openingDays" existed keeps opening where the code used to open it.
openingDays: isRecord(raw) && !("openingDays" in raw) ? LEGACY_OPENING_DAYS : normalizeOpeningDays(value.openingDays),
```

Every client's document keeps working after a schema change, and nobody has to rewrite three accounts by hand. Fields that were removed are ignored and drop out on that account's next save.

---

## 7. The save pipeline

`services/settings/save-settings.ts` `writeSettings(store, base, config)`:

1. **Conflict check.** Read the stored document again. It must still be the one this page loaded: same `_id`, same `updatedAt`, same newest change-log entry. Otherwise throw `SettingsConflictError` ("changed elsewhere since you opened them; reload…"). With no base, a document that now exists is also a conflict.
2. **Write** (create or update).
3. **Read back and compare.** Do not trust the write's own response (an update route may return the old document). Compare `canonical(normalize(stored))` with `canonical(normalize(sent))`, using JSON with sorted keys. If they differ, throw `SettingsNotStoredError`.
4. Return the stored document. The provider replaces its state with it.

`SettingsProvider.save(next, summary)` refuses unless `role.isMaster`, then adds a change-log entry `{ at, by: currentUser, summary }` (`withChange`, capped at 50).

The summary is written by the app, not the user: `draft-diff.ts` `changeSummary(saved, next)` compares per area ("Kiln 5: data mapping, golden bins; Added Kiln 6; Display defaults: timezone"), cut at 240 characters. An `AREA_FIELDS` map from each Settings tab to the config keys it owns drives it.

Unit-test `writeSettings` against a fake store: conflict, not stored, create, update.

---

## 8. The Settings page UX

### 8.1 One draft of the whole document

`useSettingsDraft(saved, editable)` keeps `{ base, value }`. The draft is valid only while `base === saved` (same object from the provider):

- Saving or reloading gives the provider a new object, so an old draft never stays on screen by accident.
- Edits made against settings that have since been replaced become an **orphan**: "Your unsaved changes were set aside" with Restore / Discard.
- `epoch` increments whenever the draft is replaced wholesale. Tab editors are keyed `${entity.id}:${epoch}` so their local form state resets.
- Restore always takes the change log from storage, never from the old draft.

Tabs never save. Each tab gets `{ entity, onChange(nextEntity), readOnly, isActive }` and calls `onChange` with a new object built by a pure function from a `*-model.ts` module (`addParameter`, `removeKpi`, `applyTagMapImport`…).

### 8.2 Layout and navigation

- Entity toolbar: switch entity, "Add <entity>", New/Edited badges per entity (`kilnDraftState`), "Open dashboard" for stored entities.
- Tabs per entity, in the URL as `?kiln=<id>&tab=<slug>`, changed with `history.replaceState`, so switching is instant and adds no history entries. Aliases are accepted (`bins` → `golden-bins`); an unknown tab opens General.
- Reference app tabs: **General** (name, plant, display defaults, bottom trends, delete) · **Data mapping** (KPIs, sections, parameters, band source, tag-map import) · **Golden bins** (import + edit reference data) · **Insight** (sources) · **Analysis** (devices, sensors, fans, constants, import) · **Change log**.
- Every tab panel stays mounted so typed text survives a tab switch. Tabs that poll IOsense take `isActive` and pass refresh `0` while hidden.
- Deleting an entity removes it from the draft only ("…will be deleted when you save").

### 8.3 Save bar, validation, feedback

- A sticky **Save bar** appears when `canEdit && dirty`: "Unsaved changes" + the automatic summary + Discard + Save.
- **Validation runs on Save** (`draft-validation.ts`): `findDraftProblems(draft) → DraftProblem[]` with `{ kilnId | null, tab, message }`. The bar lists the problems and the page **jumps to the entity and tab of the first one**. Each tab also has its own `validateX(entity) → Issue[]` with `{ id, field, message, summary }`, so fields show inline errors and the tab top shows a list.
- Rules from the reference app: ids unique across KPIs and parameters, names unique ignoring case, decimals 0–6, fixed targets finite, sensor targets complete, every parameter in an existing section, at least one section, band ranges valid and active bands not overlapping, LSL ≤ USL, LCL ≤ UCL.
- Feedback states: conflict (Reload), not stored (Reload), error, invalid (list).
- **Discard** shows an "Undo" toast that restores the draft only if the stored settings have not changed since.
- `inert` on the workspace while saving or reloading, so edits cannot land on a draft that is about to be replaced.
- **Leave guard** in `UnsavedChangesProvider` above the routes: `beforeunload` + a "Leave without saving?" modal for in-app links. Settings reports `{ summary, discard }` to it.

### 8.4 States

Loading (spinner) · failed to load (alert + Try again; the Appearance setting stays usable) · first run (no document) · no entities · read-only (sub-user) · role unknown · reload failed while showing previous · set-aside changes.

**Appearance** (System / Light / Dark) sits on the Settings page but is stored per browser (FDS `useTheme`, localStorage `ds-theme`), outside the saved settings, with no Save needed.

---

## 9. Settings building blocks

Build these once; every configurable field is made of them.

### 9.1 Sensor picker (device search → sensor list → "Use sensor")

- Field shows `DEV · D25 · Name — 28.2 t/h (10:05)` with Choose / Change / Clear.
- Choose opens a **Drawer** in two steps:
  1. `DeviceSearchField`: FDS AutoComplete, server search via `PUT /api/account/devices/{page}/{limit}` with `search: { all: [query] }`, debounced 300 ms.
  2. `SensorList`: filter where every typed word must match id, name, unit or plant tag; **live value on each row**; capped at 100 rows.
- Nothing changes until "Use sensor".
- All pickers on a tab share **one batched live-values request** through a `SensorDataProvider` that collects every ref in the entity. A picker falls back to its own request when there is no provider.
- Title precedence: `sensorLabels` name → IOsense sensor name → bare id. Unit precedence: label unit → `device.unitSelected[sensor]` → reading's unit. Drop junk units (".", "-", "NA").

### 9.2 Field types

| Field | Behaviour |
|---|---|
| `NumericField` | Keeps the text while typing ("12.", "-"); passes on only valid numbers; shows its own error |
| `NameListField` | Comma-separated aliases; trimmed, de-duplicated ignoring case; keeps raw text while typing |
| `TargetSourceField` | Select of `kind` + the fields that kind needs; `fixed` starts as `NaN` so validation asks for a number |
| Reference-key picker | Searchable list of keys present in the imported reference data, with a status badge (USABLE / FLAG / UNRELIABLE / DROP) and "Not linked" |
| `SearchSelect` | Generic searchable single-select; can accept a typed custom value when it looks valid (e.g. an insight ID shared from another account) |
| Ordering | `@dnd-kit` sortable list with keyboard sensors and screen-reader announcements for sections + parameters; up/down buttons for short lists (bottom trends, max 6) |
| Form in a drawer | Holds every number as text, validates the whole form (`validateBinForm`), "Apply" disabled until valid |

### 9.3 Insight source picker

1. List the account's insights: `PUT /api/account/bruce/userInsight/fetch/paginated` (`projection: { insightID: 1, insightName: 1 }`, page through). Load once per visit in a provider above the remounting editor.
2. Find its result types from a sample: read the latest 50 results and list each tag with "In N of the latest 50 results".
3. **Preview the real latest result through the dashboard's own parser**, polling only while the tab is active, with its published time and age. What the master user sees in Settings is exactly what the dashboard will show.
4. Store `{ insightID, tags: [resultType] }`, or `null` with "Clear source".

### 9.4 Import cards: client files in through the UI

Every client file becomes an import card. This is how a client's data gets into a general app with no code change.

```
paste or upload (.json/.csv, size cap)
  → read(file) → { kind: "empty" } | { kind: "invalid", message } | { kind: "ok", value }
  → summarize(entity, value)   pure: what will change, what is missing, what it replaces
  → Preview (counts, warnings, selectable candidates)
  → "Apply" → onChange(apply(entity, value))   into the DRAFT only
  → toast: "… Save the settings to keep them"
```

Imports in the reference app:

| Card | File | Writes |
|---|---|---|
| Tag map (Data mapping) | `{ device, tags: { D25: { name, unit, plant_tag, type } } }` | `sensorLabels`; links KPIs/parameters it can match; offers new parameters in a selectable table (DROP/UNRELIABLE start unticked); **never overwrites anything already set** |
| Golden bins | JSON `bins[]` with ranges, golden period and per-parameter limits + optional ranked-runs CSV (quote-aware parser) attached by band key | `bands` (replaces; preview warns what is lost), offers the band source when a sensor's plant tag equals the binning tag |
| Analysis mapping | `{ format: "kiln-analysis", version: 1, processDevice, labDevice, sensors, fans, constants, labels }` | `analysis` + merged labels; preview shows constant diffs from → to |

Rules:
- Require a `format` / `version` marker on files you define, and reject others with a clear message.
- Only the latest pick can land (a request counter), so a slow parse of an old file never overwrites a new one.
- Preview what is lost on replace, e.g. "a hand-added C3S band will be dropped".
- Keep the client's files out of `src/`. They belong to the client: keep them at the repo root or in `fixtures/` for tests, and import them through the UI.

---

## 10. The runtime side: pages that read the config

### 10.1 Page gate, then a keyed entity view

```
no document + loading → spinner
no document + error   → alert + Try again
no document           → "Not set up" (master: "Open Settings"; others: "Ask <master email>")
no entities           → same, reason "no-entities"
otherwise             → <EntityView key={entity.id} entity={entity} />   (key: switching resets all state)
reload failed         → "Showing previous settings" alert above the still-working page
```

- Selected entity: `?kiln=<id>`, else the first. The selector shows only when there is more than one.
- Links between pages keep `?kiln=` (`withCurrentKiln(path)` reads `location.search` at click time).
- Nav items are gated on config: the Analysis link appears only when some entity has Analysis set up, and with fewer than two pages the links are hidden.

### 10.2 Every block derives from config and owns its states

- Each block (KPI strip, parameter panel, RCA panel, trends) gets its slice of the entity config and renders: loading · error (own `BlockBoundary` error boundary with "Try again") · **not configured, with a button straight to the Settings tab that fixes it** (`/settings?kiln=…&tab=mapping`) · no data · data.
- If nothing in the entity is mapped, show one page-level alert instead of an empty state in every block.
- State is said plainly: live / stale / no data / unmapped / no reference limits. Never show a number without its state.

### 10.3 URL as state; time range as a union

```ts
type Range =
  | { kind: "rolling"; hours: number }
  | { kind: "today" }
  | { kind: "since"; start: number }
  | { kind: "fixed"; start: number; end: number };

resolveRange(range, now, timeZone) → { start, end, live }   // pure; plant-day boundaries in the configured zone
rangeKey(range)                                              // stable cache key
rangeFromQuery(params, fallback) / rangeToQuery(range, params) // ?range=24h | ?from=… | ?from=…&to=…
```

- The opening range comes from Settings: fixed `openingDays` (useful while a client's model output is a backtest), else rolling `trendHours`.
- One date picker in the top bar drives the whole page. Max span 31 days.
- Live ranges poll; fixed ranges do not.

### 10.4 One polling primitive

`services/iosense/use-async.ts` `useAsync(key, load, { refreshMs, refreshOffsetMs, enabled })`:

- Results are stamped with their key, so a key change shows loading at once and late answers for old keys are dropped.
- A sequence number stops an older answer from overwriting a newer one.
- A tick is skipped while a request is still in flight.
- The previous data stays on screen during refresh, and a per-sign-in LRU cache (100 entries) shows a page's last answer immediately when you come back.
- `RefreshClock` context: polls land on clock marks (`refreshOffsetSeconds` after each interval) so every block refreshes together.
- `refreshMs: 0` pauses polling (hidden tab) and resumes with an immediate refresh if the data is older than one interval.

### 10.5 One batched live hook per entity, pure resolvers after it

```ts
// services/kiln/useKilnLive.ts (shape)
const refs = entityRefs(entity);                         // every SensorRef the entity names
const values = live ? useLastValues(refs, refreshSeconds) // one batched PUT (100 per request)
                    : useLastValuesIn(refs, start, end);  // past range: series looked back 1h, 1d, 7d, rest
useMemo(() => {
  const bandValue = read(entity.bandSource);
  const band = findBand(entity.bands, bandValue);                   // active bands, [min, max), top includes max
  for each item:
    limits = band?.limits[item.limitsKey]
    target = resolveTarget(item.target, band, limits, sensorValue)  // switch on TargetSource.kind
    status = bandStatus(actual, limits)                              // no-data | no-limits | normal | alarm
});
```

**Staleness** comes from the configured cadence, not a constant: `liveWindowMs = max(3 × refresh, 2 × dataInterval + refresh)` (11 min for 60 s refresh and a 5-min feed). When the whole feed has stopped, say it once at page level and flag only individual readings that stopped while others continue.

View models (`kpi-reading.ts`, `parameter-rows.ts`, `model-move.ts`) turn config + values into display text and tone. All pure, all unit-tested.

### 10.6 Free-text insight results

- Fetch the newest result inside the range: `PUT /api/account/bruce/insightResult/fetch/paginated/{insightID}` with `filter: { tags, startDate, endDate }`, `pagination: { page: 1, count: 1 }`.
- Parse defensively into a typed report (`readReport(result)`: lines by prefix such as `Problem:` / `Cause:` / `Recommendation:` / `Result:`; continuation lines join the previous one). Fall back to structured fields when a client's insight has no raw text.
- Show it as written. Do not rewrite numbers.
- Link text to entities through config: `buildLinkIndex(entity)` over `insightNames` → `label` → `limitsKey`; earliest whole-word match wins. A recommendation that names a parameter gets a trend button.
- History drawer: results in the range, newest first, "Back to latest".

### 10.7 Charts behind one component

- `trend-chart-options.ts` builds chart options from library-free data types (`Sample`, `GoldenStep`, `TrendWindow`).
- `TrendCanvas.tsx` is the only file that imports the chart library. Swapping libraries means replacing the canvas and the options builder.
- Trend items are resolved from config into one shape (`resolveTrendItem(entity, id)`); KPIs, parameters and drill-down charts all reuse it. The bottom trend list says when ids in Settings no longer exist.

### 10.8 Heavy computation

For long ranges of 1-minute data (the Analysis page):

- `planChart(chart, scope)` turns config into `{ job | null, missing[], badConstants[] }`, so each chart says exactly what is not set up.
- A **Web Worker** loads data in UTC-month chunks (6 at a time), caches them in **IndexedDB keyed by account** (`chunkKey(account, kind, ref, span)`, versioned), and posts back only what is drawn (transferable buffers).
- A month is complete 2 days after it ends. The current month is re-read after 10 minutes. An empty answer is retried and never cached. "Reload data" refreshes everything.

---

## 11. The IOsense client

`services/iosense/client.ts` `createIosenseClient({ baseUrl, getToken, organisation, onUnauthorized })`. Headers on every call: `Authorization: Bearer <token>` (strip quotes and a "Bearer " prefix first), `Content-Type: application/json`, `organisation`, `ngsw-bypass: true`, `cache: "no-store"`.

| Method | Route | Use |
|---|---|---|
| `listDevices(page, limit, search)` | `PUT /api/account/devices/{page}/{limit}` | Device search in pickers |
| `getLastDataPoints(refs)` | `PUT /api/account/deviceData/getLastDPsofDevicesAndSensorProcessed` `{ devices: [{ devID, sensor }] }`, batches of 100 | Live values |
| `getSeries(ref, start, end)` | `GET /api/account/deviceData/getDataCalibration/{dev}/{sensor}/{startMs}/{endMs}/true` | Trends, past-range values |
| `getSeriesSampled(ref, start, end, every)` | `GET /api/account/deviceData/getData/{dev}/{sensor}/{startMs}/{endMs}/{everySeconds}` | Where data exists (cheap) |
| `listInsights()` | `PUT /api/account/bruce/userInsight/fetch/paginated` | Insight picker |
| `getInsightResults(id, q)` | `PUT /api/account/bruce/insightResult/fetch/paginated/{id}` | Latest result, history, previews |
| `getSettings(type)` / `createSettings` / `updateSettings` | see §4 | Settings |
| `getAccountRole()` | `GET /api/account/reportLogs2/getSubUsers` | Master vs sub-user |
| `getUserMeta()` | `GET /api/account/ai-sdk/metaData/user` | User id, organisation |

Error handling:
- One `IosenseError(status, message, path)` for network failures, non-2xx, and `success: false`. `errors` is a list on most routes and a string on some.
- 401 → `onUnauthorized()` → sign out.
- Values: IOsense "no data" sentinels → `null`; times of `"N/A"` → `null`; series sorted oldest first.
- Summed refs (`plus`) are expanded to parts, fetched, and added inside the client.
- Base URL comes from `NEXT_PUBLIC_IOSENSE_CONNECTOR_URL`, default `https://connector.iosense.io` (for on-prem deployments).

When the IOsense MCP tools are available, use them to explore an account's devices, sensors and insights during development. Every route the app calls goes in `iosense.md` (§16).

---

## 12. Shared vs. per-person state

| Shared (Settings document) | Per browser (localStorage) | Per session (sessionStorage) | URL |
|---|---|---|---|
| Wiring, reference data, sources, constants, display defaults | Theme, extra trends someone added on a page, a temporary reference-period pick (with a visible "Back to default" notice) | Chosen RCA tab and result per entity + range | Entity, tab, range, drill-down ids |

Wrap every storage read and write in try/catch: it may be unavailable.

---

## 13. Look and feel

- `@faclon-labs/fds` tokens and components only. App-level names go in `src/app/theme.css` as aliases of FDS tokens (`--app-canvas`, `--app-panel`, `--app-hairline`, `--app-alarm-tint`…), not new colours.
- CSS modules for components; Tailwind only on `globals.css` (a Turbopack rule that matched every `*.css` broke CSS-module scoping).
- Light and dark from the device, with the manual override. An inline script in `layout.tsx` sets `data-theme` before first paint so dark users get no flash.
- Frame: a top bar only, and **each page fills it through a portal slot** (`TopBarPortal`), so the bar can use page state (range, entity status). No side nav.
- Colour means status, and status is always repeated in words.
- Write `PRODUCT.md` (users, purpose, principles) and `DESIGN.md` (tokens, components, do's and don'ts) early. Both are generic about clients.

---

## 14. Deploying as static files

The deployer runs `npm install` and `npm run build` at the repo root and serves `./out` with nginx.

- `frontend/next.config.ts`: `output: "export"`, `trailingSlash: true` (so `/settings/` reloads as `settings/index.html` under `try_files $uri $uri/ /index.html`), `distDir: process.env.NEXT_DIST_DIR || ".next"`, `allowedDevOrigins: ["*.iocompute.ai"]` for preview links, `turbopack.root: __dirname`.
- Root `package.json` wraps `frontend/`: `postinstall` installs it; `build` builds it and copies `frontend/out` to `./out` and `./dist`.
- `scripts/with-node20.sh` finds Node ≥ 20.9 (fnm, nvm, `/usr/local/node-*`), because the deploy servers default to Node 18.
- No server: everything runs in the browser behind the IOsense session, so there are no API routes and no server secrets in production.
- `.gitignore`: `.env*` except `.env.example`, `out/`, `dist/`, `.next*/`, `test-results/`.

---

## 15. Testing

Playwright runs both kinds (`playwright.config.ts`):

- **`unit` project** (`src/tests/unit`, no browser): every pure function in `lib/`, the normaliser on old and broken documents, every importer on the client's real files (`readFileSync` from the repo root), the draft diff, validation, `writeSettings` against a fake store.
- **`e2e` project** (`src/tests/e2e`, Chrome, `screenshot: "on"`, trace on failure), started with `E2E=1`. The web server runs `next dev` with `NEXT_DIST_DIR=.next-e2e` on port 3456, so it can run beside `npm run dev`.

Signing in for e2e: the config reads `IOSENSE_PAT` from `.env.local`, cleans it, and puts it in `storageState` as localStorage `bearer_token` for the app's origin. `<IOSenseApp>` reads that key, so tests start signed in against **real IOsense data**.

`guardPage(page)` runs before the first navigation in every e2e test:
- **Aborts every POST/PUT to `/api/account/userConfig`** and records it, so tests can never write a client's settings.
- Records console errors, page errors, failed IOsense requests, HTTP ≥ 400 and `success: false` bodies.
- `guard.verify()` asserts all of them are empty at the end.

Fixture injection without mocks: `serveSettings(page, doc)` answers only `GET …/processFlow/byType/<CONFIG_TYPE>` with a document; everything else goes to real IOsense. `serveNoSettings` answers "No config found" for the first-run flow. Fixture documents are **built from the client's real files through the app's real parsers** (`buildFixtureDocument()` uses `parseGoldenLimits`, `parseTagMap`, `applyTagMap`), so the fixture is always what the import cards would produce.

E2E coverage in the reference app: smoke (frame, tab order, theme), sign-in, first-run Settings (map a sensor, import reference data, choose an insight; Save is never clicked), the account's stored settings in light and dark, dashboard (KPIs, parameters, RCA tabs, trend popup, live and past ranges, 31-day limit, phone and 1280 px layouts, unsaved-changes guard), Analysis, drill-down pages. Values on screen are checked against what IOsense returned during the run. Full-page screenshots go to a folder outside the repo.

Before calling anything done: `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run test:e2e` pass; screenshots looked at; no console errors; real data confirmed.

---

## 16. Documents to keep in the repo

| File | Purpose |
|---|---|
| `requirements.md` | Every decision, **dated**, with who decided ("asked by the user, 2026-10-26"). Sections per feature, a "Waiting on" list. Per-client facts go in their own dated section, never into code. |
| `iosense.md` | Every IOsense route the app calls, as a table: `functionID \| Method + path \| Body / params \| Returns \| Used for \| Source/verified ("Called 2026-10-20 → HTTP 200; e2e")`. Then resource IDs (insights, config `_id` per account), one section per client account (user, organisation, token variable name in `.env.local`, dated write log), and sensor evidence tables (`Sensor \| Quantity \| Confidence \| Evidence`) when a mapping was worked out from data. |
| `PRODUCT.md` | Users, purpose, operating context, principles ("Nothing plant-specific in the product; every plant is set up through Settings"). |
| `DESIGN.md` | Tokens, components, rules. |
| `.env.example` | Variable names only: `IOSENSE_PAT`, `IOSENSE_BASE_URL`, `IOSENSE_ORGANISATION`, `IOSENSE_ORIGIN`; one `IOSENSE_PAT_<ACCOUNT>` per extra account in `.env.local`. |

---

## 17. Turning a single-client app into a general one

1. **Inventory every client-specific value.** Grep for device IDs, sensor ids (`D\d+`), insight IDs (`INS_`), plant/client names, organisation URLs, numeric thresholds, band edges, hard-coded lists of parameters, and `if (client === …)` branches. Make a table: value · where used · which bucket from §1 it belongs to.
2. **Write the schema** (`types/config.ts`): top level, entity, `SensorRef` for every reading, a discriminated union wherever clients differ in *method*, `sensorLabels`, reference data, constants with defaults. Choose a new `CONFIG_TYPE`.
3. **Write the normaliser and its unit tests first**, including an empty document, a broken one, and the first client's real values.
4. **Move the first client's values into files**, not code: a tag map, the reference-data JSON/CSV, a constants/mapping JSON with a `format` marker. These become the import-card inputs and the test fixtures.
5. **Build the plumbing in this order:** SSO provider → IOsense client → SettingsProvider (load, role, first-run) → `writeSettings` with conflict check + read-back → draft + Save bar + validation + change log → leave guard.
6. **Build Settings tabs** from the building blocks in §9: General (entity, defaults) → Data mapping (sensor pickers, sections, ordering) → reference data import + editor → sources (insight picker with preview) → feature-specific tabs → change log.
7. **Switch the runtime to read config**: page gate, keyed entity view, one batched live hook, pure resolvers, empty states that link to the right tab, per-block error boundaries.
8. **Delete the hard-coded values.** Grep again; the only client data left in the repo should be the import files and test fixtures.
9. **Set up the first client through the app**: open it on their account as the master user, import their files, map sensors, choose sources, Save. Record the result (document `_id`, date) in `iosense.md`.
10. **Prove it is general**: open the app on a second account with no document and see the first-run flow; set it up there without touching code. In the reference app, the second client (JSW) was handled with schema additions set per account in Settings: summed sensors (`SensorRef.plus`), sensor-only parameters (`sensorOnly`), opening days, and direct golden-period sensors (`goldenSensors`).

---

## 18. Done checklist

- [ ] Grep finds no device IDs, sensor IDs, insight IDs, client names or client thresholds in `src/` outside reference defaults and tests.
- [ ] An account with no document shows the first-run flow; the master user can set up an entity end to end in the UI.
- [ ] A sub-user sees everything read-only, with the master's email.
- [ ] Every client file has an import card with preview; imports never overwrite set values unless the user chose "Replace".
- [ ] Save checks for conflicts, reads back, writes a change-log line; validation jumps to the right entity and tab.
- [ ] Old documents load (normaliser tests cover them).
- [ ] Every block has loading, error, not-configured (with a link to its Settings tab) and no-data states.
- [ ] Unit tests for every pure function; e2e passes against real IOsense with writes blocked; screenshots taken; zero console errors.
- [ ] `iosense.md` lists every route used and each account's set-up; `requirements.md` has dated decisions.
- [ ] Static build deploys from the repo root.

---

## 19. Lessons from the reference app

- **A second client always arrives with a variation.** JSW needed a summed reading, parameters with no model recommendation, and SHC/TSR read from sensors instead of calculated. Each became a schema option every account can use, not an `if (client === …)` branch.
- **Every client file needs an import card.** One JSW mapping file (`GA_Control_params.json`) was written once through the save code from a script, with no parser in the app. The next change to that client's mapping now needs another script. Build the card.
- **Do not leave dead settings.** `insight.staleMinutes` is still stored and normalised, but nothing in the UI edits or uses it any more. When a feature is dropped, drop its setting through the normaliser.
- **Keep removed fields harmless.** Removed constants and keys stay in old documents and drop out on the next save. Never fail on unknown fields.
- **Say the state, never guess a value.** "No live data", "No golden limits for this band", "Not mapped" are first-class UI, not errors.
- **Backtests need opening days.** A client whose model output is historical needs the dashboard to open on days that have data. Make that a setting from day one.

---

## Appendix A — kickoff prompt

Fill in the angle brackets and paste this as the first message in the new project:

```
We are building <APP NAME>, an IOsense app on Next.js (static export) with @faclon-labs/app-sdk SSO and
@faclon-labs/fds. Follow docs/CONFIGURABLE_APP_PLAYBOOK.md for architecture, settings storage, the Settings
page, the runtime, testing and deploy.

The app must be general: nothing client-specific in code. Every client sets it up in the app's Settings page,
stored as one IOsense userConfig document per account with configType "<APP_CONFIG_TYPE>". Only the account's
master user edits; sub-users see Settings read-only. An account with no document gets a first-run setup.

Domain:
- Entity (what an account has one or more of): <e.g. mill / boiler / line>
- Headline KPIs per entity: <list, with unit, higher-is-better>
- Parameters per entity: <list or "user-defined, grouped into sections">
- Reference data the client supplies: <describe files: format, keys, what they mean>
- How a target / band is chosen: <e.g. by the band a reading falls in; fixed; from a sensor>
- Insight (Bruce) sources: <insight purpose, result types, result payload shape>
- Pages: <dashboard, analysis, ...>

First client: <client>, account <email>. Their files are at <paths>; import them through import cards, never into
code. Existing client-specific code to generalise: <path or "none">.

Start by: (1) writing types/config.ts and lib/settings-defaults.ts (normaliser) with unit tests, (2) the SSO
provider, IOsense client and SettingsProvider with first-run and role handling, (3) the save pipeline with
conflict check and read-back. Show me the schema before building Settings tabs. Record every decision in
requirements.md (dated) and every IOsense route in iosense.md. Use real IOsense data only; run Playwright
(unit + e2e with writes to userConfig blocked) before saying anything is done.
```
