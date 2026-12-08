import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ResolvedConfig } from '../src/config.ts'
import type { RemoteHub } from '../src/hub.ts'
import { RemoteProjectRegistry } from '../src/remoteProjects.ts'
import type { HostView } from '../src/types.ts'

const CONFIG: ResolvedConfig = {
  routePath: '/remote/v1', enrollmentTtlSeconds: 600, helloTimeoutSeconds: 10,
  heartbeatIntervalSeconds: 15, leaseSeconds: 60, maxPayloadBytes: 1024 * 1024,
  remoteRoots: ['/workspace'], execTimeoutSeconds: 90,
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
  return { registry: new RemoteProjectRegistry(hub, CONFIG, storePath), storePath, getHost, exec, readFile }
}

describe('RemoteProjectRegistry browser creation', () => {
  it('checks the connected directory, persists it, and projects live state', async () => {
    const { registry, storePath, exec } = fixture(ONLINE_HOST, 0, "/workspace/O'Reilly")
    const project = await registry.createConnected('host-1', "/workspace/O'Reilly", ' Docs ')

    expect(exec).toHaveBeenCalledWith(
      'host-1',
      "if [ -d '/workspace/O'\\''Reilly' ]; then cd '/workspace/O'\\''Reilly' && pwd -P; else exit 1; fi",
    )
    expect(project).toMatchObject({
      title: 'Docs', hostId: 'host-1', remotePath: "/workspace/O'Reilly", connectionState: 'online',
    })
    expect(JSON.parse(readFileSync(storePath, 'utf8')).projects).toHaveLength(1)
    expect(registry.browserViews()).toEqual([project])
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

  it('rejects directories whose canonical path escapes the configured roots', async () => {
    await expect(
      fixture(ONLINE_HOST, 0, '/etc').registry.createConnected('host-1', '/workspace/link'),
    ).rejects.toThrow(/outside the configured roots/u)
  })
})

describe('remote project file backend', () => {
  it('rejects relative and absolute paths that escape the project root', async () => {
    const { registry, readFile, exec } = fixture()
    const project = registry.create('host-1', '/workspace/app')
    const backend = await registry.service().getBackend(project.id)

    await expect(backend?.readFile('../../etc/passwd', 0, 10)).rejects.toThrow(/escapes remote project root/u)
    await expect(backend?.listFiles('/etc', 1, 10)).rejects.toThrow(/escapes remote project root/u)
    expect(readFile).not.toHaveBeenCalled()
    expect(exec).not.toHaveBeenCalled()
  })

  it('keeps list paths out of the shell command and scopes the working directory', async () => {
    const { registry, exec } = fixture()
    const project = registry.create('host-1', '/workspace/app')
    const backend = await registry.service().getBackend(project.id)

    await backend?.listFiles("$(touch /tmp/pwn)'quoted", 2, 10)

    expect(exec).toHaveBeenCalledWith(
      'host-1',
      "find . -maxdepth 2 -printf '%y %s %p\\n' 2>/dev/null | head -n 11",
      {
        cwd: "/workspace/app/$(touch /tmp/pwn)'quoted",
        scope: '/workspace/app',
      },
    )
  })
})
