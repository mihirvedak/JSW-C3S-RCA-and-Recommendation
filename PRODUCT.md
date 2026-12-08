# C3S Quality Intelligence

## Who uses it

- **Process and quality engineers** at a cement plant, watching clinker quality (C3S) on a kiln line: the model's
  predicted C3S beside the laboratory result, the RCA insight's root causes and recommendations, and the process and
  laboratory trends around each event.
- **Plant managers**, on the Executive View: how C3S was distributed, how much of the time each parameter sat inside its
  limits, and what the last shifts were told to do.
- **The account's master user**, who sets the plant up in Settings: devices, which sensor is which quantity, the RCA
  insight, limits, and the data cut-off.

## What it is for

To say, for one kiln line and a chosen period, whether clinker C3S is on target, why it moved when it did, and what to
change — using only the plant's own data on IOsense and its own RCA insight.

## Operating context

- Opened from the IOsense launchpad (an SSO link) or with a session token; it acts as the signed-in IOsense user.
- Laboratory samples arrive every few hours, predictions every 15 minutes, process data every minute. Feeds stop and
  restart; the app says when the newest data is behind and what each device holds.
- One account may have several kiln lines; each account sees only its own.

## Principles

- **Nothing plant-specific in the product.** Every plant is set up through Settings; a new plant needs no code change.
- **Real data only.** Every value is read live from IOsense; nothing is sample or demonstration data.
- **Say the state, never guess a value.** "No data", "Not mapped", "No limits for this bin" are first-class states.
- **Show the insight as written.** The RCA insight's findings are shown, not recomputed or reworded.
- **A number never appears without its state** (live, behind, no data) and its unit.
