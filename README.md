# C3S RCA and Recommendation

C3S Quality Intelligence for cement kiln lines on IOsense: predicted vs laboratory C3S, the RCA insight's causes and
recommendations, and the process and laboratory trends around each event. One codebase serves every client; each IOsense
account sets up its own kiln lines in the app's Settings page.

| Read | For |
|---|---|
| [requirements.md](requirements.md) | Every decision, dated; the clients' facts and open points |
| [iosense.md](iosense.md) | Every IOsense route the app calls, the accounts, and what the platform answered |
| [docs/CONFIGURABLE_APP_PLAYBOOK.md](docs/CONFIGURABLE_APP_PLAYBOOK.md) | The architecture this app follows |
| [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md) | Users and principles; the design language (App.css) |
| [clients/](clients/README.md) | Each client's set-up as import files |

## Run

```sh
cd frontend
npm install
npm run dev            # http://localhost:5173 — open with ?token=<sso-token>, or paste a session token
```

## Check

```sh
cd frontend
npm run typecheck
npm run lint
npm run test:unit      # Vitest, in Asia/Kolkata
npm run test:e2e       # Playwright against live IOsense; needs the tokens in the repo-root .env.local (see .env.example)
```

The end-to-end tests abort every write to the Settings document and fail on any console error or refused request.

## Set up a client

Open the app as the account's master user → Settings → add a line → import its files (or map devices and sensors by
hand) → Save. To write a client's line file from `clients/` into its account once, from a script that uses the same save
code: `cd frontend && npm run migrate -- --client jsw-nandyal` (a dry run; add `--write` to write).

## Deploy

The IOsense deployer runs `npm install` and `npm run build` at the repo root and serves `./out` as static files. The root
`package.json` builds `frontend/` with a Node ≥ 20.19 (`scripts/with-node20.sh`) and copies `frontend/dist` to `./out`
and `./dist`. The build calls `https://connector.iosense.io` directly; there is no server.
