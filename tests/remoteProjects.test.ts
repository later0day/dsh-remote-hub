import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ResolvedConfig } from '../src/config.ts'
import type { RemoteHub } from '../src/hub.ts'
import { RemoteProjectRegistry } from '../src/remoteProjects.ts'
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
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function fixture(host: HostView | null = ONLINE_HOST, exitCode = 0, canonicalPath = '/workspace/app') {
  const root = mkdtempSync(join(tmpdir(), 'dsh-remote-projects-'))
  roots.push(root)
  const storePath = join(root, 'projects.json')
  const getHost = vi.fn(() => host ?? undefined)
  const exec = vi.fn(async () => ({ exitCode, stdout: `${canonicalPath}\n`, stderr: '' }))
  const readFile = vi.fn(async () => ({ content: Buffer.from('safe').toString('base64'), bytes: 4, truncated: false }))
  const hub = { getHost, exec, readFile } as unknown as RemoteHub
  const workspaceByPath = new Map<string, { id: string }>()
  const workspaces = {
    resolveByPath: vi.fn(async (path: string) => workspaceByPath.get(path)),
    create: vi.fn(async (path: string) => {
      const workspace = { id: `workspace-${String(workspaceByPath.size + 1)}` }
      workspaceByPath.set(path, workspace)
      return workspace
    }),
    delete: vi.fn(async (id: string) => {
      const entry = [...workspaceByPath].find(([, workspace]) => workspace.id === id)
      if (entry === undefined) return false
      workspaceByPath.delete(entry[0])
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
  return { registry, storePath, getHost, exec, readFile, workspaces, bindings }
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

  it('deletes a native Workspace even when its placeholder was removed externally', async () => {
    const { registry, workspaces, bindings } = fixture()
    const project = await registry.create('host-1', '/workspace/app')
    const localPath = bindings.pathFor(project.id)
    rmSync(localPath, { recursive: true, force: true })

    await expect(registry.delete(project.id)).resolves.toBe(true)

    expect(workspaces.resolveByPath).toHaveBeenCalledWith(localPath)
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
