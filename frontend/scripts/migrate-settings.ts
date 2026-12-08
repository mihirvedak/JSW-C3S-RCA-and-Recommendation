/**
 * One-off: write a client's line file into its account's Settings document, through the app's own
 * save code (normaliser, master-user check, conflict check, write, read-back).
 *
 *   cd frontend
 *   VITE_IOSENSE_API_BASE=https://connector.iosense.io npx vite-node scripts/migrate-settings.ts -- --client jsw-nandyal
 *   … add --write to write; without it nothing is sent but reads.
 *
 * The token comes from the repo-root `.env.local` (JSW_Nandyal_PAT, Data_Science_PAT). The script refuses when the token
 * is not the expected account's master user, and when the account already has a line with the same id (pass --replace to
 * replace that line). Any other lines and the change log are kept. Record the result in iosense.md.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CLIENTS = {
  'jsw-nandyal': { tokenVar: 'JSW_Nandyal_PAT', account: 'nandyal@jsw.com' },
  adani: { tokenVar: 'Data_Science_PAT', account: 'datascience@faclon.com' },
} as const
type Client = keyof typeof CLIENTS

const args = process.argv.slice(2).filter((a) => a !== '--')
const flag = (name: string) => args.includes(`--${name}`)
const client = args[args.indexOf('--client') + 1] as Client
if (!(client in CLIENTS)) {
  console.error(`--client must be one of: ${Object.keys(CLIENTS).join(', ')}`)
  process.exit(2)
}

const root = fileURLToPath(new URL('../../', import.meta.url))
const env = Object.fromEntries(
  readFileSync(`${root}.env.local`, 'utf8')
    .split('\n')
    .map((l) => /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(l))
    .filter((m): m is RegExpExecArray => m != null)
    .map(([, k, v]) => [k, v.trim().replace(/^["']|["']$/g, '')]),
)
const raw = env[CLIENTS[client].tokenVar]
if (!raw) {
  console.error(`${CLIENTS[client].tokenVar} is not set in .env.local`)
  process.exit(2)
}

// The app's API client reads the session from localStorage, as in the browser.
const store = new Map<string, string>([['bearer_token', /^bearer\s/i.test(raw) ? raw : `Bearer ${raw}`]])
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}

const { readLineFile } = await import('../src/lib/imports')
const { emptySettings, normalizeSettings } = await import('../src/lib/settings-defaults')
const { lineProblems } = await import('../src/lib/line-readiness')
const { createSettings, readAccountRole, readSettings, updateSettings } = await import('../src/services/settings/settingsApi')
const { withChange, writeSettings } = await import('../src/services/settings/save-settings')

const file = `clients/${client}/line.json`
const read = readLineFile(readFileSync(`${root}${file}`, 'utf8'))
if (read.kind !== 'ok') {
  console.error(`${file}: ${read.kind === 'invalid' ? read.message : 'empty'}`)
  process.exit(1)
}
const line = read.value

const role = await readAccountRole()
console.log(`Signed in as ${role.user}; master user ${role.master}.`)
if (role.user.toLowerCase() !== CLIENTS[client].account) {
  console.error(`Refusing: ${CLIENTS[client].tokenVar} is ${role.user}, expected ${CLIENTS[client].account}.`)
  process.exit(1)
}
if (!role.isMaster) {
  console.error('Refusing: only the master user may change Settings.')
  process.exit(1)
}

const base = await readSettings()
const current = base ? normalizeSettings(base.config) : emptySettings()
const existing = current.lines.findIndex((l) => l.id === line.id)
if (existing >= 0 && !flag('replace')) {
  console.error(`Refusing: the account already has a line "${line.id}". Pass --replace to replace it.`)
  process.exit(1)
}
const lines = existing >= 0 ? current.lines.map((l, i) => (i === existing ? line : l)) : [...current.lines, line]
const verb = existing >= 0 ? 'Replaced' : 'Added'
const next = withChange(
  { ...current, lines },
  { at: new Date().toISOString(), by: role.user, summary: `${verb} ${line.name} from ${file} (migration script)` },
)

console.log(base ? `Document ${base._id} (updated ${base.updatedAt ?? '—'}), ${current.lines.length} line(s).` : 'No Settings document yet: it will be created.')
console.log(
  `${verb} line "${line.id}" (${line.plant} · ${line.name}): ${line.devices.length} devices, ` +
    `${line.devices.reduce((n, d) => n + d.sensors.length, 0)} sensors, ${Object.keys(line.roles).length} roles, ` +
    `insight ${line.insight?.insightID ?? 'none'}, cut-off ${line.dataEnd ?? 'none'}.`,
)
for (const p of lineProblems(line)) console.log(`  ${p.blocking ? 'blocking' : 'warning'}: ${p.message}`)

if (!flag('write')) {
  console.log('Dry run: nothing written. Add --write to write.')
  process.exit(0)
}

const stored = await writeSettings({ read: () => readSettings(), create: createSettings, update: updateSettings }, base, next)
console.log(`Written and read back: document ${stored._id}, updated ${stored.updatedAt ?? '—'}.`)
