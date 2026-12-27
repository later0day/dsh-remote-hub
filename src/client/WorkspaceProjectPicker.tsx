/** The native hero Workspace control's unified local and remote project menu. */
import {
  Button, IconFolderCloseRegular, IconGlobeOutlineRegular, IconPlusOutlineRegular,
  Input, Menu, Modal, StateDot, type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime, HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-host-directory-picker-auto/src/client/index.ts'
import type { CreateRemoteProjectRequest, RemoteProjectBrowserView, RemoteProjectsApiResponse } from '../projectsApi.ts'
import type { RemoteHostsSource } from './remoteHostsController.ts'
import { projectChoices, pickProject, type ProjectChoice } from './projectPickerModel.ts'
import css from './WorkspaceProjectPicker.module.css'

const ADD_LOCAL = '::remote-hub:add-local'
const ADD_REMOTE = '::remote-hub:add-remote'
const RETRY = '::remote-hub:retry'
const EMPTY_PROJECTS: RemoteProjectsApiResponse = { projects: [], remoteRoots: [] }

export interface WorkspaceProjectPickerInjected {
  readonly hooks: {
    readonly remoteHosts: RemoteHostsSource
    readonly directoryAvailable: HostObservable<boolean>
  }
  readonly listRemoteProjects: (signal?: AbortSignal) => Promise<RemoteProjectsApiResponse>
  readonly createRemoteProject: (input: CreateRemoteProjectRequest, signal?: AbortSignal) => Promise<RemoteProjectBrowserView>
  readonly createWorkspace: (path: string) => Promise<WorkspaceView>
}

type PickerProps = PropsRuntime<'conversation.hero.workspace'> & PropsRenderFactories
  & InjectFace<WorkspaceProjectPickerInjected> & PropsLocale<'remoteHosts'>

/** Keep native onPick ownership so changing projects also moves the composer's draft. */
export function WorkspaceProjectPicker({
  open, anchorRef, selectedId, onPick, onClose, t, renderFactorySlot,
  useWorkspaces, useRemoteHosts, useDirectoryAvailable,
  listRemoteProjects, createRemoteProject, createWorkspace,
}: PickerProps) {
  const workspaces = useWorkspaces(state => state)
  const hosts = useRemoteHosts(state => state)
  const directoryAvailable = useDirectoryAvailable(available => available)
  const workspaceKey = workspaces.items.map(workspace => workspace.workspaceId).sort().join('\0')
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [inventory, setInventory] = useState(EMPTY_PROJECTS)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [query, setQuery] = useState('')
  const [retry, setRetry] = useState(0)
  const [directoryOpen, setDirectoryOpen] = useState(false)
  const [remoteOpen, setRemoteOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hostId, setHostId] = useState('')
  const [path, setPath] = useState('')
  const [title, setTitle] = useState('')
  const adopting = useRef(false)
  const lifetime = useRef<AbortController | null>(null)
  const absentAnchor = useRef<HTMLElement>(null)
  const formId = useId()

  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => { controller.abort() }
  }, [])

  // Classify only after a current, successful metadata fetch. A failed fetch must not label a remote binding Local.
  useEffect(() => {
    if (!open) { setQuery(''); return }
    if (workspaces.phase !== 'ready') return
    const controller = new AbortController()
    setStatus('loading')
    void listRemoteProjects(controller.signal).then(next => {
      if (controller.signal.aborted) return
      setInventory(next)
      setLoadedKey(workspaceKey)
      setStatus('ready')
    }, () => {
      if (!controller.signal.aborted) setStatus('error')
    })
    return () => { controller.abort() }
  }, [open, retry, listRemoteProjects, workspaceKey, workspaces.phase])

  useEffect(() => {
    if (!directoryAvailable) setDirectoryOpen(false)
  }, [directoryAvailable])

  const onlineHosts = hosts.hosts.filter(host => host.state === 'online')
  const inventoryReady = status === 'ready' && loadedKey === workspaceKey && workspaces.phase === 'ready'
  const choices = useMemo(() => inventoryReady
    ? projectChoices(workspaces.items, inventory.projects, hosts.hosts, query)
    : [], [workspaces.items, inventory.projects, hosts.hosts, query, inventoryReady])

  const pick = useCallback((choice: ProjectChoice) => {
    if (adopting.current) return
    pickProject(choice, onPick)
  }, [onPick])

  async function adoptDirectory(selectedPath: string): Promise<void> {
    if (adopting.current) return
    adopting.current = true
    setBusy(true)
    setError(null)
    const signal = lifetime.current?.signal
    try {
      const workspace = await createWorkspace(selectedPath)
      if (signal?.aborted) return
      setDirectoryOpen(false)
      onPick(workspace.workspaceId)
    } catch {
      if (!signal?.aborted) {
        setDirectoryOpen(false)
        setError(t('localProjectOpenFailed'))
      }
    } finally {
      adopting.current = false
      if (!signal?.aborted) setBusy(false)
    }
  }

  async function submitRemote(): Promise<void> {
    if (adopting.current) return
    if (!onlineHosts.some(host => host.id === hostId)) { setError(t('hostRequired')); return }
    if (!path.startsWith('/')) { setError(t('absolutePathRequired')); return }
    adopting.current = true
    setBusy(true)
    setError(null)
    const signal = lifetime.current?.signal
    try {
      const project = await createRemoteProject({ hostId, remotePath: path, title: title.trim() || undefined }, signal)
      if (signal?.aborted) return
      setInventory(current => ({ ...current, projects: [...current.projects.filter(item => item.id !== project.id), project] }))
      setRemoteOpen(false)
      // The Host's existing remote-workspace guard selects Standard mode before mounting remote tools.
      onPick(project.workspaceId as WorkspaceView['workspaceId'])
    } catch {
      if (!signal?.aborted) setError(t('projectCreateFailed'))
    } finally {
      adopting.current = false
      if (!signal?.aborted) setBusy(false)
    }
  }

  function select(id: string): void {
    if (adopting.current || directoryOpen || remoteOpen) return
    if (id === RETRY) { setRetry(value => value + 1); return }
    if (id === ADD_LOCAL) {
      if (!directoryAvailable) return
      setError(null)
      setDirectoryOpen(true)
      onClose()
      return
    }
    if (id === ADD_REMOTE) {
      setError(null)
      setHostId(onlineHosts[0]?.id ?? '')
      setPath(inventory.remoteRoots[0] ?? '')
      setTitle('')
      setRemoteOpen(true)
      onClose()
      return
    }
    const choice = choices.find(item => item.workspaceId === id)
    if (choice !== undefined) pick(choice)
  }

  function entries(remote: boolean): MenuEntry[] {
    const group = choices.filter(choice => (choice.remote !== undefined) === remote)
    if (group.length === 0) return []
    return [
      { type: 'label', id: remote ? '::remote-label' : '::local-label', text: t(remote ? 'remoteProjects' : 'localProjects') },
      ...group.map(choice => ({
        id: choice.workspaceId,
        disabled: busy || (remote && choice.state !== 'online'),
        icon: remote ? <IconGlobeOutlineRegular size={18} /> : <IconFolderCloseRegular size={18} />,
        label: <span className={css.row} title={choice.path}>
          <span className={css.title}>{choice.title}</span>
          <span className={css.details}>
            {remote
              ? <><span className={css.host}>{choice.hostLabel}</span><StateDot size={6} state={choice.state === 'online' ? 'done' : choice.state === 'revoked' ? 'error' : 'idle'} /><span>{t(choice.state!)}</span></>
              : <span className={css.path}>{choice.path}</span>}
          </span>
        </span>,
      })),
    ]
  }

  const items: MenuEntry[] = status === 'error'
    ? [{ type: 'label', id: '::error', text: t('projectsLoadFailedShort') }, { id: RETRY, label: t('refresh') }]
    : !inventoryReady
      ? [{ type: 'label', id: '::loading', text: t('loadingProjects') }]
      : [...entries(false), ...entries(true)]
  const footer: MenuEntry[] = [
    ...(directoryAvailable ? [{ id: ADD_LOCAL, label: t('addLocalProject'), icon: <IconPlusOutlineRegular size={18} />, disabled: busy }] : []),
    { id: ADD_REMOTE, label: t('addRemoteProject'), icon: <IconGlobeOutlineRegular size={18} />, disabled: busy || !inventoryReady },
  ]

  return <>
    <Menu
      open={open && !directoryOpen && !remoteOpen && error === null}
      anchor={null}
      anchorRef={anchorRef ?? absentAnchor}
      items={items}
      footer={footer}
      listClassName={css.menu}
      maxVisibleRows={8}
      portal
      selectedId={selectedId}
      onSelect={select}
      onClose={onClose}
      search={{ label: t('searchProjects'), value: query, onChange: setQuery, emptyMessage: t('noMatchingProjects'), skipAutoFocusOnTouch: true }}
    />
    {renderFactorySlot('directory.browser', {
      open: directoryOpen, busy,
      onPicked: selectedPath => { void adoptDirectory(selectedPath) },
      onCancel: () => { if (!adopting.current) setDirectoryOpen(false) },
      onError: () => { setDirectoryOpen(false); setError(t('localProjectOpenFailed')) },
    })}
    <Modal open={remoteOpen} title={t('addRemoteProject')} description={t('remoteTabHint')} closeLabel={t('close')}
      className={css.createModal} onClose={() => { if (!adopting.current) { setRemoteOpen(false); setError(null) } }}>
      <form className={css.form} onSubmit={event => { event.preventDefault(); void submitRemote() }}>
        {onlineHosts.length === 0 ? <p className={css.hint}>{t('noOnlineHosts')}</p> : <>
          <label className={css.field} htmlFor={`${formId}-host`}><span>{t('remoteHost')}</span>
            <select id={`${formId}-host`} value={hostId} onChange={event => { setHostId(event.currentTarget.value) }} disabled={busy}>
              {onlineHosts.map(host => <option key={host.id} value={host.id}>{host.label}</option>)}
            </select>
          </label>
          <label className={css.field} htmlFor={`${formId}-path`}><span>{t('remoteDirectory')}</span>
            <Input id={`${formId}-path`} value={path} onChange={event => { setPath(event.currentTarget.value) }} disabled={busy} />
            <small className={css.hint}>{inventory.remoteRoots.length > 0 ? t('remoteRoots', { roots: inventory.remoteRoots.join(', ') }) : t('remoteRootsUnavailable')}</small>
          </label>
          <label className={css.field} htmlFor={`${formId}-title`}><span>{t('projectName')}</span>
            <Input id={`${formId}-title`} value={title} onChange={event => { setTitle(event.currentTarget.value) }} placeholder={t('projectNameOptional')} disabled={busy} />
          </label>
        </>}
        {error !== null && <p className={css.error} role="alert">{error}</p>}
        <div className={css.actions}>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => { setRemoteOpen(false); setError(null) }}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" disabled={busy || onlineHosts.length === 0 || inventory.remoteRoots.length === 0}>{busy ? t('creating') : t('createProject')}</Button>
        </div>
      </form>
    </Modal>
    <Modal open={error !== null && !remoteOpen} title={t('localProjectOpenFailed')} closeLabel={t('close')}
      onClose={() => { setError(null); onClose() }}>
      <p role="alert">{error}</p>
      <Button onClick={() => { setError(null); onClose() }}>{t('close')}</Button>
    </Modal>
  </>
}
