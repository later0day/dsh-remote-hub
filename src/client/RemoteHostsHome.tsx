/** Remote environment summary and project creation on the blank Conversation home. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  Button,
  Input,
  Modal,
  SegmentedControl,
  StateDot,
  type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { WorkspacePickerInput } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CreateRemoteProjectRequest, RemoteProjectBrowserView, RemoteProjectsApiResponse } from '../projectsApi.ts'
import type { RemoteHostsSnapshot, RemoteHostsSource, RemoteHostView } from './remoteHostsController.ts'
import css from './RemoteHostsHome.module.css'

interface RemoteHostsHomeInjected {
  hooks: { remoteHosts: RemoteHostsSource }
  listRemoteProjects: (signal?: AbortSignal) => Promise<RemoteProjectsApiResponse>
  createRemoteProject: (input: CreateRemoteProjectRequest, signal?: AbortSignal) => Promise<RemoteProjectBrowserView>
  openLocalWorkspace: (workspaceId: Parameters<WorkspacePickerInput['onPick']>[0]) => Promise<void>
}

type LocationMode = 'local' | 'remote'

type RemoteHostsHomeProps = PropsRuntime<'conversation.hero.frame'>
  & { children: ReactNode }
  & PropsRenderFactories
  & InjectFace<RemoteHostsHomeInjected>
  & PropsLocale<'remoteHosts'>

const STATE_DOTS: Record<RemoteHostView['state'], StateDotState> = {
  online: 'done',
  offline: 'idle',
  revoked: 'error',
}

const PROJECT_REQUEST_TIMEOUT_MS = 30_000

/** Preserve the Conversation body and add a remote-environment panel on its blank home. */
export function RemoteHostsHome({
  hero,
  children,
  t,
  useRemoteHosts,
  listRemoteProjects,
  createRemoteProject,
  openLocalWorkspace,
  renderFactorySlot,
}: RemoteHostsHomeProps) {
  const snapshot: RemoteHostsSnapshot = useRemoteHosts((state: RemoteHostsSnapshot) => state)
  const [modalOpen, setModalOpen] = useState(false)
  const [mode, setMode] = useState<LocationMode>('remote')
  const [projects, setProjects] = useState<RemoteProjectsApiResponse>({ projects: [], remoteRoots: [] })
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | undefined>()
  const [created, setCreated] = useState<string | undefined>()
  const [hostId, setHostId] = useState('')
  const [remotePath, setRemotePath] = useState('')
  const [title, setTitle] = useState('')
  const [localPickerOpen, setLocalPickerOpen] = useState(false)
  const localAnchor = useRef<HTMLButtonElement>(null)
  const listRequest = useRef<AbortController | undefined>(undefined)
  const createRequest = useRef<AbortController | undefined>(undefined)
  const tabsId = useId()
  const online = snapshot.hosts.filter(host => host.state === 'online')
  const displayed = [...snapshot.hosts]
    .sort((left, right) => Number(right.state === 'online') - Number(left.state === 'online'))
    .slice(0, 3)
  const onlineIds = online.map(host => host.id).join('\0')

  useEffect(() => {
    setHostId(current => online.some(host => host.id === current) ? current : online[0]?.id ?? '')
  }, [onlineIds])

  useEffect(() => () => {
    listRequest.current?.abort()
    createRequest.current?.abort()
  }, [])

  const openCreate = (): void => {
    listRequest.current?.abort()
    const request = new AbortController()
    listRequest.current = request
    setModalOpen(true)
    setMode('remote')
    setFormError(undefined)
    setCreated(undefined)
    setLoadingProjects(true)
    void listRemoteProjects(request.signal).then((next) => {
      if (request.signal.aborted) return
      setProjects(next)
      setRemotePath(current => current || next.remoteRoots[0] || '')
    }).catch(() => {
      if (!request.signal.aborted) setFormError(t('projectsLoadFailed'))
    }).finally(() => {
      if (listRequest.current === request) {
        listRequest.current = undefined
        setLoadingProjects(false)
      }
    })
  }

  const closeModal = (): void => {
    listRequest.current?.abort()
    createRequest.current?.abort()
    listRequest.current = undefined
    createRequest.current = undefined
    setLoadingProjects(false)
    setSubmitting(false)
    setModalOpen(false)
    setLocalPickerOpen(false)
  }

  const submitRemote = (): void => {
    const path = remotePath.trim()
    if (!online.some(host => host.id === hostId)) {
      setFormError(t('hostRequired'))
      return
    }
    if (!path.startsWith('/')) {
      setFormError(t('absolutePathRequired'))
      return
    }
    if (projects.remoteRoots.length === 0) {
      setFormError(t('remoteRootsUnavailable'))
      return
    }
    createRequest.current?.abort()
    const request = new AbortController()
    createRequest.current = request
    let timedOut = false
    const timeout = setTimeout(() => {
      timedOut = true
      request.abort()
    }, PROJECT_REQUEST_TIMEOUT_MS)
    setSubmitting(true)
    setFormError(undefined)
    setCreated(undefined)
    void createRemoteProject(
      { hostId, remotePath: path, ...(title.trim() === '' ? {} : { title: title.trim() }) },
      request.signal,
    ).then((project) => {
      if (request.signal.aborted) return
      setProjects(current => ({
        ...current,
        projects: current.projects.some(item => item.id === project.id)
          ? current.projects
          : [...current.projects, project],
      }))
      setCreated(t('projectCreated'))
    }).catch(() => {
      if (!request.signal.aborted || timedOut) setFormError(t('projectCreateFailed'))
    }).finally(() => {
      clearTimeout(timeout)
      if (createRequest.current === request) {
        createRequest.current = undefined
        setSubmitting(false)
      }
    })
  }

  const locationOptions = [
    { value: 'local' as const, label: t('local') },
    { value: 'remote' as const, label: t('remote') },
  ]

  return <>
    {children}
    {hero && <aside className={css.dashboard} aria-label={t('dashboardTitle')}>
      <div className={css.dashboardHeader}>
        <div>
          <h2>{t('dashboardTitle')}</h2>
          <p>{t('dashboardSummary', { online: online.length, total: snapshot.hosts.length })}</p>
        </div>
        <Button size="sm" onClick={openCreate}>{t('newProject')}</Button>
      </div>
      {snapshot.status === 'loading' || snapshot.status === 'idle'
        ? <p className={css.dashboardState}>{t('loading')}</p>
        : snapshot.status === 'error'
          ? <p className={css.dashboardState} role="alert">{t('loadFailed')}</p>
          : displayed.length === 0
            ? <p className={css.dashboardState}>{t('dashboardEmpty')}</p>
            : <ul className={css.hostList}>
              {displayed.map(host => <li key={host.id}>
                <StateDot state={STATE_DOTS[host.state]} size={8} />
                <span className={css.hostName}>{host.label}</span>
                <span className={css.hostPlatform}>{host.hostname} · {host.os}/{host.arch}</span>
                <span className={css.hostStatus}>{t(host.state)}</span>
              </li>)}
            </ul>}
      {snapshot.hosts.length > displayed.length && <p className={css.moreHosts}>{t('moreHosts', { count: snapshot.hosts.length - displayed.length })}</p>}
    </aside>}

    <Modal
      open={modalOpen}
      onClose={closeModal}
      title={t('newProject')}
      description={t('newProjectDescription')}
      closeLabel={t('close')}
      className={css.modal}
      footer={mode === 'remote' ? <>
        <Button variant="ghost" onClick={closeModal}>{t('cancel')}</Button>
        <Button disabled={submitting || loadingProjects || online.length === 0 || projects.remoteRoots.length === 0} onClick={submitRemote}>
          {t(submitting ? 'creating' : 'createProject')}
        </Button>
      </> : undefined}
    >
      <SegmentedControl
        id={tabsId}
        value={mode}
        options={locationOptions}
        onChange={(next) => { setMode(next); setFormError(undefined); setCreated(undefined) }}
        label={t('projectLocation')}
        disabled={submitting}
      />
      {mode === 'local'
        ? <div
            id={`${tabsId}-local-panel`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-local`}
            className={css.modePanel}
          >
            <p>{t('localDescription')}</p>
            <Button
              ref={localAnchor}
              variant="outline"
              onClick={() => { setLocalPickerOpen(value => !value) }}
            >{t('chooseLocal')}</Button>
            {renderFactorySlot('workspace.picker', {
              open: localPickerOpen,
              anchorRef: localAnchor,
              onPick: (workspaceId) => {
                setLocalPickerOpen(false)
                setModalOpen(false)
                void openLocalWorkspace(workspaceId)
              },
              onClose: () => { setLocalPickerOpen(false) },
            })}
          </div>
        : <div
            id={`${tabsId}-remote-panel`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-remote`}
            className={css.modePanel}
            aria-busy={loadingProjects || submitting || undefined}
          >
            {online.length === 0
              ? <div className={css.notice} role="status">{t('noOnlineHosts')}</div>
              : <>
                  <label className={css.field}>
                    <span>{t('remoteHost')}</span>
                    <select value={hostId} disabled={submitting} onChange={event => { setHostId(event.target.value) }}>
                      {online.map(host => <option key={host.id} value={host.id}>{host.label} · {host.hostname}</option>)}
                    </select>
                  </label>
                  <label className={css.field}>
                    <span>{t('remoteDirectory')}</span>
                    <Input
                      value={remotePath}
                      disabled={submitting}
                      list={`${tabsId}-roots`}
                      placeholder={projects.remoteRoots[0] ?? '/workspace/project'}
                      onChange={event => { setRemotePath(event.target.value) }}
                    />
                    <datalist id={`${tabsId}-roots`}>
                      {projects.remoteRoots.map(root => <option key={root} value={root} />)}
                    </datalist>
                    <small>{projects.remoteRoots.length === 0 ? t('remoteRootsUnavailable') : t('remoteRoots', { roots: projects.remoteRoots.join(', ') })}</small>
                  </label>
                  <label className={css.field}>
                    <span>{t('projectName')}</span>
                    <Input value={title} disabled={submitting} placeholder={t('projectNameOptional')} onChange={event => { setTitle(event.target.value) }} />
                  </label>
                </>}
            {formError !== undefined && <div className={css.error} role="alert">{formError}</div>}
            {created !== undefined && <div className={css.success} role="status">{created}</div>}
            {projects.projects.length > 0 && <p className={css.projectCount}>{t('remoteProjectCount', { count: projects.projects.length })}</p>}
          </div>}
    </Modal>
  </>
}
