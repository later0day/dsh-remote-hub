import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  RemoteWorkspaceBindings,
  relativeToRemoteRoot,
  toRemotePath,
  type RemoteWorkspaceBinding,
} from '../src/workspaceBindings.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-remote-bindings-'))
  roots.push(root)
  return root
}

function binding(localPath: string): RemoteWorkspaceBinding {
  return {
    projectId: 'project-1',
    localPath,
    hostId: 'host-1',
    remotePath: '/workspace/app',
    title: 'App',
    createdAt: '2026-12-09T00:00:00.000Z',
  }
}

describe('remote workspace path translation', () => {
  it('maps relative, remote-absolute, and placeholder-local paths', () => {
    const localPath = join(temporaryRoot(), 'project-1')
    mkdirSync(join(localPath, 'src'), { recursive: true })
    const project = binding(localPath)

    expect(toRemotePath(project, 'src/index.ts')).toBe('/workspace/app/src/index.ts')
    expect(toRemotePath(project, '/workspace/app/README.md')).toBe('/workspace/app/README.md')
    expect(toRemotePath(project, join(localPath, 'src/index.ts'))).toBe('/workspace/app/src/index.ts')
    expect(relativeToRemoteRoot(project, '/workspace/app/src/index.ts')).toBe('src/index.ts')
  })

  it('rejects lexical, absolute, and local-symlink escapes', () => {
    const root = temporaryRoot()
    const localPath = join(root, 'project-1')
    const outside = join(root, 'outside')
    mkdirSync(localPath, { recursive: true })
    mkdirSync(outside)
    symlinkSync(outside, join(localPath, 'escape'))
    const project = binding(localPath)

    expect(() => toRemotePath(project, '../secrets')).toThrow(/escapes remote project root/u)
    expect(() => toRemotePath(project, '/etc/passwd')).toThrow(/escapes remote project root/u)
    expect(() => toRemotePath(project, join(localPath, 'escape/file'))).toThrow(/escapes remote project root/u)
    expect(() => toRemotePath(project, 'bad\0path')).toThrow(/NUL/u)
  })
})

describe('RemoteWorkspaceBindings', () => {
  it('persists and resolves metadata only beneath its configured root', () => {
    const root = temporaryRoot()
    const store = new RemoteWorkspaceBindings(join(root, 'bindings'))
    const created = store.ensure({
      projectId: 'project-1',
      hostId: 'host-1',
      remotePath: '/workspace/app',
      title: 'App',
      createdAt: '2026-12-09T00:00:00.000Z',
    })
    mkdirSync(join(created.localPath, 'src'), { recursive: true })

    expect(store.resolve(join(created.localPath, 'src'))).toEqual(created)
    expect(store.resolve(root)).toBeUndefined()
  })

  it('rejects project identifiers that could escape the placeholder root', () => {
    const store = new RemoteWorkspaceBindings(temporaryRoot())
    expect(() => store.ensure({
      projectId: '../escape', hostId: 'host-1', remotePath: '/workspace/app',
      title: 'App', createdAt: '2026-12-09T00:00:00.000Z',
    })).toThrow(/invalid remote project id/u)
  })
})
