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
import { dirname, join, posix } from 'node:path'
import type { RemoteFileEntry, RemoteFilesBackend, RemoteProjectView, RemoteReadFilePage } from 'dsh-mcp-workspace'
import { underRoot, type ResolvedConfig } from './config.ts'
import type { RemoteHub } from './hub.ts'
import type { RemoteProjectBrowserView } from './projectsApi.ts'
import { shellQuote } from './shell.ts'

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

/** Join a project-relative POSIX path and reject lexical escapes. */
function joinRemote(base: string, relative: string): string {
  if (relative.includes('\0')) throw new Error('project paths cannot contain NUL bytes')
  const root = posix.normalize(base)
  const target = posix.resolve(root, relative)
  if (target !== root && !target.startsWith(root === '/' ? '/' : `${root}/`)) {
    throw new Error(`path escapes remote project root: ${relative}`)
  }
  return target
}

function normalizeRemotePath(path: string): string {
  if (!path.startsWith('/')) throw new Error('remotePath must be absolute')
  if (/[\0\r\n]/u.test(path)) throw new Error('remotePath cannot contain NUL or newline characters')
  return posix.normalize(path)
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
    const normalizedPath = normalizeRemotePath(remotePath)
    if (this.config.remoteRoots.length === 0 || !underRoot(this.config.remoteRoots, normalizedPath)) {
      throw new Error(`remotePath must resolve under one of: ${this.config.remoteRoots.join(', ')}`)
    }
    if (this.data.projects.some(project => project.hostId === hostId && posix.normalize(project.remotePath) === normalizedPath)) {
      throw new Error(`a remote project for ${normalizedPath} on this host already exists`)
    }
    const record: RemoteProjectRecord = {
      id: randomUUID(),
      title: title ?? normalizedPath.split('/').filter(Boolean).pop() ?? normalizedPath,
      hostId, remotePath: normalizedPath,
      createdAt: new Date().toISOString(),
    }
    this.data = { version: 1, projects: [...this.data.projects, record] }
    this.save()
    this.log(`remote project created: ${record.id} ${host.label}:${record.remotePath}`)
    return record
  }

  /** Validate an online remote directory before persisting a browser-created project. */
  async createConnected(hostId: string, remotePath: string, title?: string): Promise<RemoteProjectBrowserView> {
    const host = this.hub.getHost(hostId)
    if (host === undefined) throw new Error(`unknown host ${hostId}`)
    if (host.state !== 'online') throw new Error(`host ${host.label} is ${host.state}`)
    const normalizedPath = normalizeRemotePath(remotePath)
    if (this.config.remoteRoots.length === 0 || !underRoot(this.config.remoteRoots, normalizedPath)) {
      throw new Error(`remotePath must resolve under one of: ${this.config.remoteRoots.join(', ')}`)
    }
    const checked = await this.hub.exec(
      hostId,
      `if [ -d ${shellQuote(normalizedPath)} ]; then cd ${shellQuote(normalizedPath)} && pwd -P; else exit 1; fi`,
    )
    const result = typeof checked === 'object' && checked !== null
      ? checked as { exitCode?: number | null; stdout?: string }
      : {}
    if (result.exitCode !== 0) throw new Error(`remote directory does not exist: ${normalizedPath}`)
    const canonicalPath = result.stdout?.replace(/\r?\n$/u, '')
    if (canonicalPath === undefined || !canonicalPath.startsWith('/') || !underRoot(this.config.remoteRoots, canonicalPath)) {
      throw new Error(`remote directory resolves outside the configured roots: ${normalizedPath}`)
    }
    if (this.hub.getHost(hostId)?.state !== 'online') throw new Error(`host ${host.label} disconnected during project creation`)
    const record = this.create(hostId, canonicalPath, title?.trim() || undefined)
    return this.browserView(record)
  }

  /** Browser projection of all persisted remote projects. */
  browserViews(): readonly RemoteProjectBrowserView[] {
    return this.data.projects.map(project => this.browserView(project))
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

  private browserView(record: RemoteProjectRecord): RemoteProjectBrowserView {
    return {
      ...record,
      connectionState: this.hub.getHost(record.hostId)?.state ?? 'offline',
    }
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
    const raw = (await hub.readFile(this.record.hostId, absolute, {
      maxBytes: READ_CHUNK,
      scope: this.record.remotePath,
    })) as { content?: string, bytes?: number, truncated?: boolean }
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
    const command = `find . -maxdepth ${String(depth)} -printf '%y %s %p\\n' 2>/dev/null | head -n ${String(limit + 1)}`
    const result = (await hub.exec(this.record.hostId, command, {
      cwd: absolute,
      scope: this.record.remotePath,
    })) as { stdout?: string, exitCode?: number | null }
    const lines = (result.stdout ?? '').split('\n').filter(line => line.length > 0)
    const truncated = lines.length > limit
    const projectPrefix = absolute === this.record.remotePath
      ? ''
      : absolute.slice(this.record.remotePath.length).replace(/^\/+/u, '')
    const entries: RemoteFileEntry[] = lines.slice(0, limit).map(line => {
      const kind = line.slice(0, 1)
      const space = line.indexOf(' ', 2)
      const size = Number(line.slice(2, space))
      const listedPath = line.slice(space + 1).replace(/^\.\/?/u, '')
      const relative = listedPath === ''
        ? projectPrefix || '.'
        : posix.join(projectPrefix, listedPath)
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