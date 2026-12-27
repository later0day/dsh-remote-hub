import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ResolvedConfig } from '../src/config.ts'
import type { RemoteHub } from '../src/hub.ts'
import { RemoteProjectRegistry } from '../src/remoteProjects.ts'
import { mountRemoteProjectLifecycle } from '../src/remoteProjectLifecycle.ts'
import type { HostView } from '../src/types.ts'
import { RemoteWorkspaceBindings } from '../src/workspaceBindings.ts'

const CONFIG: ResolvedConfig = {
  routePath: '/remote/v1', enrollmentTtlSeconds: 600, helloTimeoutSeconds: 10,
  heartbeatIntervalSeconds: 15, leaseSeconds: 60, maxPayloadBytes: 1024 * 1024,
  remoteRoots: ['/workspace'], execTimeoutSeconds: 90, distributionPath: '/remote',
  browserPollSeconds: { get: () => 15 },
  browserRequestTimeoutSeconds: { get: () => 10 },
}

const ONLINE_HOST: HostView = {
  id: 'host-1', label: 'Build host', state: 'online', generation: 3,
  createdAt: '2026-12-04T00:00:00.000Z', updatedAt: '2026-12-04T00:01:00.000Z',
  connectedAt: '2026-12-04T00:01:00.000Z', lastHeartbeatAt: '2026-12-04T00:01:30.000Z',
  remoteAddress: '127.0.0.1', bootId: 'boot-1', daemonVersion: '0.1.0',
  os: 'linux', arch: 'x64', hostname: 'builder', capabilities: ['exec-v1'],
}

const roots: string[] = []
const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture(host: HostView | null = ONLINE_HOST, exitCode = 0, canonicalPath = '/workspace/app') {
  const root = mkdtempSync(join(tmpdir(), 'dsh-remote-projects-'))
  roots.push(root)
  const storePath = join(root, 'projects.json')
  const getHost = vi.fn(() => host ?? undefined)
  const exec = vi.fn(async () => ({ exitCode, stdout: `${canonicalPath}\n`, stderr: '' }))
  const readFile = vi.fn(async () => ({ content: Buffer.from('safe').toString('base64'), bytes: 4, truncated: false }))
  const hub = { getHost, exec, readFile } as unknown as RemoteHub
  const workspaceByPath = new Map<string, { id: string; defaultEnvironmentId: string }>()
  const ctx = new Context()
  const observerErrors: unknown[] = []
  let nextWorkspace = 0
  const workspaces = {
    list: vi.fn(() => [...workspaceByPath.values()]),
    environments: {
      get: vi.fn((id: string) => [...workspaceByPath.values()].find(workspace => workspace.defaultEnvironmentId === id)),
      mainDirectory: vi.fn((id: string) => {
        const entry = [...workspaceByPath].find(([, workspace]) => workspace.defaultEnvironmentId === id)
        if (entry === undefined) throw new Error('Workspace.path no longer has an environment')
        return entry[0]
      }),
    },
    resolveByPath: vi.fn(async (path: string) => workspaceByPath.get(path)),
    create: vi.fn(async (path: string) => {
      const workspace = { id: `workspace-${String(++nextWorkspace)}`, defaultEnvironmentId: `environment-${String(nextWorkspace)}` }
      workspaceByPath.set(path, workspace)
      return workspace
    }),
    delete: vi.fn(async (id: string) => {
      const entry = [...workspaceByPath].find(([, workspace]) => workspace.id === id)
      if (entry === undefined) return false
      workspaceByPath.delete(entry[0])
      // The public notification is synchronous and post-durability. The Host
      // contains observer failures instead of retroactively rejecting deletion.
      try { ctx.emit('domain/changed', { domain: 'workspace', table: 'workspaces', key: id, operation: 'deleted' }) }
      catch (error) { observerErrors.push(error) }
      return true
    }),
  }
  const bindings = new RemoteWorkspaceBindings(join(root, 'bindings'))
  const registry = new RemoteProjectRegistry(
    hub,
    CONFIG,
    workspaces,
    storePath,
    () => undefined,
    bindings,
  )
  const restart = () => new RemoteProjectRegistry(hub, CONFIG, workspaces, storePath, () => undefined, bindings)
  const mount = () => {
    const dispose = mountRemoteProjectLifecycle(ctx, registry)
    disposers.push(dispose)
    return dispose
  }
  return { registry, storePath, getHost, exec, readFile, workspaces, bindings, restart, mount, ctx, observerErrors, root }
}

