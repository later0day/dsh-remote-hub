/**
 * Remote-project registry and MCP integration: directories on enrolled hosts
 * become first-class platform projects, with file tools routed through the
 * hub's exec/file channels. Provided to dsh-mcp-workspace as the
 * `mcpRemoteProjects` service.
 * @module dsh-remote-hub/remoteProjects
 */
import { randomUUID } from 'node:crypto'

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import type { RemoteFileEntry, RemoteFilesBackend, RemoteProjectView, RemoteReadFilePage } from 'dsh-mcp-workspace'
import { underRoot, type ResolvedConfig } from './config.ts'
import type { RemoteHub } from './hub.ts'
import type { RemoteProjectBrowserView } from './projectsApi.ts'
import { shellQuote } from './shell.ts'
import { RemoteWorkspaceBindings, type RemoteWorkspaceBinding } from './workspaceBindings.ts'

export interface WorkspaceRegistryLike {
  create(path: string, title?: string): Promise<{ readonly id: string }>
  resolveByPath(path: string): Promise<{ readonly id: string } | undefined>
  delete(id: string): Promise<boolean>
}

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
const READ_MAX_BYTES = 32 * 1024 * 1024

const VALIDATE_DIRECTORY_SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const [targetInput, ...rootInputs] = process.argv.slice(1)
try {
  const target = fs.realpathSync(targetInput)
  if (!fs.statSync(target).isDirectory()) process.exit(1)
  for (const rootInput of rootInputs) {
    let root
    try { root = fs.realpathSync(rootInput) } catch { continue }
    const child = path.relative(root, target)
    if (child === '' || (child !== '..' && !child.startsWith('..' + path.sep) && !path.isAbsolute(child))) {
      process.stdout.write(target + '\n')
      process.exit(0)
    }
  }
  process.exit(73)
} catch {
  process.exit(1)
}
`

const LIST_FILES_SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const [root, rawDepth, rawLimit] = process.argv.slice(1)
const maxDepth = Number(rawDepth)
const limit = Number(rawLimit)
const entries = []
function walk(dir, relative, depth) {
  if (entries.length > limit || depth > maxDepth) return
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const childRelative = relative === '' ? item.name : path.join(relative, item.name)
    const full = path.join(dir, item.name)
    let info
    try { info = fs.lstatSync(full) } catch { continue }
    entries.push({ path: childRelative.split(path.sep).join('/'), type: item.isDirectory() ? 'dir' : 'file', size: info.size })
    if (entries.length > limit) return
    if (item.isDirectory()) walk(full, childRelative, depth + 1)
  }
}
walk(root, '', 1)
process.stdout.write(JSON.stringify(entries))
`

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
  private readonly workspaces: WorkspaceRegistryLike
  private readonly bindings: RemoteWorkspaceBindings

  constructor(
    hub: RemoteHub,
    config: ResolvedConfig,
    workspaces: WorkspaceRegistryLike,
    storePath: string = defaultRemoteProjectStorePath(),
    log: (message: string) => void = () => undefined,
    bindings = new RemoteWorkspaceBindings(),
  ) {
    this.hub = hub
    this.config = config
    this.workspaces = workspaces
    this.storePath = storePath
    this.log = log
    this.bindings = bindings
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

  async create(hostId: string, remotePath: string, title?: string): Promise<RemoteProjectBrowserView> {
    return await this.createProject(hostId, remotePath, title, false)
  }

  private async createProject(
    hostId: string,
    remotePath: string,
    title: string | undefined,
    canonicalValidated: boolean,
  ): Promise<RemoteProjectBrowserView> {
    const host = this.hub.getHost(hostId)
    if (host === undefined) throw new Error(`unknown host ${hostId}`)
    if (host.state === 'revoked') throw new Error(`host ${hostId} is revoked`)
    const normalizedPath = normalizeRemotePath(remotePath)
    if (!canonicalValidated && (this.config.remoteRoots.length === 0 || !underRoot(this.config.remoteRoots, normalizedPath))) {
      throw new Error(`remotePath must resolve under one of: ${this.config.remoteRoots.join(', ')}`)
    }
    this.assertAvailable(hostId, normalizedPath)
    const record: RemoteProjectRecord = {
      id: randomUUID(),
      title: title ?? normalizedPath.split('/').filter(Boolean).pop() ?? normalizedPath,
      hostId, remotePath: normalizedPath,
      createdAt: new Date().toISOString(),
    }
    let view: RemoteProjectBrowserView
    try {
      view = await this.browserView(record)
      this.assertAvailable(hostId, normalizedPath)
    } catch (error) {
      await this.removeWorkspace(record.id).catch(() => undefined)
      throw error
    }
    const next: StoreData = { version: 1, projects: [...this.data.projects, record] }
    try {
      this.save(next)
    } catch (error) {
      await this.removeWorkspace(record.id).catch(cleanupError => {
        this.log(`remote project ${record.id}: rollback failed: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`)
      })
      throw error
    }
    this.data = next
    this.log(`remote project created: ${record.id} ${host.label}:${record.remotePath}`)
    return view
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
    const matchingRoots = this.config.remoteRoots.filter(root => underRoot([root], normalizedPath))
    const checked = await this.hub.exec(
      hostId,
      `node -e ${shellQuote(VALIDATE_DIRECTORY_SCRIPT)} -- ${shellQuote(normalizedPath)} ${matchingRoots.map(shellQuote).join(' ')}`,
    )
    const result = typeof checked === 'object' && checked !== null
      ? checked as { exitCode?: number | null; stdout?: string }
      : {}
    if (result.exitCode === 73) throw new Error(`remote directory resolves outside the configured roots: ${normalizedPath}`)
    if (result.exitCode !== 0) throw new Error(`remote directory does not exist: ${normalizedPath}`)
    const canonicalPath = result.stdout?.replace(/\r?\n$/u, '')
    if (canonicalPath === undefined || !canonicalPath.startsWith('/')) {
      throw new Error(`remote directory returned an invalid canonical path: ${normalizedPath}`)
    }
    if (this.hub.getHost(hostId)?.state !== 'online') throw new Error(`host ${host.label} disconnected during project creation`)
    return await this.createProject(hostId, canonicalPath, title?.trim() || undefined, true)
  }

  /** Browser projection of all persisted remote projects, each backed by a native DSH Workspace. */
  async browserViews(): Promise<readonly RemoteProjectBrowserView[]> {
    return await Promise.all(this.data.projects.map(async project => await this.browserView(project)))
  }

  /** Resolve a Session cwd back to an active remote project that owns it. */
  bindingForCwd(cwd: string | undefined): RemoteWorkspaceBinding | undefined {
    const binding = this.bindings.resolve(cwd)
    const record = binding === undefined ? undefined : this.get(binding.projectId)
    if (binding === undefined || record === undefined) return undefined
    if (record.hostId !== binding.hostId || record.remotePath !== binding.remotePath) return undefined
    return binding
  }

  /** Identify the reserved placeholder namespace even when its metadata is absent or invalid. */
  ownsLocalWorkspacePath(path: string | undefined): boolean {
    return this.bindings.ownsLocalPath(path)
  }

  /** Project projection shared with the platform MCP endpoint. */
  async remoteView(projectId: string): Promise<(RemoteProjectView & { readonly workspaceId: string }) | undefined> {
    const record = this.get(projectId)
    if (record === undefined) return undefined
    const browser = await this.browserView(record)
    return {
      id: browser.id,
      title: browser.title,
      hostId: browser.hostId,
      remotePath: browser.remotePath,
      workspaceId: browser.workspaceId,
      kind: 'remote',
      connectionState: browser.connectionState,
      createdAt: browser.createdAt,
    }
  }

  async rename(projectId: string, title: string): Promise<RemoteProjectBrowserView> {
    const record = this.get(projectId)
    if (record === undefined) throw new Error(`unknown remote project ${projectId}`)
    const normalizedTitle = title.trim()
    if (normalizedTitle === '') throw new Error('remote project title cannot be empty')
    const updated: RemoteProjectRecord = { ...record, title: normalizedTitle }
    const next: StoreData = {
      version: 1,
      projects: this.data.projects.map(project => project.id === projectId ? updated : project),
    }
    this.save(next)
    this.data = next
    return await this.browserView(updated)
  }

  async delete(projectId: string): Promise<boolean> {
    const before = this.data
    const projects = before.projects.filter(project => project.id !== projectId)
    if (projects.length === before.projects.length) return false
    const next: StoreData = { version: 1, projects }
    this.save(next)
    this.data = next
    try {
      await this.removeWorkspace(projectId)
    } catch (error) {
      try {
        this.save(before)
        this.data = before
      } catch (rollbackError) {
        this.log(`remote project ${projectId}: persistence rollback failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`)
      }
      this.log(`remote project ${projectId}: native Workspace cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
    return true
  }

  /** The service handed to dsh-mcp-workspace as ctx.mcpRemoteProjects. */
  service(): RemoteProjectsServiceImpl {
    return new RemoteProjectsServiceImpl(this)
  }

  private assertAvailable(hostId: string, normalizedPath: string): void {
    if (this.data.projects.some(project => project.hostId === hostId && posix.normalize(project.remotePath) === normalizedPath)) {
      throw new Error(`a remote project for ${normalizedPath} on this host already exists`)
    }
  }

  private async removeWorkspace(projectId: string): Promise<void> {
    const localPath = this.bindings.pathFor(projectId)
    const workspace = await this.workspaces.resolveByPath(localPath)
    if (workspace !== undefined && !await this.workspaces.delete(workspace.id)) {
      throw new Error(`native Workspace ${workspace.id} could not be deleted`)
    }
    this.bindings.remove(projectId)
  }

  private async browserView(record: RemoteProjectRecord): Promise<RemoteProjectBrowserView> {
    const binding = this.bindings.ensure({
      projectId: record.id,
      hostId: record.hostId,
      remotePath: record.remotePath,
      title: record.title,
      createdAt: record.createdAt,
    })
    const existing = await this.workspaces.resolveByPath(binding.localPath)
    const workspace = existing ?? await this.workspaces.create(binding.localPath, record.title)
    return {
      ...record,
      workspaceId: String(workspace.id),
      connectionState: this.hub.getHost(record.hostId)?.state ?? 'offline',
    }
  }

  private save(data: StoreData): void {
    mkdirSync(dirname(this.storePath), { recursive: true, mode: 0o700 })
    const temp = `${this.storePath}.${process.pid}.${randomUUID()}.tmp`
    try {
      writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
      renameSync(temp, this.storePath)
    } finally {
      try { rmSync(temp, { force: true }) } catch { /* preserve the persistence error */ }
    }
  }
}

/** Adapter exposing file operations for one remote project record. */
class RemoteFilesBackendImpl implements RemoteFilesBackend {
  constructor(
    private readonly registry: RemoteProjectRegistry,
    private readonly record: RemoteProjectRecord,
    readonly view: RemoteProjectView,
  ) {}

  async readFile(path: string, offset: number, maxLines: number): Promise<RemoteReadFilePage> {
    const absolute = joinRemote(this.record.remotePath, path)
    const hub = this.registry.hub
    const chunks: Buffer[] = []
    let byteOffset = 0
    for (;;) {
      const raw = (await hub.readFile(this.record.hostId, absolute, {
        offset: byteOffset,
        maxBytes: READ_CHUNK,
        scope: this.record.remotePath,
      })) as { content?: string, bytes?: number, truncated?: boolean }
      const chunk = Buffer.from(raw.content ?? '', 'base64')
      chunks.push(chunk)
      byteOffset += chunk.byteLength
      if (byteOffset > READ_MAX_BYTES) {
        throw new Error(`remote file exceeds the ${String(READ_MAX_BYTES)}-byte MCP read limit: ${path}`)
      }
      if (raw.truncated !== true) break
      if (chunk.byteLength === 0) throw new Error(`remote file read made no progress: ${path}`)
    }
    const bytes = Buffer.concat(chunks)
    if (bytes.includes(0)) throw new Error(`${path} looks binary; only text files can be read`)
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { throw new Error(`${path} is not valid UTF-8 text`) }
    const lines = text.split('\n')
    const selected = lines.slice(offset, offset + maxLines)
    return {
      path,
      fromLine: offset + 1,
      toLine: offset + selected.length,
      content: selected.join('\n'),
      hasMore: offset + selected.length < lines.length,
      size: bytes.byteLength,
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
    const command = `node -e ${shellQuote(LIST_FILES_SCRIPT)} -- ${shellQuote(absolute)} ${String(depth)} ${String(limit)}`
    const result = (await hub.exec(this.record.hostId, command, {
      cwd: absolute,
      scope: this.record.remotePath,
    })) as { stdout?: string, stderr?: string, exitCode?: number | null }
    if (result.exitCode !== 0) throw new Error(result.stderr?.trim() || `could not list remote directory ${path}`)
    let listed: Array<{ path: string; type: 'file' | 'dir'; size?: number }>
    try { listed = JSON.parse(result.stdout ?? '[]') as typeof listed }
    catch { throw new Error(`remote host returned an invalid directory listing for ${path}`) }
    const truncated = listed.length > limit
    const projectPrefix = absolute === this.record.remotePath
      ? ''
      : absolute.slice(this.record.remotePath.length).replace(/^\/+/u, '')
    const entries: RemoteFileEntry[] = listed.slice(0, limit).map(entry => ({
      path: projectPrefix === '' ? entry.path : posix.join(projectPrefix, entry.path),
      type: entry.type,
      ...(Number.isFinite(entry.size) && Number(entry.size) >= 0 ? { size: Number(entry.size) } : {}),
    }))
    return { entries, truncated }
  }
}

/** Service object for the Cordis context property. */
class RemoteProjectsServiceImpl {
  constructor(private readonly registry: RemoteProjectRegistry) {}

  async listProjects(): Promise<readonly RemoteProjectView[]> {
    const views = await Promise.all(
      this.registry.list().map(async record => await this.registry.remoteView(record.id)),
    )
    return views.filter(
      (view): view is RemoteProjectView & { readonly workspaceId: string } => view !== undefined,
    )
  }

  async getBackend(projectId: string): Promise<RemoteFilesBackend | undefined> {
    const record = this.registry.get(projectId)
    if (record === undefined) return undefined
    const view = await this.registry.remoteView(projectId)
    return view === undefined ? undefined : new RemoteFilesBackendImpl(this.registry, record, view)
  }

  async renameProject(projectId: string, title: string): Promise<RemoteProjectView> {
    await this.registry.rename(projectId, title)
    const view = await this.registry.remoteView(projectId)
    if (view === undefined) throw new Error(`unknown remote project ${projectId}`)
    return view
  }

  async deleteProject(projectId: string): Promise<boolean> {
    return await this.registry.delete(projectId)
  }
}