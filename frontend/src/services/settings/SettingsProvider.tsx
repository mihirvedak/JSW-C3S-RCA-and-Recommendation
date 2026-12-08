/**
 * The account's Settings: loaded once per sign-in, normalised, and saved through `writeSettings`.
 *
 * Pages read them through `useSettings()` (settings-context.ts) only. The document and the editor's
 * role are loaded side by side; either can fail on its own, and each says so:
 *   - no document → `settings` is empty and `stored` null: a first run, not an error;
 *   - the role check failed → `role.status === 'error'`, and nobody is told they are not the master.
 *
 * A reload that fails keeps the settings already on screen and reports `reloadError`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { emptySettings, normalizeSettings } from '../../lib/settings-defaults'
import { createSettings, readAccountRole, readSettings, updateSettings } from './settingsApi'
import { withChange, writeSettings } from './save-settings'
import type { SettingsStore } from './save-settings'
import { SettingsContext } from './settings-context'
import type { RoleState, SettingsContextValue, SettingsState } from './settings-context'

const STORE: SettingsStore = { read: () => readSettings(), create: createSettings, update: updateSettings }

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SettingsState>({ status: 'loading' })
  const [role, setRole] = useState<RoleState>({ status: 'loading' })
  const [reloadError, setReloadError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  // Whether settings are on screen, read by the load effect without making it depend on them.
  const shown = useRef(false)
  useEffect(() => {
    shown.current = state.status === 'ready'
  }, [state])

  useEffect(() => {
    const controller = new AbortController()
    readSettings(controller.signal)
      .then((stored) => {
        if (controller.signal.aborted) return
        setState({ status: 'ready', stored, settings: stored ? normalizeSettings(stored.config) : emptySettings() })
        setReloadError(null)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        // A reload that fails keeps what is on screen; a first load that fails has nothing to keep.
        if (shown.current) setReloadError(message(err))
        else setState({ status: 'error', message: message(err) })
      })
    return () => controller.abort()
  }, [nonce])

  // The role from the first answer stays until a reload brings a new one.
  useEffect(() => {
    const controller = new AbortController()
    readAccountRole(controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setRole({ status: 'ready', role: r })
      })
      .catch((err) => {
        if (!controller.signal.aborted) setRole({ status: 'error', message: message(err) })
      })
    return () => controller.abort()
  }, [nonce])

  const reload = useCallback(() => {
    setReloadError(null)
    setState((s) => (s.status === 'error' ? { status: 'loading' } : s))
    setNonce((n) => n + 1)
  }, [])

  const save = useCallback(
    async (next: Parameters<SettingsContextValue['save']>[0], summary: string) => {
      if (role.status !== 'ready' || !role.role.isMaster) throw new Error('Only the master user can change settings.')
      const base = state.status === 'ready' ? state.stored : null
      const withLog = withChange(next, { at: new Date().toISOString(), by: role.role.user, summary })
      const stored = await writeSettings(STORE, base, withLog)
      setState({ status: 'ready', stored, settings: normalizeSettings(stored.config) })
      setReloadError(null)
    },
    [role, state],
  )

  const value = useMemo<SettingsContextValue>(() => {
    const ready = state.status === 'ready' ? state : null
    return {
      state,
      role,
      settings: ready?.settings ?? null,
      stored: ready?.stored ?? null,
      firstRun: !!ready && ready.stored == null,
      reloadError,
      account: ready?.stored?._id ?? 'new',
      reload,
      save,
    }
  }, [state, role, reloadError, reload, save])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}
