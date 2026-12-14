/** Native DSH placeholder workspaces bound to directories on remote hosts. */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, posix, resolve } from 'node:path'

export interface RemoteWorkspaceBinding {
  readonly projectId: string
  readonly localPath: string
  readonly hostId: string
  readonly remotePath: string
  readonly title: string
  readonly createdAt: string
}

interface BindingMeta {
  readonly kind: 'dsh-remote-hub/workspace'
  readonly version: 1
  readonly projectId: string
  readonly hostId: string
  readonly remotePath: string
  readonly title: string
  readonly createdAt: string
}

const META_FILE = '.dsh-remote-workspace.json'

export function defaultRemoteWorkspaceRoot(): string {
  return join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'remote-hub', 'workspaces')
}

export function pathKey(input: string): string {
  let current = resolve(input)
  const missing: string[] = []
  while (true) {
    try {
      current = join(realpathSync.native(current), ...missing)
      break
    } catch {
      const parent = dirname(current)
      if (parent === current) break
      missing.unshift(basename(current))
      current = parent
    }
  }
  return current.replace(/[\\/]+$/u, '')
}

/** Lexical key for namespace ownership; deliberately does not follow symlinks. */
function lexicalPathKey(input: string): string {
  const key = resolve(input).replace(/\\/gu, '/').replace(/\/+$/u, '')
  return process.platform === 'win32' ? key.toLowerCase() : key
}

/** Namespace-prefix test: `root` owns `candidate` at or below itself. */
function hasPrefix(rootKey: string, candidateKey: string): boolean {
  return candidateKey === rootKey || candidateKey.startsWith(`${rootKey}/`)
}

export function normalizeRemotePath(input: string): string {
  if (!input.startsWith('/')) throw new Error('remote path must be absolute')
  if (/[\0\r\n]/u.test(input)) throw new Error('remote path cannot contain NUL or newline characters')
  return posix.normalize(input)
}

function insideRemoteRoot(root: string, target: string): boolean {
  return target === root || root === '/' || target.startsWith(`${root}/`)
}

/** Map model paths to the remote execution world and reject project-root escapes. */
export function toRemotePath(binding: RemoteWorkspaceBinding, input: string): string {
  if (input === '') throw new Error('remote path must not be empty')
  const absolute = resolve(input)
  const local = pathKey(binding.localPath)
  const localCandidate = pathKey(absolute)
  const relativeLocal = localCandidate === local
    ? ''
    : localCandidate.startsWith(`${local}/`)
      ? localCandidate.slice(local.length + 1).replace(/\\/gu, '/')
      : undefined
  const root = normalizeRemotePath(binding.remotePath)
  const remote = normalizeRemotePath(relativeLocal !== undefined
    ? posix.resolve(root, relativeLocal)
    : posix.resolve(root, input))
  if (!insideRemoteRoot(root, remote)) {
    throw new Error(`path escapes remote project root: ${input}`)
  }
  return remote
}

export function relativeToRemoteRoot(binding: RemoteWorkspaceBinding, remotePath: string): string {
  const root = binding.remotePath.replace(/\/+$/u, '') || '/'
  if (remotePath === root) return '.'
  if (root === '/') return remotePath.slice(1)
  return remotePath.startsWith(`${root}/`) ? remotePath.slice(root.length + 1) : remotePath
}

/** Durable local placeholders let native DSH sessions carry remote bindings in SessionHeader.cwd. */
export class RemoteWorkspaceBindings {
  constructor(private readonly root = defaultRemoteWorkspaceRoot()) {}

  pathFor(projectId: string): string {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(projectId)) {
      throw new Error(`invalid remote project id: ${projectId}`)
    }
    return join(this.root, projectId)
  }

  /** Classify the reserved local placeholder namespace without trusting binding metadata or symlinks. */
  ownsLocalPath(input: string | undefined): boolean {
    if (input === undefined || input === '') return false
    // Both keys: an upstream layer may canonicalize the placeholder path
    // through realpath (a symlinked DSH_HOME), which would otherwise make the
    // lexical check miss a path the realpath-based binding lookup matches.
    return hasPrefix(lexicalPathKey(this.root), lexicalPathKey(input))
      || hasPrefix(pathKey(this.root), pathKey(input))
  }

  ensure(input: Omit<RemoteWorkspaceBinding, 'localPath'>): RemoteWorkspaceBinding {
    const localPath = this.pathFor(input.projectId)
    mkdirSync(localPath, { recursive: true, mode: 0o700 })
    const binding: RemoteWorkspaceBinding = { ...input, localPath }
    const meta: BindingMeta = {
      kind: 'dsh-remote-hub/workspace',
      version: 1,
      projectId: input.projectId,
      hostId: input.hostId,
      remotePath: input.remotePath,
      title: input.title,
      createdAt: input.createdAt,
    }
    const file = join(localPath, META_FILE)
    const temp = join(localPath, `.${META_FILE}.${randomUUID()}.tmp`)
    try {
      writeFileSync(temp, `${JSON.stringify(meta, null, 2)}\n`, { mode: 0o600 })
      renameSync(temp, file)
    } finally {
      try { rmSync(temp, { force: true }) } catch { /* preserve the metadata write error */ }
    }
    return binding
  }

  remove(projectId: string): void {
    rmSync(this.pathFor(projectId), { recursive: true, force: true })
  }

  resolve(cwd: string | undefined): RemoteWorkspaceBinding | undefined {
    if (cwd === undefined || cwd === '') return undefined
    let current = pathKey(cwd)
    const root = pathKey(this.root)
    if (current !== root && !current.startsWith(`${root}/`)) return undefined
    for (let depth = 0; depth < 64; depth += 1) {
      const binding = this.read(current)
      if (binding !== undefined) return binding
      if (current === root) return undefined
      const parent = dirname(current)
      if (parent === current) return undefined
      current = parent
    }
    return undefined
  }

  private read(localPath: string): RemoteWorkspaceBinding | undefined {
    const file = join(localPath, META_FILE)
    if (!existsSync(file)) return undefined
    try {
      const meta = JSON.parse(readFileSync(file, 'utf8')) as Partial<BindingMeta>
      if (meta.kind !== 'dsh-remote-hub/workspace' || meta.version !== 1
        || typeof meta.projectId !== 'string' || typeof meta.hostId !== 'string'
        || typeof meta.remotePath !== 'string' || typeof meta.title !== 'string'
        || typeof meta.createdAt !== 'string') return undefined
      return {
        projectId: meta.projectId,
        localPath,
        hostId: meta.hostId,
        remotePath: normalizeRemotePath(meta.remotePath),
        title: meta.title,
        createdAt: meta.createdAt,
      }
    } catch {
      return undefined
    }
  }
}
