import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RemoteHub } from '../src/hub.ts'
import { RemoteAgentBackend } from '../src/remoteAgentBackend.ts'
import type { RemoteWorkspaceBinding } from '../src/workspaceBindings.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'dsh-remote-agent-backend-'))
  roots.push(root)
  const binding: RemoteWorkspaceBinding = {
    projectId: 'project-1', localPath: '/placeholder/project-1',
    hostId: 'host-1', remotePath: root, title: 'App',
    createdAt: '2026-12-09T00:00:00.000Z',
  }
  const exec = vi.fn(async (_hostId: string, command: string, options: { cwd?: string }) => {
    const result = spawnSync('/bin/sh', ['-c', command], {
      cwd: options.cwd,
      encoding: 'utf8',
    })
    return {
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.status,
      signal: result.signal,
      truncated: false,
    }
  })
  const writeFile = vi.fn(async (_hostId: string, path: string, content: Buffer) => {
    writeFileSync(path, content)
    return { committed: true }
  })
  const hub = { exec, writeFile } as unknown as RemoteHub
  return { root, backend: new RemoteAgentBackend(hub, binding), exec, writeFile }
}

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

describe('RemoteAgentBackend execution results', () => {
  it('preserves daemon deadline classification', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-remote-agent-timeout-'))
    roots.push(root)
    const hub = {
      exec: vi.fn(async () => ({ stdout: '', stderr: '', exitCode: null, signal: 'SIGINT', timedOut: true })),
    } as unknown as RemoteHub
    const backend = new RemoteAgentBackend(hub, {
      projectId: 'project-1', localPath: '/placeholder/project-1', hostId: 'host-1',
      remotePath: root, title: 'App', createdAt: '2026-12-09T00:00:00.000Z',
    })

    await expect(backend.run('sleep 60', { cwd: root, timeoutMs: 10, maxBytes: 1024 }))
      .resolves.toMatchObject({ timedOut: true, signal: 'SIGINT' })
  })
})

describe('RemoteAgentBackend conditional writes', () => {
  it('commits staged content only when the expected content still matches', async () => {
    const { root, backend, writeFile } = fixture()
    const target = join(root, 'note.txt')
    writeFileSync(target, 'old\n')

    await backend.writeText(target, 'new\n', { kind: 'sha256', value: sha256('old\n') })

    expect(readFileSync(target, 'utf8')).toBe('new\n')
    expect(writeFile.mock.calls[0]?.[1]).toMatch(/\.dsh-write-.*\.tmp$/u)
  })

  it('preserves a concurrently changed file and removes its staged temporary file', async () => {
    const { root, backend } = fixture()
    const target = join(root, 'note.txt')
    writeFileSync(target, 'changed\n')

    await expect(backend.writeText(
      target,
      'replacement\n',
      { kind: 'sha256', value: sha256('old\n') },
    )).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })

    expect(readFileSync(target, 'utf8')).toBe('changed\n')
    expect(readdirSync(root)).toEqual(['note.txt'])
  })

  it('creates a new file only while its target is absent', async () => {
    const { root, backend } = fixture()
    const target = join(root, 'created.txt')

    await backend.writeText(target, 'created\n', { kind: 'absent' })
    await expect(backend.writeText(target, 'overwrite\n', { kind: 'absent' }))
      .rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })

    expect(readFileSync(target, 'utf8')).toBe('created\n')
  })
})