describe('RemoteProjectRegistry browser creation', () => {
  it('checks the connected directory, persists it, and projects live state', async () => {
    const { registry, storePath, exec } = fixture(ONLINE_HOST, 0, "/workspace/O'Reilly")
    const project = await registry.createConnected('host-1', "/workspace/O'Reilly", ' Docs ')

    expect(exec).toHaveBeenCalledWith(
      'host-1',
      expect.stringContaining("-- '/workspace/O'\\''Reilly' '/workspace'"),
    )
    expect(project).toMatchObject({
      title: 'Docs', hostId: 'host-1', remotePath: "/workspace/O'Reilly",
      workspaceId: 'workspace-1', connectionState: 'online',
    })
    expect(JSON.parse(readFileSync(storePath, 'utf8')).projects).toHaveLength(1)
    expect(project).not.toHaveProperty('defaultEnvironmentId')
    expect(await registry.browserViews()).toEqual([project])
  })

  it('creates the private binding before Alpha.2 resolves its directory through realpath', async () => {
    const { registry, workspaces, bindings } = fixture()
    const resolve = workspaces.resolveByPath.getMockImplementation()!
    workspaces.resolveByPath.mockImplementation(async path => await resolve(realpathSync(path)))

    const project = await registry.createConnected('host-1', '/workspace/app')

    expect(existsSync(bindings.pathFor(project.id))).toBe(true)
    expect(await registry.browserViews()).toEqual([project])
  })

  it('rejects unknown, offline, out-of-root, and missing directories', async () => {
    await expect(fixture(null).registry.createConnected('missing', '/workspace/app')).rejects.toThrow(/unknown host/u)
    await expect(fixture({ ...ONLINE_HOST, state: 'offline' }).registry.createConnected('host-1', '/workspace/app')).rejects.toThrow(/is offline/u)
    await expect(fixture().registry.createConnected('host-1', '/other/app')).rejects.toThrow(/under one of/u)
    await expect(fixture().registry.createConnected('host-1', '/workspace/../etc')).rejects.toThrow(/under one of/u)
    await expect(fixture(ONLINE_HOST, 1).registry.createConnected('host-1', '/workspace/missing')).rejects.toThrow(/does not exist/u)
  })

  it('rejects a disconnect during validation and normalized duplicate persistence', async () => {
    const disconnected = fixture()
    disconnected.getHost
      .mockReturnValueOnce(ONLINE_HOST)
      .mockReturnValueOnce({ ...ONLINE_HOST, state: 'offline' })
    await expect(disconnected.registry.createConnected('host-1', '/workspace/app')).rejects.toThrow(/disconnected/u)

    const duplicate = fixture()
    await duplicate.registry.createConnected('host-1', '/workspace/app')
    await expect(duplicate.registry.createConnected('host-1', '/workspace/./app/')).rejects.toThrow(/already exists/u)
  })

  it('accepts a canonical path beneath a symlinked configured root', async () => {
    const { registry } = fixture(ONLINE_HOST, 0, '/srv/workspace/app')

    await expect(registry.createConnected('host-1', '/workspace/app'))
      .resolves.toMatchObject({ remotePath: '/srv/workspace/app' })
  })

  it('rejects directories whose canonical path escapes the configured roots', async () => {
    await expect(
      fixture(ONLINE_HOST, 73, '/etc').registry.createConnected('host-1', '/workspace/link'),
    ).rejects.toThrow(/outside the configured roots/u)
  })

  it('rolls back its placeholder and record when native Workspace creation fails', async () => {
    const { registry, storePath, workspaces } = fixture()
    workspaces.create.mockRejectedValueOnce(new Error('Workspace creation failed'))

    await expect(registry.create('host-1', '/workspace/app')).rejects.toThrow(/Workspace creation failed/u)

    expect(registry.list()).toEqual([])
    expect(existsSync(storePath)).toBe(false)
    expect(existsSync(String(workspaces.create.mock.calls[0]?.[0]))).toBe(false)
  })

  it('rolls back its native Workspace when project persistence fails', async () => {
    const { registry, storePath, workspaces, bindings } = fixture()
    mkdirSync(storePath)

    await expect(registry.create('host-1', '/workspace/app')).rejects.toThrow()

    const localPath = String(workspaces.create.mock.calls[0]?.[0])
    expect(registry.list()).toEqual([])
    expect(workspaces.delete).toHaveBeenCalledWith('workspace-1')
    expect(existsSync(localPath)).toBe(false)
    expect(bindings.resolve(localPath)).toBeUndefined()
  })

  it('removes the native Workspace and makes old Session cwd bindings fail closed', async () => {
    const { registry, workspaces, bindings } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const localPath = bindings.pathFor(project.id)

    expect(registry.bindingForCwd(localPath)?.projectId).toBe(project.id)
    await expect(registry.delete(project.id)).resolves.toBe(true)

    expect(workspaces.delete).toHaveBeenCalledWith(project.workspaceId)
    expect(existsSync(localPath)).toBe(false)
    expect(registry.bindingForCwd(localPath)).toBeUndefined()
    expect(registry.get(project.id)).toBeUndefined()
  })

  it('does not recreate a remote project after native Workspace removal and repeated list reads', async () => {
    const { registry, workspaces, bindings, mount } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const localPath = bindings.pathFor(project.id)

    mount()
    await workspaces.delete(project.workspaceId)

    expect(await registry.browserViews()).toEqual([])
    expect(await registry.service().listProjects()).toEqual([])
    expect(await registry.service().getBackend(project.id)).toBeUndefined()
    expect(registry.bindingForCwd(localPath)).toBeUndefined()
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })

  it('does not restore a removed native Workspace when the plugin restarts before the next list read', async () => {
    const { registry, workspaces, restart } = fixture()
    const project = await registry.create('host-1', '/workspace/app')

    await workspaces.delete(project.workspaceId)
    const restored = restart()

    expect(await restored.browserViews()).toEqual([])
    expect(restored.get(project.id)).toBeUndefined()
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })

  it('deletes a native Workspace even when its placeholder was removed externally', async () => {
    const { registry, workspaces, bindings } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const localPath = bindings.pathFor(project.id)
    rmSync(localPath, { recursive: true, force: true })
    workspaces.resolveByPath.mockClear()
    workspaces.resolveByPath.mockImplementation(async path => { realpathSync(path); return undefined })

    await expect(registry.delete(project.id)).resolves.toBe(true)

    expect(workspaces.resolveByPath).not.toHaveBeenCalled()
    expect(workspaces.delete).toHaveBeenCalledWith(project.workspaceId)
  })

  it('keeps the project active when native Workspace cleanup fails', async () => {
    const { registry, workspaces, bindings } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const localPath = bindings.pathFor(project.id)
    workspaces.delete.mockResolvedValueOnce(false)

    await expect(registry.delete(project.id)).rejects.toThrow(/could not be deleted/u)

    expect(registry.get(project.id)?.id).toBe(project.id)
    expect(registry.bindingForCwd(localPath)?.projectId).toBe(project.id)
    expect(existsSync(localPath)).toBe(true)
  })

  it('rematerializes an active project when deletion persistence fails', async () => {
    const { registry, storePath, workspaces, bindings } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const localPath = bindings.pathFor(project.id)
    rmSync(storePath)
    mkdirSync(storePath)

    await expect(registry.delete(project.id)).rejects.toThrow()

    expect(registry.get(project.id)?.id).toBe(project.id)
    expect(bindings.resolve(localPath)?.projectId).toBe(project.id)
    expect(workspaces.delete).not.toHaveBeenCalled()
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })
})

