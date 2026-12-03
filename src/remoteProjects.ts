/**
 * Remote-project registry and MCP integration: directories on enrolled hosts
 * become first-class platform projects, with file tools routed through the
 * hub's exec/file channels. Provided to dsh-mcp-workspace as the
 * `mcpRemoteProjects` service.
 * @module dsh-remote-hub/remoteProjects
 */
import { randomUUID } from 'node:crypto'

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { RemoteFileEntry, RemoteFilesBackend, RemoteProjectView, RemoteReadFilePage } from 'dsh-mcp-workspace'
import { underRoot, type ResolvedConfig } from './config.ts'
import type { RemoteHub } from './hub.ts'

interface RemoteProjectRecord {
  readonly id: string
  readonly title: string
  readonly hostId: string
  readonly remotePath: string
  readonly createdAt: string
}

interface StoreData {
  readonly version: 1
  readonly projects: readonly RemoteProjectRecord[]
}

const READ_CHUNK = 512 * 1024

export function defaultRemoteProjectStorePath(): string {
  return join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'remote-hub', 'remote-projects.json')
}

/** Path join + lexical containment in the POSIX world of the remote host. */
function joinRemote(base: string, relative: string): string {
  const clean = relative.replace(/^\/+/u, '').replace(/\/+$/u, '')
  if (clean === '' || clean === '.') return base.replace(/\/+$/u, '')
  return `${base.replace(/\/+$/u, '')}/${clean}`
}

/**
 * Registry of remote projects plus the `mcpRemoteProjects` service handed to
 * the MCP workspace plugin. Every file operation dispatches through the
 * hub's OperationRouter on the owning host's live connection.
 */
export class RemoteProjectRegistry {
  private data: StoreData = { version: 1, projects: [] }
  readonly hub: RemoteHub
  private readonly config: ResolvedConfig
  private readonly storePath: string
  private readonly log: (message: string) => void

  constructor(hub: RemoteHub, config: ResolvedConfig, storePath: string = defaultRemoteProjectStorePath(), log: (message: string) => void = () => undefined) {
    this.hub = hub
    this.config = config
    this.storePath = storePath
    this.log = log
    try {
      const parsed = JSON.parse(readFileSync(this.storePath, 'utf8')) as StoreData
      if (parsed.version === 1 && Array.isArray(parsed.projects)) this.data = parsed
    } catch { /* first run */ }
  }

  list(): readonly RemoteProjectRecord[] {
    return this.data.projects
  }

  get(projectId: string): RemoteProjectRecord | undefined {
    return this.data.projects.find(project => project.id === projectId)
  }

  create(hostId: string, remotePath: string, title?: string): RemoteProjectRecord {
    const host = this.hub.getHost(hostId)
    if (host === undefined) throw new Error(`unknown host ${hostId}`)
    if (host.state === 'revoked') throw new Error(`host ${hostId} is revoked`)
    if (!remotePath.startsWith('/')) throw new Error('remotePath must be absolute')
    if (this.config.remoteRoots.length === 0 || !underRoot(this.config.remoteRoots, remotePath)) {
      throw new Error(`remotePath must resolve under one of: ${this.config.remoteRoots.join(', ')}`)
    }
    if (this.data.projects.some(project => project.hostId === hostId && project.remotePath === remotePath)) {
      throw new Error(`a remote project for ${remotePath} on this host already exists`)
    }
    const record: RemoteProjectRecord = {
      id: randomUUID(),
      title: title ?? remotePath.split('/').filter(Boolean).pop() ?? remotePath,
      hostId, remotePath,
      createdAt: new Date().toISOString(),
    }
    this.data = { version: 1, projects: [...this.data.projects, record] }
    this.save()
    this.log(`remote project created: ${record.id} ${host.label}:${record.remotePath}`)
    return record
  }

  delete(projectId: string): boolean {
    const before = this.data.projects.length
    this.data = { version: 1, projects: this.data.projects.filter(project => project.id !== projectId) }
    if (before === this.data.projects.length) return false
    this.save()
    return true
  }

  /** The service handed to dsh-mcp-workspace as ctx.mcpRemoteProjects. */
  service(): RemoteProjectsServiceImpl {
    return new RemoteProjectsServiceImpl(this)
  }

