/** Dashboard inventory and project picker for remote environments. */
import { Button, Input, Modal, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CreateRemoteProjectRequest, RemoteProjectBrowserView, RemoteProjectsApiResponse } from '../projectsApi.ts'
import type { RemoteHostsSnapshot, RemoteHostsSource } from './remoteHostsController.ts'
import { readSelectedRemoteProjectId, writeSelectedRemoteProjectId } from './remoteProjectSelection.ts'
import css from './RemoteHostsHome.module.css'

const EMPTY_PROJECTS: RemoteProjectsApiResponse = { projects: [], remoteRoots: [] }

type LocationMode = 'local' | 'remote'
type DialogMode = 'create' | 'projects' | null

export interface RemoteHostsHomeInjected {
  readonly hooks: { readonly remoteHosts: RemoteHostsSource }
  readonly listRemoteProjects: (signal?: AbortSignal) => Promise<RemoteProjectsApiResponse>
  readonly createRemoteProject: (input: CreateRemoteProjectRequest, signal?: AbortSignal) => Promise<RemoteProjectBrowserView>
  readonly openWorkspace: (workspaceId: string, agentPreset?: string) => Promise<void>
}

type RemoteHostsHomeProps = PropsRuntime<'conversation.hero.frame'>
  & { children: ReactNode }
  & PropsRenderFactories
  & InjectFace<RemoteHostsHomeInjected>
  & PropsLocale<'remoteHosts'>

function stateTone(state: RemoteProjectBrowserView['connectionState']): 'success' | 'neutral' | 'danger' {
  if (state === 'online') return 'success'
  if (state === 'revoked') return 'danger'
  return 'neutral'
}

function shortId(id: string): string {
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id
}

