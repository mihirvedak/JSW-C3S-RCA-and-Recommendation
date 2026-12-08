/**
 * Settings: the account's Settings document, edited as one draft and saved with one Save.
 *
 * Layout: the rail of sections (with the line picker and Add line on top) beside the open
 * section's panels, in the dashboard's design language; every section stays mounted, so typed text
 * survives a visit to another section. One form, checked on Save, the problems on their fields and
 * the page sent to the first one, and a sticky Save bar while there are unsaved changes.
 *
 * Only the account's master user edits. Everyone else sees the same page read-only, with who can
 * change it; when the role check fails, the page says so and does not guess.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowLeft, Plus } from 'lucide-react'
import { TopBar } from '../shell/TopBar'
import { useUrlState } from '../../services/url-state'
import { useUnsavedChanges } from '../../services/settings/unsaved-context'
import { useSettings } from '../../services/settings/settings-context'
import type { RoleState } from '../../services/settings/settings-context'
import { SettingsConflictError, SettingsNotStoredError } from '../../services/settings/save-settings'
import type { AppSettings, LineConfig } from '../../types/config'
import { changeSummary } from '../../lib/draft-diff'
import { findDraftProblems, problemKey, problemsByField } from '../../lib/draft-validation'
import type { DraftProblem } from '../../lib/draft-validation'
import { addLine, nextLineName, placeImportedLine, removeLine, replaceLine } from '../../lib/settings-model'
import { InsightsProvider } from './InsightsProvider'
import { SettingsRail } from './SettingsRail'
import { ALL_SECTIONS, sectionFromTab } from './helpers'
import type { SectionId } from './helpers'
import { useSettingsDraft } from './useSettingsDraft'
import { AddLineModal } from './AddLineModal'
import { ConfirmDialog } from './ConfirmDialog'
import { GeneralSection } from './sections/GeneralSection'
import { DevicesSection } from './sections/DevicesSection'
import { RolesSection } from './sections/RolesSection'
import { InsightSection } from './sections/InsightSection'
import { LimitsSection } from './sections/LimitsSection'
import { TrendsSection } from './sections/TrendsSection'
import { ParameterGroupsSection } from './sections/ParameterGroupsSection'
import { ChangeLogSection, DisplaySection } from './sections/AccountSections'
import { Button, EmptyBlock, Loading, Notice, ToastProvider } from './ui'
import { useToast } from './toast-context'
import './settings.css'

type SaveError = { kind: 'conflict' | 'notStored' | 'other'; message: string }

const EMPTY_ERRORS: ReadonlyMap<string, string> = new Map()

function askMaster(role: RoleState): string {
  if (role.status === 'ready') return `Ask ${role.role.master} to set it up.`
  if (role.status === 'error') return 'Could not check who may change the settings. Try again later.'
  return 'Checking who may change the settings…'
}

export function SettingsPage() {
  return (
    <ToastProvider>
      <InsightsProvider>
        <SettingsScreen />
      </InsightsProvider>
    </ToastProvider>
  )
}

function SettingsScreen() {
  const s = useSettings()
  const url = useUrlState()
  const { guard, report } = useUnsavedChanges()
  const { show, dismiss } = useToast()
  const saved = s.settings
  const { draft, dirty, edit, discard, undo, restore, dropOrphan } = useSettingsDraft(saved)
  const formRef = useRef<HTMLFormElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)

  const isMaster = s.role.status === 'ready' && s.role.role.isMaster
  const canEdit = isMaster && s.state.status === 'ready'
  const readOnly = !canEdit

  const value = draft?.value ?? null
  const lines = useMemo(() => value?.lines ?? [], [value])
  const line: LineConfig | null = lines.find((l) => l.id === url.line) ?? lines[0] ?? null
  const section = sectionFromTab(url.tab)
  const summary = value && saved ? changeSummary(saved, value) : ''

  const [problems, setProblems] = useState<DraftProblem[]>([])
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<SaveError | null>(null)
  // The stored settings a reload started from: the reload is over once they are replaced, or it fails.
  const [reloadFrom, setReloadFrom] = useState<AppSettings | null>(null)
  const reloading = reloadFrom != null && reloadFrom === saved && !s.reloadError && s.state.status === 'ready'
  const [addingLine, setAddingLine] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // The problems the last Save found, cleared field by field as they are fixed (FormGroup R12).
  const current = useMemo(() => (value ? findDraftProblems(value) : []), [value])
  const shown = useMemo(() => {
    const now = new Set(current.map(problemKey))
    return problems.filter((p) => now.has(problemKey(p)))
  }, [problems, current])
  const lineErrors = useMemo(() => (line ? problemsByField(shown, line.id) : EMPTY_ERRORS), [shown, line])
  const accountErrors = useMemo(() => problemsByField(shown, null), [shown])
  const problemCount = (lineId: string | null, id: SectionId) => shown.filter((p) => p.lineId === lineId && p.tab === id).length

  // Unsaved changes, for the leave guard above the pages.
  const discardRef = useRef(discard)
  useEffect(() => {
    discardRef.current = discard
  })
  useEffect(() => {
    report(dirty && canEdit ? { summary, discard: () => discardRef.current() } : null)
  }, [dirty, canEdit, summary, report])
  useEffect(() => () => report(null), [report])

  const goTo = (lineId: string | null, tab: SectionId) => url.replace({ line: lineId ?? line?.id ?? null, tab })
  const setLine = (next: LineConfig) => edit((v) => replaceLine(v, next))
  const setSettings = (next: AppSettings) => edit(() => next)

  const reload = () => {
    setSaveError(null)
    setReloadFrom(saved)
    s.reload()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!value || !saved || !canEdit || saving) return
    const found = findDraftProblems(value)
    setAttempt((n) => n + 1)
    if (found.length) {
      setProblems(found)
      setSaveError(null)
      goTo(found[0].lineId, found[0].tab)
      return
    }
    setProblems([])
    setSaving(true)
    setSaveError(null)
    try {
      await s.save(value, changeSummary(saved, value))
      show({ tone: 'ok', content: 'Settings saved.' })
    } catch (err) {
      setSaveError({
        kind: err instanceof SettingsConflictError ? 'conflict' : err instanceof SettingsNotStoredError ? 'notStored' : 'other',
        message: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setSaving(false)
    }
  }

  const discardAll = () => {
    const snapshot = discard()
    setProblems([])
    setSaveError(null)
    if (!snapshot) return
    const id = show({
      content: 'Unsaved changes discarded.',
      autoDismiss: false,
      action: {
        text: 'Undo',
        onClick: ({ toastId }) => {
          if (!undo(snapshot)) show({ tone: 'warn', content: 'The settings changed since, so the discarded changes cannot come back.' })
          dismiss(toastId)
        },
      },
    })
    return id
  }

  const frame = (body: ReactNode) => (
    <div className="app">
      {/* The line open in the rail names the bar, as on the dashboard; "Settings" before there is one. */}
      <TopBar
        title={line ? line.name.trim() || 'Unnamed line' : 'Settings'}
        subtitle={line?.plant.trim() || null}
        nav={
          <Button
            variant="ghost"
            size="sm"
            label="Back to dashboard"
            leadingIcon={<ArrowLeft />}
            onClick={() => guard(() => url.navigate({ page: 'dashboard', tab: null }))}
          />
        }
      />
      {body}
    </div>
  )

  if (s.state.status === 'loading' || !draft || !value || !saved) {
    if (s.state.status === 'error') {
      return frame(
        <main className="st-main st-main--centre">
          <div className="st-content">
            <EmptyBlock title="Could not load the settings" description={`${s.state.message} Check the connection and try again.`}>
              <Button variant="primary" label="Try again" onClick={s.reload} />
            </EmptyBlock>
          </div>
        </main>,
      )
    }
    return frame(
      <main className="st-main st-main--centre">
        <Loading label="Loading settings" />
      </main>,
    )
  }

  const sectionTitle = ALL_SECTIONS.find((x) => x.id === section)?.title ?? 'Settings'
  const isLineSection = section !== 'display' && section !== 'changelog'
  const editorKey = `${line?.id ?? 'none'}:${draft.epoch}`

  return frame(
    <>
      <main className="st-main" aria-label={`Settings: ${sectionTitle}`} inert={saving || reloading ? true : undefined}>
        <SettingsRail
          lines={lines}
          saved={saved}
          lineId={line?.id ?? null}
          section={section}
          canEdit={canEdit}
          problemCount={problemCount}
          onLine={(id) => url.replace({ line: id })}
          onSection={(id) => goTo(line?.id ?? null, id)}
          onAddLine={() => setAddingLine(true)}
        />
        <form ref={formRef} className="st-content" noValidate onSubmit={(e) => void submit(e)}>
          {/* What is true of the whole page, above the first section. */}
          {s.role.status === 'loading' ? <Notice tone="info">Checking who may change the settings…</Notice> : null}
          {s.role.status === 'error' ? (
            <Notice tone="warn" title="Could not check who may edit" actions={<Button size="sm" label="Try again" onClick={reload} />}>
              Settings stay read-only until it is known. Try again.
            </Notice>
          ) : null}
          {s.role.status === 'ready' && !s.role.role.isMaster ? <Notice tone="info">{`Only ${s.role.role.master} can change settings. You can read them here.`}</Notice> : null}
          {s.reloadError ? (
            <Notice tone="warn" title="Showing the settings loaded before" actions={<Button size="sm" label="Try again" onClick={reload} />}>
              {`Reloading the settings failed: ${s.reloadError}`}
            </Notice>
          ) : null}
          {draft.orphan ? (
            <Notice
              tone="warn"
              title="Your unsaved changes were set aside"
              actions={
                <>
                  <Button size="sm" label="Restore" onClick={restore} />
                  <Button size="sm" variant="ghost" label="Discard" onClick={dropOrphan} />
                </>
              }
            >
              {`The settings were replaced while you were editing. Your changes: ${changeSummary(draft.orphan.base, draft.orphan.value)}.`}
            </Notice>
          ) : null}
          {shown.length ? <GroupedError key={attempt} /> : null}
          {saveError ? (
            <Notice
              tone="error"
              title={saveError.kind === 'conflict' ? 'The settings changed elsewhere' : saveError.kind === 'notStored' ? 'The save did not stick' : 'The settings were not saved'}
              actions={
                saveError.kind === 'other' ? (
                  <Button
                    size="sm"
                    label="Retry"
                    onClick={() => {
                      setSaveError(null)
                      saveRef.current?.focus()
                      formRef.current?.requestSubmit()
                    }}
                  />
                ) : (
                  <Button size="sm" label="Reload" onClick={reload} />
                )
              }
            >
              {saveError.message}
            </Notice>
          ) : null}

          {isLineSection && !line ? (
            <EmptyBlock
              title={canEdit ? (s.firstRun ? 'Set up the C3S dashboard' : 'No kiln line yet') : 'Not set up yet'}
              description={
                canEdit ? 'Add the first kiln line: its devices, the sensor for each quantity, and its RCA insight.' : `Nothing is set up for this account yet. ${askMaster(s.role)}`
              }
            >
              {canEdit ? <Button variant="primary" label="Add the first line" leadingIcon={<Plus />} onClick={() => setAddingLine(true)} /> : null}
            </EmptyBlock>
          ) : null}

          {line ? (
            <div key={editorKey} className="st-section" hidden={!isLineSection}>
              <GeneralSection
                line={line}
                onChange={setLine}
                readOnly={readOnly}
                errors={lineErrors}
                hidden={section !== 'general'}
                onImport={(imported, replace) => {
                  const placed = placeImportedLine(value, imported, replace ? line.id : null)
                  setSettings(placed.settings)
                  goTo(placed.id, 'general')
                }}
                onDelete={() => setDeleting(true)}
              />
              <DevicesSection line={line} onChange={setLine} readOnly={readOnly} errors={lineErrors} hidden={section !== 'devices'} />
              <RolesSection line={line} onChange={setLine} readOnly={readOnly} errors={lineErrors} hidden={section !== 'roles'} isActive={section === 'roles'} />
              <InsightSection line={line} onChange={setLine} readOnly={readOnly} errors={lineErrors} hidden={section !== 'insight'} isActive={section === 'insight'} />
              <LimitsSection line={line} onChange={setLine} readOnly={readOnly} errors={lineErrors} hidden={section !== 'limits'} isActive={section === 'limits'} />
              <TrendsSection line={line} onChange={setLine} readOnly={readOnly} hidden={section !== 'trends'} isActive={section === 'trends'} />
              <ParameterGroupsSection line={line} onChange={setLine} readOnly={readOnly} errors={lineErrors} hidden={section !== 'groups'} isActive={section === 'groups'} />
            </div>
          ) : null}
          <div key={`account:${draft.epoch}`} className="st-section" hidden={isLineSection}>
            <DisplaySection settings={value} onChange={setSettings} readOnly={readOnly} errors={accountErrors} hidden={section !== 'display'} />
            <ChangeLogSection log={saved.changeLog} hidden={section !== 'changelog'} />
          </div>

          {canEdit && dirty ? (
            <div className="st-savebar" role="region" aria-label="Unsaved changes">
              <div className="st-savebar__text">
                <span className="st-savebar__title">Unsaved changes</span>
                <span className="st-savebar__summary">{summary}</span>
              </div>
              <div className="st-actions">
                <Button label="Discard" onClick={discardAll} isDisabled={saving} />
                <Button ref={saveRef} variant="primary" type="submit" label="Save" isLoading={saving} />
              </div>
            </div>
          ) : null}
        </form>
      </main>

      <AddLineModal
        isOpen={addingLine}
        defaultName={nextLineName(value)}
        defaultPlant={line?.plant ?? ''}
        takenNames={lines.map((l) => l.name)}
        onCancel={() => setAddingLine(false)}
        onAdd={(name, plant) => {
          const added = addLine(value, name, plant)
          setSettings(added.settings)
          setAddingLine(false)
          goTo(added.id, 'general')
          show({ tone: 'ok', content: `${name} added. Save the settings to keep it.` })
        }}
      />
      <ConfirmDialog
        isOpen={deleting && line != null}
        title={`Delete ${line?.name || 'this line'}?`}
        description="It leaves the draft now and is deleted for everyone when you save. Discard before saving to keep it."
        confirmLabel="Delete"
        onCancel={() => setDeleting(false)}
        onConfirm={() => {
          if (line) {
            const rest = removeLine(value, line.id)
            setSettings(rest)
            goTo(rest.lines[0]?.id ?? null, 'general')
            show({ tone: 'ok', content: `${line.name || 'The line'} will be deleted when you save.` })
          }
          setDeleting(false)
        }}
      />
    </>,
  )
}

/** The grouped error after a failed check on Save; dismissible, and back on the next failed attempt. */
function GroupedError() {
  const [open, setOpen] = useState(true)
  if (!open) return null
  return (
    <Notice tone="error" title="Form submission failed" onDismiss={() => setOpen(false)}>
      Please fix the errors in the form and try again.
    </Notice>
  )
}
