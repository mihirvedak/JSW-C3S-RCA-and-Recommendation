# Client files

Each client's set-up as files, imported through the app's Settings page (or written once by
`frontend/scripts/migrate-settings.ts`). Nothing here is read by the app at run time, and nothing client-specific lives
in `frontend/src`.

| Client | Account | File | Format |
|---|---|---|---|
| JSW Cement, Nandyal — Kiln line | nandyal@jsw.com | `jsw-nandyal/line.json` | `c3s-line` v1 |
| Adani Cement — Line 1 | datascience@faclon.com | `adani/line.json` | `c3s-line` v1 |

Both line files were exported on 2026-11-20 from the code specs they replace (see `requirements.md`). The unit tests
build their two test lines from these files through the app's own import reader.

Formats (all JSON, all with `"format"` and `"version": 1`):

- `c3s-line` — `{ format, version, line: LineConfig }`: a whole line. Settings → General → Import line set-up.
- `c3s-tag-map` — `{ format, version, device: { devID, kind, label }, groups, sensors, unnamed }`: one device's sensor
  names, units, groups and grading. Settings → Devices.
- `c3s-bin-limits` — `{ format, version, binRole, bins, source, thresholds, parameters, table }`: the kiln-feed bin limit
  table. Settings → Limits.

`LineConfig` and the other shapes are in `frontend/src/types/config.ts`. A `c3s-line` file may also carry the fields added
on 2026-12-08 (`recommendationKey`, `rcaSections`, `parameterGroups`, the `predictedFreeLime` role); a file without them
reads with their defaults, so the two files here are unchanged.