/** Wrap the empty-session hero with a compact remote inventory and project picker. */
export function RemoteHostsHome({
  children,
  hero,
  renderFactorySlot,
  t,
  useRemoteHosts,
  listRemoteProjects,
  createRemoteProject,
  openWorkspace,
}: RemoteHostsHomeProps) {
  const snapshot: RemoteHostsSnapshot = useRemoteHosts((state: RemoteHostsSnapshot) => state)
  const [projects, setProjects] = useState<RemoteProjectsApiResponse>(EMPTY_PROJECTS)
  const [projectsError, setProjectsError] = useState(false)
  const [dialogMode, setDialogMode] = useState<DialogMode>(null)
  const [locationMode, setLocationMode] = useState<LocationMode>('remote')
  const [hostId, setHostId] = useState('')
  const [remotePath, setRemotePath] = useState('')
  const [title, setTitle] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [openingProjectId, setOpeningProjectId] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [created, setCreated] = useState<string | null>(null)
  const [localPickerOpen, setLocalPickerOpen] = useState(false)
  const [previewProjectId, setPreviewProjectId] = useState<string | null>(null)
  const [selectedProjectId, setSelectedProjectId] = useState(() => readSelectedRemoteProjectId())
  const localAnchor = useRef<HTMLButtonElement>(null)
  const projectsRequestId = useRef(0)

  const onlineHosts = useMemo(() => snapshot.hosts.filter(host => host.state === 'online'), [snapshot.hosts])
  const selectedProject = projects.projects.find(project => project.id === selectedProjectId)
  const previewProject = projects.projects.find(project => project.id === previewProjectId) ?? projects.projects[0]
  const hostById = useMemo(() => new Map(snapshot.hosts.map(host => [host.id, host])), [snapshot.hosts])
  const connectionState = (project: RemoteProjectBrowserView): RemoteProjectBrowserView['connectionState'] =>
    hostById.get(project.hostId)?.state ?? project.connectionState

  const loadProjects = useCallback(async (signal?: AbortSignal) => {
    const requestId = projectsRequestId.current + 1
    projectsRequestId.current = requestId
    try {
      const next = await listRemoteProjects(signal)
      if (signal?.aborted || requestId !== projectsRequestId.current) return
      setProjects(next)
      setProjectsError(false)
      setRemotePath(current => current || next.remoteRoots[0] || '')
      setSelectedProjectId(current => {
        if (current === null || next.projects.some(project => project.id === current)) return current
        writeSelectedRemoteProjectId(null)
        return null
      })
    } catch (error) {
      if (signal?.aborted || requestId !== projectsRequestId.current
        || (error instanceof DOMException && error.name === 'AbortError')) return
      setProjectsError(true)
    }
  }, [listRemoteProjects])

  useEffect(() => {
    if (!hero) return
    const request = new AbortController()
    void loadProjects(request.signal)
    return () => { request.abort() }
  }, [hero, loadProjects])

  useEffect(() => {
    if (hero) return
    setDialogMode(null)
    setLocalPickerOpen(false)
  }, [hero])

  useEffect(() => {
    if (onlineHosts.length === 0) {
      if (hostId !== '') setHostId('')
      return
    }
    if (!onlineHosts.some(host => host.id === hostId)) setHostId(onlineHosts[0]!.id)
  }, [hostId, onlineHosts])

  async function openRemoteProject(project: RemoteProjectBrowserView): Promise<void> {
    if (openingProjectId !== null) return
    if (connectionState(project) !== 'online') {
      setSubmitError(t('projectHostOffline'))
      return
    }
    setOpeningProjectId(project.id)
    setSubmitError(null)
    try {
      await openWorkspace(project.workspaceId, 'standard')
      setSelectedProjectId(project.id)
      writeSelectedRemoteProjectId(project.id)
      setDialogMode(null)
    } catch {
      setSubmitError(t('projectOpenFailed'))
    } finally {
      setOpeningProjectId(null)
    }
  }

  function openProjects(projectId?: string): void {
    setPreviewProjectId(projectId ?? selectedProjectId ?? projects.projects[0]?.id ?? null)
    setCreated(null)
    setSubmitError(null)
    setDialogMode('projects')
    void loadProjects()
  }

  function openCreate(): void {
    setLocationMode('remote')
    setLocalPickerOpen(false)
    setCreated(null)
    setSubmitError(null)
    setDialogMode('create')
    void loadProjects()
  }

  async function openLocalWorkspace(workspaceId: string): Promise<void> {
    setLocalPickerOpen(false)
    setSubmitError(null)
    try {
      await openWorkspace(workspaceId)
      setDialogMode(null)
    } catch {
      setSubmitError(t('localProjectOpenFailed'))
    }
  }

  async function submitRemoteProject(): Promise<void> {
    if (submitting) return
    if (!onlineHosts.some(host => host.id === hostId)) {
      setSubmitError(t('hostRequired'))
      return
    }
    if (!remotePath.startsWith('/')) {
      setSubmitError(t('absolutePathRequired'))
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const project = await createRemoteProject({ hostId, remotePath, title: title.trim() || undefined })
      projectsRequestId.current += 1
      setProjects(current => ({
        ...current,
        projects: current.projects.some(item => item.id === project.id)
          ? current.projects.map(item => item.id === project.id ? project : item)
          : [...current.projects, project],
      }))
      setPreviewProjectId(project.id)
      setCreated(t('projectCreatedAndOpening'))
      setTitle('')
      try {
        await openWorkspace(project.workspaceId, 'standard')
        setSelectedProjectId(project.id)
        writeSelectedRemoteProjectId(project.id)
        setDialogMode(null)
      } catch {
        setSubmitError(t('projectOpenFailed'))
        setDialogMode('projects')
      }
    } catch {
      setSubmitError(t('projectCreateFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  const selectedHost = selectedProject === undefined ? undefined : hostById.get(selectedProject.hostId)
  const entryState = selectedProject !== undefined && connectionState(selectedProject) === 'online'
    ? 'done'
    : selectedProject !== undefined && connectionState(selectedProject) === 'revoked'
      ? 'error'
      : snapshot.status === 'loading' ? 'ongoing' : 'idle'
  const entrySubtitle = selectedProject === undefined
    ? projectsError
      ? t('projectsLoadFailedShort')
      : t('remoteEntrySummary', { online: onlineHosts.length, projects: projects.projects.length })
    : t('selectedRemoteSummary', {
        host: selectedHost?.label ?? shortId(selectedProject.hostId),
        state: t(connectionState(selectedProject)),
      })

  return <>
    {children}
    {hero && dialogMode === null && <aside className={css.remoteEntry} aria-label={t('remoteProjects')}>
      <button className={css.remoteEntryMain} type="button" onClick={() => { openProjects(selectedProject?.id) }}>
        <StateDot state={entryState} size={8} />
        <span className={css.remoteEntryCopy}>
          <strong>{selectedProject?.title ?? t('remoteProjects')}</strong>
          <small>{entrySubtitle}</small>
        </span>
      </button>
      <Button variant="ghost" size="sm" onClick={openCreate}>{t('newProject')}</Button>
    </aside>}

    <Modal
      open={dialogMode === 'projects'}
      title={t('remoteProjects')}
      description={t('remoteProjectsDescription')}
      closeLabel={t('close')}
      className={css.projectModal}
      contentClassName={css.projectModalContent}
      onClose={() => { setDialogMode(null) }}
    >
      <div className={css.projectBrowser}>
        <div className={css.projectListPane}>
          <div className={css.projectListHeader}>
            <span className={css.paneLabel}>{t('existingRemoteProjects')}</span>
            <Button variant="ghost" size="sm" onClick={openCreate}>{t('newProject')}</Button>
          </div>
          {projectsError && <p className={css.formError}>{t('projectsLoadFailed')}</p>}
          {projects.projects.length === 0
            ? <div className={css.projectEmpty}>
                <p>{t('noRemoteProjects')}</p>
                <Button variant="outline" size="sm" onClick={openCreate}>{t('createRemoteProject')}</Button>
              </div>
            : <div className={css.projectRows} role="listbox" aria-label={t('existingRemoteProjects')}>
                {projects.projects.map(project => {
                  const host = hostById.get(project.hostId)
                  const isPreview = project.id === previewProject?.id
                  const isSelected = project.id === selectedProjectId
                  return <button
                    key={project.id}
                    type="button"
                    role="option"
                    aria-selected={isPreview}
                    className={css.projectRow}
                    data-active={isPreview || undefined}
                    onClick={() => { setPreviewProjectId(project.id) }}
                  >
                    <span className={css.projectRowMain}>
                      <strong>{project.title}</strong>
                      <span>{host?.label ?? shortId(project.hostId)}</span>
                      <code>{project.remotePath}</code>
                    </span>
                    <span className={css.projectRowMeta}>
                      {isSelected && <span className={css.selectedMark}>{t('selected')}</span>}
                      <Tag tone={stateTone(connectionState(project))}>{t(connectionState(project))}</Tag>
                    </span>
                  </button>
                })}
              </div>}
        </div>

        <div className={css.projectDetail}>
          {created && <p className={css.formSuccess}>{created}</p>}
          {previewProject
            ? <>
                <div className={css.projectDetailHeading}>
                  <div>
                    <span className={css.detailEyebrow}>{t('remoteProject')}</span>
                    <h3>{previewProject.title}</h3>
                  </div>
                  <Tag tone={stateTone(previewProject.connectionState)}>{t(previewProject.connectionState)}</Tag>
                </div>
                <dl className={css.projectFacts}>
                  <div><dt>{t('remoteHost')}</dt><dd>{hostById.get(previewProject.hostId)?.label ?? shortId(previewProject.hostId)}</dd></div>
                  <div><dt>{t('remoteDirectory')}</dt><dd><code>{previewProject.remotePath}</code></dd></div>
                  <div><dt>{t('projectId')}</dt><dd><code>{previewProject.id}</code></dd></div>
                  <div><dt>{t('createdAt')}</dt><dd>{new Intl.DateTimeFormat(t('time.locale'), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(previewProject.createdAt))}</dd></div>
                </dl>
                <div className={css.projectNotice}>
                  <strong>{t('remoteProjectScopeTitle')}</strong>
                  <p>{t('remoteProjectScope')}</p>
                </div>
                {submitError && <p className={css.formError}>{submitError}</p>}
                <div className={css.projectActions}>
                  <Button variant="ghost" onClick={() => { setDialogMode(null) }} disabled={openingProjectId !== null}>{t('cancel')}</Button>
                  <Button
                    variant="primary"
                    onClick={() => { void openRemoteProject(previewProject) }}
                    disabled={openingProjectId !== null || previewProject.connectionState !== 'online'}
                  >
                    {openingProjectId === previewProject.id ? t('openingProject') : t('openRemoteProject')}
                  </Button>
                </div>
              </>
            : <div className={css.detailEmpty}>{t('chooseRemoteProject')}</div>}
        </div>
      </div>
    </Modal>

    <Modal
      open={dialogMode === 'create'}
      title={t('newProject')}
      description={t('newProjectDescription')}
      closeLabel={t('close')}
      className={css.createModal}
      onClose={() => {
        if (!submitting) {
          setLocalPickerOpen(false)
          setDialogMode(null)
        }
      }}
    >
      <div className={css.locationTabs} role="tablist" aria-label={t('projectLocation')}>
        <button type="button" role="tab" aria-selected={locationMode === 'local'} data-active={locationMode === 'local' || undefined} onClick={() => { setLocationMode('local'); setSubmitError(null) }}>
          <span>{t('local')}</span>
          <small>{t('localTabHint')}</small>
        </button>
        <button type="button" role="tab" aria-selected={locationMode === 'remote'} data-active={locationMode === 'remote' || undefined} onClick={() => { setLocationMode('remote'); setSubmitError(null) }}>
          <span>{t('remote')}</span>
          <small>{t('remoteTabHint')}</small>
        </button>
      </div>

      {locationMode === 'local'
        ? <div className={css.localPanel}>
            <p>{t('localDescription')}</p>
            <Button ref={localAnchor} variant="primary" onClick={() => { setLocalPickerOpen(true) }}>{t('chooseLocal')}</Button>
            {renderFactorySlot('workspace.picker', {
              open: localPickerOpen,
              anchorRef: localAnchor as RefObject<HTMLElement>,
              onPick: (workspaceId) => { void openLocalWorkspace(String(workspaceId)) },
              onClose: () => { setLocalPickerOpen(false) },
            })}
            {submitError && <p className={css.formError}>{submitError}</p>}
          </div>
        : <div className={css.remoteForm}>
            {projects.projects.length > 0 && <button className={css.existingProjectsLink} type="button" onClick={() => { openProjects() }}>
              {t('browseExistingProjects', { count: projects.projects.length })}
            </button>}
            {projectsError && <p className={css.formError}>{t('projectsLoadFailed')}</p>}
            {onlineHosts.length === 0
              ? <p className={css.formError}>{t('noOnlineHosts')}</p>
              : <>
                  <label className={css.field} htmlFor="remote-project-host">
                    <span>{t('remoteHost')}</span>
                    <select id="remote-project-host" value={hostId} onChange={event => { setHostId(event.currentTarget.value) }} disabled={submitting}>
                      {onlineHosts.map(host => <option key={host.id} value={host.id}>{host.label} · {host.hostname}</option>)}
                    </select>
                  </label>
                  <label className={css.field} htmlFor="remote-project-path">
                    <span>{t('remoteDirectory')}</span>
                    <Input id="remote-project-path" value={remotePath} onChange={event => { setRemotePath(event.currentTarget.value) }} placeholder={projects.remoteRoots[0] ? `${projects.remoteRoots[0]}/my-project` : '/absolute/path'} disabled={submitting} />
                    <small className={css.fieldHint}>{projects.remoteRoots.length > 0 ? t('remoteRoots', { roots: projects.remoteRoots.join(', ') }) : t('remoteRootsUnavailable')}</small>
                  </label>
                  <label className={css.field} htmlFor="remote-project-title">
                    <span>{t('projectName')}</span>
                    <Input id="remote-project-title" value={title} onChange={event => { setTitle(event.currentTarget.value) }} placeholder={t('projectNameOptional')} disabled={submitting} />
                  </label>
                </>}
            {submitError && <p className={css.formError}>{submitError}</p>}
            <div className={css.modalActions}>
              <Button variant="ghost" onClick={() => { setDialogMode(null) }} disabled={submitting}>{t('cancel')}</Button>
              <Button variant="primary" onClick={() => { void submitRemoteProject() }} disabled={submitting || onlineHosts.length === 0}>
                {submitting ? t('creating') : t('createProject')}
              </Button>
            </div>
          </div>}
    </Modal>
  </>
}