describe('committed native Workspace removal', () => {
  it('immediately removes only its remote registration without reading the deleted environment or touching project files', async () => {
    const { registry, storePath, workspaces, bindings, mount, exec, readFile, root, observerErrors } = fixture()
    const removed = await registry.create('host-1', '/workspace/app')
    const retained = await registry.create('host-1', '/workspace/other')
    const localPath = join(root, 'ordinary-local-project')
    mkdirSync(localPath)
    const file = join(localPath, 'keep.txt')
    writeFileSync(file, 'local files stay')
    const local = await workspaces.create(localPath)
    mount()
    workspaces.environments.mainDirectory.mockClear()

    await workspaces.delete(removed.workspaceId)

    expect(registry.list().map(project => project.id)).toEqual([retained.id])
    expect(registry.bindingForCwd(bindings.pathFor(removed.id))).toBeUndefined()
    expect(JSON.parse(readFileSync(storePath, 'utf8')).projects.map((project: { id: string }) => project.id)).toEqual([retained.id])
    expect(workspaces.environments.mainDirectory).not.toHaveBeenCalled()
    expect(workspaces.list().some(workspace => workspace.id === local.id)).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('local files stay')
    expect(exec).not.toHaveBeenCalled()
    expect(readFile).not.toHaveBeenCalled()
    expect(observerErrors).toEqual([])
  })

  it('leaves a project selectable when native deletion fails before commit', async () => {
    const { registry, workspaces, mount } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    mount()
    workspaces.delete.mockResolvedValueOnce(false)

    await expect(workspaces.delete(project.workspaceId)).resolves.toBe(false)

    expect(await registry.browserViews()).toEqual([project])
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })

  it('ignores other domains, tables, missing keys, and non-delete changes', async () => {
    const { registry, ctx, mount } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    mount()
    for (const change of [
      { domain: 'other', table: 'workspaces', key: project.workspaceId, operation: 'deleted' as const },
      { domain: 'workspace', table: 'environments', key: project.workspaceId, operation: 'deleted' as const },
      { domain: 'workspace', table: '', key: '', operation: 'put' as const, value: {} },
      { domain: 'workspace', table: 'workspaces', key: project.workspaceId, operation: 'put' as const, value: {} },
      { domain: 'workspace', table: 'workspaces', key: 'unrelated-local-workspace', operation: 'deleted' as const },
    ]) ctx.emit('domain/changed', change)

    expect(await registry.browserViews()).toEqual([project])
  })

  it('does not publish an in-flight stale list view after committed deletion', async () => {
    const { registry, workspaces, mount } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const stale = workspaces.list()[0]!
    let resolve!: (value: typeof stale) => void
    workspaces.resolveByPath.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    mount()
    const pending = registry.browserViews()

    await workspaces.delete(project.workspaceId)
    resolve(stale)

    expect(await pending).toEqual([])
    expect(await registry.browserViews()).toEqual([])
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })

  it('settles an in-flight realpath read when committed deletion removes its binding', async () => {
    const { registry, workspaces, mount } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    let reject!: (error: Error & { code: string }) => void
    workspaces.resolveByPath.mockImplementationOnce(() => new Promise((_done, fail) => { reject = fail }))
    mount()
    const pending = registry.browserViews()

    await workspaces.delete(project.workspaceId)
    reject(Object.assign(new Error('binding removed during realpath'), { code: 'ENOENT' }))

    expect(await pending).toEqual([])
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })

  it('does not mistake a pre-commit missing projection for a successful deletion', async () => {
    const { registry, workspaces, restart, mount, storePath } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    mount()
    workspaces.resolveByPath.mockResolvedValueOnce(undefined)

    expect(await registry.browserViews()).toEqual([])
    expect(registry.get(project.id)).toBeDefined()
    expect(JSON.parse(readFileSync(storePath, 'utf8')).projects).toHaveLength(1)
    // A plugin reload while the native write is pending also retains the record:
    // its environment still exists until removal has committed.
    workspaces.list.mockReturnValueOnce([])
    const restored = restart()
    expect(restored.get(project.id)).toBeDefined()
    expect(await restored.browserViews()).toEqual([project])
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })

  it('preserves MCP deletion without recursive Workspace writes or resurrection', async () => {
    const { registry, workspaces, mount, observerErrors, restart } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    mount()

    await expect(registry.service().deleteProject(project.id)).resolves.toBe(true)

    expect(workspaces.delete).toHaveBeenCalledExactlyOnceWith(project.workspaceId)
    expect(observerErrors).toEqual([])
    expect(await registry.browserViews()).toEqual([])
    expect(await restart().browserViews()).toEqual([])
  })

  it('does not restore a committed MCP deletion when placeholder cleanup fails', async () => {
    const { registry, workspaces, bindings, mount, restart } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const localPath = bindings.pathFor(project.id)
    mount()
    vi.spyOn(bindings, 'remove').mockImplementationOnce(() => { throw new Error('placeholder cleanup denied') })

    await expect(registry.delete(project.id)).rejects.toThrow('placeholder cleanup denied')

    expect(workspaces.delete).toHaveBeenCalledExactlyOnceWith(project.workspaceId)
    expect(registry.get(project.id)).toBeUndefined()
    expect(registry.bindingForCwd(localPath)).toBeUndefined()
    expect(registry.ownsLocalWorkspacePath(localPath)).toBe(true)
    expect(await restart().browserViews()).toEqual([])
  })

  it('migrates an existing version 1 record before a sidebar deletion without fetching browser metadata', async () => {
    const { registry, storePath, workspaces, restart, ctx } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const legacy = JSON.parse(readFileSync(storePath, 'utf8'))
    delete legacy.projects[0].workspaceId
    writeFileSync(storePath, JSON.stringify(legacy))
    const restored = restart()
    disposers.push(mountRemoteProjectLifecycle(ctx, restored))

    await workspaces.delete(project.workspaceId)

    expect(restored.get(project.id)).toBeUndefined()
    expect(await restart().browserViews()).toEqual([])
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })

  it('still materializes a legacy unbound registration once, then remembers its Workspace identity', async () => {
    const { registry, storePath, workspaces, restart } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const legacy = JSON.parse(readFileSync(storePath, 'utf8'))
    delete legacy.projects[0].workspaceId
    writeFileSync(storePath, JSON.stringify(legacy))
    await workspaces.delete(project.workspaceId)
    const restored = restart()
    const view = (await restored.browserViews())[0]!

    expect(view.id).toBe(project.id)
    expect(view.workspaceId).not.toBe(project.workspaceId)
    expect(JSON.parse(readFileSync(storePath, 'utf8')).projects[0].workspaceId).toBe(view.workspaceId)
    await workspaces.delete(view.workspaceId)
    expect(await restart().browserViews()).toEqual([])
    expect(workspaces.create).toHaveBeenCalledTimes(2)
  })

  it('fails closed after a notification save failure and recovers on restart without recreating the Workspace', async () => {
    const { registry, storePath, workspaces, bindings, mount, observerErrors, restart } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const saved = readFileSync(storePath)
    mount()
    rmSync(storePath)
    mkdirSync(storePath)

    await expect(workspaces.delete(project.workspaceId)).resolves.toBe(true)

    expect(observerErrors).toHaveLength(1)
    expect(registry.get(project.id)).toBeUndefined()
    expect(registry.bindingForCwd(bindings.pathFor(project.id))).toBeUndefined()
    expect(await registry.browserViews()).toEqual([])
    rmSync(storePath, { recursive: true })
    writeFileSync(storePath, saved)
    expect(await restart().browserViews()).toEqual([])
    expect(JSON.parse(readFileSync(storePath, 'utf8')).projects).toEqual([])
    expect(workspaces.create).toHaveBeenCalledTimes(1)
  })

  it('detaches the domain listener when the plugin is unloaded', () => {
    const { ctx } = fixture()
    const workspaceDeleted = vi.fn()
    const dispose = mountRemoteProjectLifecycle(ctx, { workspaceDeleted })
    const change = { domain: 'workspace', table: 'workspaces', key: 'workspace-1', operation: 'deleted' as const }
    ctx.emit('domain/changed', change)
    dispose()
    ctx.emit('domain/changed', change)

    expect(workspaceDeleted).toHaveBeenCalledExactlyOnceWith('workspace-1')
  })
})

