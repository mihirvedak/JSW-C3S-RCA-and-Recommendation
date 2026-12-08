/**
 * The dashboard page: decides from Settings what can be shown, then hands one line to Dashboard.
 *
 *   settings loading            → spinner
 *   settings failed to load     → Try again
 *   no document, or no lines    → "Not set up": the master user gets Open Settings, others the
 *                                 master's email
 *   the chosen line is not ready → what it lacks, with a way to the Settings section that fixes it
 *   otherwise                    → <Dashboard key={line.key} …/>, so another line starts clean
 *
 * The line is `?line=`, else the first line.
 */

import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { TopBar } from '../shell/TopBar'
import { LoadingState } from '../primitives'
import { Dashboard } from './Dashboard'
import { useSettings } from '../../services/settings/settings-context'
import type { RoleState } from '../../services/settings/settings-context'
import { useUrlState } from '../../services/url-state'
import { buildLine } from '../../config/lineModel'
import { isLineReady, lineProblems } from '../../lib/line-readiness'
import type { SettingsTab } from '../../lib/line-readiness'

function askMaster(role: RoleState): string {
  if (role.status === 'ready') return `Ask ${role.role.master} to set it up in Settings.`
  if (role.status === 'error') return 'Could not check who may change the settings. Try again later.'
  return 'Checking who may change the settings…'
}

/** A whole-page message in a panel: what is true, what to do, and the one action that helps. */
function Gate({ title, text, error = false, children }: { title: string; text: string; error?: boolean; children?: ReactNode }) {
  return (
    <section className="panel">
      <div className={`state ${error ? 'state--error' : ''}`}>
        <h2 className="state__msg">{title}</h2>
        <p className="state__hint">{text}</p>
        {children}
      </div>
    </section>
  )
}

export function DashboardPage() {
  const s = useSettings()
  const url = useUrlState()
  const openSettings = (tab?: SettingsTab, line?: string | null) => url.navigate({ page: 'settings', tab: tab ?? null, line: line ?? url.line })
  const isMaster = s.role.status === 'ready' && s.role.role.isMaster

  const lines = useMemo(() => s.settings?.lines ?? [], [s.settings])
  const config = lines.find((l) => l.id === url.line) ?? lines[0] ?? null
  const model = useMemo(() => (config && isLineReady(config) ? buildLine(config, s.account) : null), [config, s.account])

  // The bar names the kiln line and its plant once a line is known.
  const frame = (body: ReactNode, line: { name: string; plant: string } | null = null) => (
    <div className="app">
      <TopBar title={line?.name || null} subtitle={line?.plant || null} onOpenSettings={() => openSettings()} />
      <main className="app__main">{body}</main>
    </div>
  )

  if (s.state.status === 'loading') return frame(<LoadingState message="Loading settings…" />)

  if (s.state.status === 'error') {
    return frame(
      <Gate error title="Could not load the settings" text={`${s.state.message} Check the connection and try again.`}>
        <button type="button" className="btn btn--sm" onClick={s.reload}>
          Try again
        </button>
      </Gate>,
    )
  }

  if (!config) {
    return frame(
      <Gate
        title={s.firstRun ? 'The C3S dashboard is not set up yet' : 'No kiln line is set up yet'}
        text={isMaster ? 'Add a kiln line in Settings: its devices, the sensor for each quantity, and its RCA insight.' : askMaster(s.role)}
      >
        {isMaster ? (
          <button type="button" className="btn btn--primary" onClick={() => openSettings('general')}>
            Open Settings
          </button>
        ) : null}
      </Gate>,
    )
  }

  if (!model) {
    const problems = lineProblems(config).filter((p) => p.blocking)
    return frame(
      <Gate
        title={`${config.name || 'This line'} is not ready yet`}
        text={`${problems.map((p) => p.message).join(' ')} ${isMaster ? '' : askMaster(s.role)}`.trim()}
      >
        {isMaster ? (
          <button type="button" className="btn btn--primary" onClick={() => openSettings(problems[0]?.tab, config.id)}>
            Open Settings
          </button>
        ) : null}
      </Gate>,
      config,
    )
  }

  return (
    <Dashboard
      key={model.key}
      line={model}
      lines={lines.map((l) => ({ id: l.id, name: l.name, plant: l.plant }))}
      onLineChange={(id) => url.replace({ line: id })}
      view={url.view}
      onViewChange={(view) => url.replace({ view })}
      openingRange={s.settings!.defaults.openingRange}
      refreshSeconds={s.settings!.defaults.refreshSeconds}
      onOpenSettings={() => openSettings(undefined, model.id)}
      settingsNotice={s.reloadError ? { message: s.reloadError, onRetry: s.reload } : null}
    />
  )
}