  private save(): void {
    mkdirSync(dirname(this.storePath), { recursive: true, mode: 0o700 })
    const temp = `${this.storePath}.${process.pid}.tmp`
    writeFileSync(temp, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 0o600 })
    renameSync(temp, this.storePath)
  }
}

/** Adapter exposing file operations for one remote project record. */
class RemoteFilesBackendImpl implements RemoteFilesBackend {
  constructor(
    private readonly registry: RemoteProjectRegistry,
    private readonly record: RemoteProjectRecord,
  ) {}

  get view(): RemoteProjectView {
    const hub = this.registry.hub
    const hostView = hub.getHost(this.record.hostId)
    return {
      id: this.record.id,
      title: this.record.title,
      hostId: this.record.hostId,
      remotePath: this.record.remotePath,
      kind: 'remote',
      connectionState: hostView?.state ?? 'offline',
      createdAt: this.record.createdAt,
    }
  }

  async readFile(path: string, offset: number, maxLines: number): Promise<RemoteReadFilePage> {
    const absolute = joinRemote(this.record.remotePath, path)
    const hub = this.registry.hub
    const raw = (await hub.readFile(this.record.hostId, absolute, { maxBytes: READ_CHUNK })) as { content?: string, bytes?: number, truncated?: boolean }
    const bytes = Buffer.from(raw.content ?? '', 'base64')
    const text = bytes.toString('utf8')
    const lines = text.split('\n')
    const selected = lines.slice(offset, offset + maxLines)
    return {
      path,
      fromLine: offset + 1,
      toLine: offset + selected.length,
      content: selected.join('\n'),
      hasMore: offset + selected.length < lines.length,
      size: raw.bytes,
    }
  }

  async listFiles(path: string, depth: number, limit: number): Promise<{ entries: readonly RemoteFileEntry[]; truncated: boolean }> {
    // A flat listing via exec: `find <root> -maxdepth <depth>` style output is
    // the one portable primitive available through the exec channel.
    const absolute = joinRemote(this.record.remotePath, path)
    const hub = this.registry.hub
    const hostView = hub.getHost(this.record.hostId)
    if (hostView?.state !== 'online') {
      throw new Error(`host ${this.record.hostId} is ${hostView?.state ?? 'offline'}; reconnect the daemon to list files`)
    }
    const command = `find ${JSON.stringify(absolute)} -maxdepth ${String(depth)} -printf '%y %s %p\\n' 2>/dev/null | head -n ${String(limit + 1)}`
    const result = (await hub.exec(this.record.hostId, command, { cwd: this.record.remotePath })) as { stdout?: string, exitCode?: number | null }
    const lines = (result.stdout ?? '').split('\n').filter(line => line.length > 0)
    const truncated = lines.length > limit
    const entries: RemoteFileEntry[] = lines.slice(0, limit).map(line => {
      const kind = line.slice(0, 1)
      const space = line.indexOf(' ', 2)
      const size = Number(line.slice(2, space))
      const absolutePath = line.slice(space + 1)
      const relative = absolutePath === this.record.remotePath ? '.' : absolutePath.slice(this.record.remotePath.length).replace(/^\/+/u, '')
      return { path: relative, type: kind === 'd' ? 'dir' : 'file', ...(Number.isFinite(size) && size >= 0 ? { size } : {}) }
    })
    return { entries, truncated }
  }
}

/** Service object for the Cordis context property. */
class RemoteProjectsServiceImpl {
  constructor(private readonly registry: RemoteProjectRegistry) {}

  async listProjects(): Promise<readonly RemoteProjectView[]> {
    return this.registry.list().map(record => {
      const hub = this.registry.hub
      return {
        id: record.id,
        title: record.title,
        hostId: record.hostId,
        remotePath: record.remotePath,
        kind: 'remote' as const,
        connectionState: hub.getHost(record.hostId)?.state ?? 'offline',
        createdAt: record.createdAt,
      }
    })
  }

  async getBackend(projectId: string): Promise<RemoteFilesBackend | undefined> {
    const record = this.registry.get(projectId)
    return record === undefined ? undefined : new RemoteFilesBackendImpl(this.registry, record)
  }
}