describe('remote project file backend', () => {
  it('continues byte-paged reads instead of silently returning a truncated file', async () => {
    const { registry, readFile } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const backend = await registry.service().getBackend(project.id)
    readFile
      .mockResolvedValueOnce({ content: Buffer.from('first\n').toString('base64'), bytes: 6, truncated: true })
      .mockResolvedValueOnce({ content: Buffer.from('second\n').toString('base64'), bytes: 7, truncated: false })

    await expect(backend?.readFile('notes.txt', 0, 10)).resolves.toMatchObject({
      content: 'first\nsecond\n', size: 13, hasMore: false,
    })
    expect(readFile).toHaveBeenNthCalledWith(2, 'host-1', '/workspace/app/notes.txt', {
      offset: 6, maxBytes: 512 * 1024, scope: '/workspace/app',
    })
  })

  it('rejects binary and invalid UTF-8 remote files', async () => {
    const { registry, readFile } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const backend = await registry.service().getBackend(project.id)
    readFile.mockResolvedValueOnce({ content: Buffer.from([0, 1]).toString('base64'), bytes: 2, truncated: false })
    await expect(backend?.readFile('binary.dat', 0, 10)).rejects.toThrow(/looks binary/u)

    readFile.mockResolvedValueOnce({ content: Buffer.from([0xff]).toString('base64'), bytes: 1, truncated: false })
    await expect(backend?.readFile('invalid.txt', 0, 10)).rejects.toThrow(/not valid UTF-8/u)
  })

  it('rejects relative and absolute paths that escape the project root', async () => {
    const { registry, readFile, exec } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const backend = await registry.service().getBackend(project.id)

    await expect(backend?.readFile('../../etc/passwd', 0, 10)).rejects.toThrow(/escapes remote project root/u)
    await expect(backend?.listFiles('/etc', 1, 10)).rejects.toThrow(/escapes remote project root/u)
    expect(readFile).not.toHaveBeenCalled()
    expect(exec).not.toHaveBeenCalled()
  })

  it('keeps list paths out of the shell command and scopes the working directory', async () => {
    const { registry, exec } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const backend = await registry.service().getBackend(project.id)
    exec.mockResolvedValueOnce({ exitCode: 0, stdout: '[]', stderr: '' })

    await backend?.listFiles("$(touch /tmp/pwn)'quoted", 2, 10)

    expect(exec).toHaveBeenCalledWith(
      'host-1',
      expect.stringContaining('node -e'),
      {
        cwd: "/workspace/app/$(touch /tmp/pwn)'quoted",
        scope: '/workspace/app',
      },
    )
  })
})
