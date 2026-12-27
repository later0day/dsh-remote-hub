/** Agent-scoped replacements that keep native DSH tool schemas while executing on a remote project. */
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { RemoteAgentBackend, type RemoteStat, versionOf } from './remoteAgentBackend.ts'
import type { RemoteProjectRegistry } from './remoteProjects.ts'
import { pathKey, relativeToRemoteRoot, toRemotePath, type RemoteWorkspaceBinding } from './workspaceBindings.ts'
import { shellQuote } from './shell.ts'

interface ToolDefinitionLike {
  readonly name: string
  readonly parameters?: unknown
  readonly output?: unknown
  execute(args: unknown, exec: unknown): Promise<unknown>
  readonly [key: string]: unknown
}

interface ScopedTools {
  get(name: string, scope?: unknown): ToolDefinitionLike | undefined
  register(definition: unknown): () => void
  restrict(filter: { deny?: string[]; allow?: string[] }): () => void
  guard(guard: (exec: ToolExecution & { readonly name: string }) => string | undefined): () => void
}

interface SystemPromptLike {
  getSectionOrder(name: string): number
  section(section: { name: string; order: number; text: string; retirement?: string }): unknown
}

interface AgentPresetServiceLike {
  composedPreset(ctx: unknown): string | undefined
  serviceFor(agent: unknown, name: string): unknown
  select(agent: unknown, agentPreset: string): Promise<string>
}

interface AgentLike {
  readonly ctx: {
    inject(
      deps: string[],
      callback: (ctx: { tools: ScopedTools; systemPrompt: SystemPromptLike }) => void,
    ): PromiseLike<void> & { dispose(): Promise<void> }
  }
  readonly session: {
    readonly id?: string
    readonly header: { readonly cwd?: string; readonly agentPreset?: string }
  }
}

interface ToolExecution {
  readonly agent?: AgentLike
  readonly signal: AbortSignal
}

interface ToolEnvironment {
  readonly binding: RemoteWorkspaceBinding
  readonly backend: RemoteAgentBackend
  readonly readLimit: number
  sandboxMode(exec: ToolExecution): Promise<string | undefined>
  observe(path: string, observation: { kind: 'present'; version: string } | { kind: 'absent' }, exec: ToolExecution): void
  intent(event: 'fs/write-intent' | 'fs/edit-intent', path: string, exec: ToolExecution): Promise<unknown>
}

interface ReadValue {
  readonly path: string
  readonly offset: number
  readonly lines: readonly { readonly number: number; readonly text: string }[]
  readonly totalLines: number
}

interface BashValue {
  readonly kind: 'foreground'
  readonly cwd?: string
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
  readonly aborted: boolean
  readonly timeoutMs: number
  readonly stdout: { readonly text: string; readonly truncated: boolean }
  readonly stderr: { readonly text: string; readonly truncated: boolean }
}

const READ_MAX_BYTES = 32 * 1024 * 1024
const READ_MAX_LINE_LENGTH = 2_000
const READ_WINDOW_MAX_BYTES = 50 * 1024
const SEARCH_MAX_BYTES = 16 * 1024 * 1024
const SEARCH_TIMEOUT_MS = 60_000
const BASH_DEFAULT_TIMEOUT_MS = 120_000
const BASH_MAX_TIMEOUT_MS = 600_000
const BASH_MAX_OUTPUT_BYTES = 64 * 1024

const GLOB_SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const root = process.argv[1]
const skipped = new Set(['.git', '.svn', '.hg'])
const rows = []
function walk(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.isDirectory() && skipped.has(item.name)) continue
    const full = path.join(dir, item.name)
    if (item.isDirectory()) walk(full)
    else if (item.isFile()) {
      try { rows.push({ path: full, mtime: fs.statSync(full).mtimeMs }) } catch {}
    }
  }
}
walk(root)
process.stdout.write(JSON.stringify(rows))
`

const GREP_FALLBACK_SCRIPT = String.raw`
const fs = require('node:fs')
const pathModule = require('node:path')
const [pattern, includeSource, includePath, root] = process.argv.slice(1)
let matcher
let include
try {
  matcher = new RegExp(pattern, 'u')
  include = includeSource === '' ? undefined : new RegExp(includeSource, 'u')
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
const chunks = []
process.stdin.on('data', chunk => chunks.push(chunk))
process.stdin.on('end', () => {
  const paths = Buffer.concat(chunks).toString('utf8').split('\0').filter(Boolean)
  let emitted = 0
  outer: for (const path of paths) {
    const relative = path === root ? pathModule.basename(path) : path.slice(root.replace(/\/+$/, '').length + 1)
    const includeTarget = includePath === '1' ? relative : pathModule.basename(path)
    if (include !== undefined && !include.test(includeTarget)) continue
    let bytes
    try { bytes = fs.readFileSync(path) } catch { continue }
    if (bytes.includes(0)) continue
    const lines = bytes.toString('utf8').split('\n')
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].replace(/\r$/, '')
      if (!matcher.test(line)) continue
      const record = path + '\0' + String(index + 1) + ':' + line + '\n'
      const size = Buffer.byteLength(record)
      if (emitted + size > 16 * 1024 * 1024) {
        process.exitCode = 75
        break outer
      }
      process.stdout.write(record)
      emitted += size
    }
  }
})
`

class RemoteFsError extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
    this.name = 'FsError'
  }
}

function readLimitOf(tool: ToolDefinitionLike | undefined): number {
  const params = (tool?.parameters ?? {}) as {
    limit?: { description?: unknown }
    properties?: { limit?: { description?: unknown } }
  }
  const description = params.properties?.limit?.description ?? params.limit?.description
  const parsed = Number(/Defaults to (\d+)\./u.exec(String(description ?? ''))?.[1])
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 2_000
}

function bashOutputAcceptsCwd(tool: ToolDefinitionLike | undefined): boolean {
  const schema = (tool?.output as { schema?: { oneOf?: unknown[]; properties?: Record<string, { const?: unknown }>; additionalProperties?: unknown } } | undefined)?.schema
  if (schema === undefined) return true
  const branches = (Array.isArray(schema.oneOf) ? schema.oneOf : [schema]) as Array<{
    properties?: Record<string, { const?: unknown }>
    additionalProperties?: unknown
  }>
  const foreground = branches.find(branch => branch.properties?.kind?.const === 'foreground')
  return foreground !== undefined && (foreground.properties?.cwd !== undefined || foreground.additionalProperties !== false)
}

function fsTarget(binding: RemoteWorkspaceBinding, remotePath: string): { targetKey: string; displayPath: string } {
  return { targetKey: `remote://${binding.hostId}${remotePath}`, displayPath: remotePath }
}

function decodeText(bytes: Buffer, remotePath: string, action: 'read' | 'edit'): string {
  if (bytes.includes(0)) throw new RemoteFsError(`cannot ${action} "${remotePath}": binary file`, 'FS_NOT_TEXT')
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch {
    throw new RemoteFsError(`cannot ${action} "${remotePath}": not valid UTF-8 text`, 'FS_NOT_TEXT')
  }
}

function normalizeText(text: string): string {
  return text.replace(/\r\n/gu, '\n')
}

function positiveInteger(value: number, name: string): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`)
  return value
}

async function remoteRead(
  env: ToolEnvironment,
  args: { file_path: string; offset?: number; limit?: number },
  exec: ToolExecution,
): Promise<ReadValue> {
  if (args.file_path.trim() === '') throw new Error('file_path must be a non-empty string')
  const offset = args.offset === undefined ? 1 : positiveInteger(args.offset, 'offset')
  const limit = args.limit === undefined ? env.readLimit : positiveInteger(args.limit, 'limit')
  if (limit > env.readLimit) throw new Error(`limit must be less than or equal to ${String(env.readLimit)}`)
  const remotePath = toRemotePath(env.binding, args.file_path)
  const info = await env.backend.stat(remotePath, exec.signal)
  if (info === undefined) {
    env.observe(remotePath, { kind: 'absent' }, exec)
    throw new RemoteFsError(`cannot read "${remotePath}": not found`, 'FS_NOT_FOUND')
  }
  if (info.type !== 'file') throw new RemoteFsError(`cannot read "${remotePath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
  const text = decodeText(await env.backend.readBytes(remotePath, READ_MAX_BYTES, exec.signal), remotePath, 'read')
  const rawLines = text.split('\n')
  if (rawLines.at(-1) === '') rawLines.pop()
  if (offset > rawLines.length && !(rawLines.length === 0 && offset === 1)) {
    throw new RemoteFsError(`offset ${String(offset)} is out of range for "${remotePath}" (${String(rawLines.length)} lines)`, 'FS_NOT_FOUND')
  }
  const lines: Array<{ number: number; text: string }> = []
  let retainedBytes = 0
  for (let index = offset - 1; index < rawLines.length && lines.length < limit; index += 1) {
    let line = rawLines[index]!.replace(/\r$/u, '')
    if (line.length > READ_MAX_LINE_LENGTH) line = `${line.slice(0, READ_MAX_LINE_LENGTH)}... (line truncated to ${String(READ_MAX_LINE_LENGTH)} chars)`
    const bytes = Buffer.byteLength(line, 'utf8') + (lines.length === 0 ? 0 : 1)
    if (retainedBytes + bytes > READ_WINDOW_MAX_BYTES) break
    retainedBytes += bytes
    lines.push({ number: index + 1, text: line })
  }
  env.observe(remotePath, { kind: 'present', version: versionOf(info) }, exec)
  return { path: remotePath, offset, lines, totalLines: rawLines.length }
}

type WriteIntent = { kind: 'createIfAbsent' } | { kind: 'replaceIfVersion'; version: string } | undefined

async function assertWritable(env: ToolEnvironment, exec: ToolExecution, remotePath: string, args: Record<string, unknown>): Promise<void> {
  if (args.sandbox_permissions !== undefined) {
    throw new RemoteFsError('sandbox escalation is not available in remote workspaces; the remote daemon enforces its own permissions', 'FS_SANDBOX_DENIED')
  }
  const mode = await env.sandboxMode(exec)
  if (mode === 'read-only') {
    throw new RemoteFsError(`[sandbox: file access denied under read-only mode] cannot modify "${remotePath}"`, 'FS_SANDBOX_DENIED')
  }
  if (mode === 'workspace-write') {
    const root = env.binding.remotePath.replace(/\/+$/u, '') || '/'
    if (root !== '/' && remotePath !== root && !remotePath.startsWith(`${root}/`)) {
      throw new RemoteFsError(`[sandbox: file access denied under workspace-write mode] "${remotePath}" is outside the remote workspace ${root}`, 'FS_SANDBOX_DENIED')
    }
  }
}

function remediate(error: unknown, remotePath: string): unknown {
  const code = (error as { code?: string } | null)?.code
  if (code === 'FS_NOT_OBSERVED') return new RemoteFsError(`cannot modify "${remotePath}": file has not been read — read the file, then retry`, code)
  if (code === 'FS_STALE_VERSION') return new RemoteFsError(`${(error as Error).message} — re-read the file, then retry`, code)
  return error
}

async function baseline(env: ToolEnvironment, remotePath: string, info: RemoteStat | undefined, signal: AbortSignal): Promise<Buffer | undefined> {
  if (info === undefined || info.type !== 'file' || info.size > READ_MAX_BYTES) return undefined
  return await env.backend.readBytes(remotePath, READ_MAX_BYTES, signal)
}

function baselineText(bytes: Buffer | undefined): string | null {
  if (bytes === undefined || bytes.includes(0)) return null
  try { return normalizeText(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { return null }
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function remoteWrite(
  env: ToolEnvironment,
  args: { file_path: string; content: string; [key: string]: unknown },
  exec: ToolExecution,
): Promise<{ path: string; operation: 'create' | 'update'; before: string | null; after: string }> {
  if (args.file_path.trim() === '') throw new Error('file_path must be a non-empty string')
  const remotePath = toRemotePath(env.binding, args.file_path)
  await assertWritable(env, exec, remotePath, args)
  try {
    const intent = await env.intent('fs/write-intent', remotePath, exec) as WriteIntent
    const existing = await env.backend.stat(remotePath, exec.signal)
    if (existing !== undefined && existing.type !== 'file') throw new RemoteFsError(`cannot write "${remotePath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
    if (intent?.kind === 'replaceIfVersion' && (existing === undefined || versionOf(existing) !== intent.version)) {
      throw new RemoteFsError(`cannot write "${remotePath}": file changed since it was read`, 'FS_STALE_VERSION')
    }
    if (intent?.kind === 'createIfAbsent' && existing !== undefined) {
      throw new RemoteFsError(`cannot overwrite existing "${remotePath}" without reading it first`, 'FS_NOT_OBSERVED')
    }
    const before = await baseline(env, remotePath, existing, exec.signal)
    if (existing !== undefined && before === undefined) {
      throw new RemoteFsError(`cannot safely replace "${remotePath}": file exceeds the remote write comparison limit`, 'FS_STALE_VERSION')
    }
    if (existing !== undefined) {
      const confirmed = await env.backend.stat(remotePath, exec.signal)
      if (confirmed === undefined || versionOf(confirmed) !== versionOf(existing)) {
        throw new RemoteFsError(`cannot write "${remotePath}": file changed while it was being prepared`, 'FS_STALE_VERSION')
      }
    }
    await env.backend.writeText(
      remotePath,
      args.content,
      before === undefined ? { kind: 'absent' } : { kind: 'sha256', value: sha256(before) },
      exec.signal,
    )
    const afterInfo = await env.backend.stat(remotePath, exec.signal)
    if (afterInfo !== undefined) env.observe(remotePath, { kind: 'present', version: versionOf(afterInfo) }, exec)
    return {
      path: remotePath,
      operation: existing === undefined ? 'create' : 'update',
      before: existing === undefined ? null : baselineText(before),
      after: normalizeText(args.content),
    }
  } catch (error) {
    throw remediate(error, remotePath)
  }
}

function occurrenceCount(content: string, search: string): number {
  let count = 0
  let at = 0
  while ((at = content.indexOf(search, at)) !== -1) {
    count += 1
    at += search.length
  }
  return count
}

async function remoteEdit(
  env: ToolEnvironment,
  args: { file_path: string; old_string: string; new_string: string; replace_all?: boolean; [key: string]: unknown },
  exec: ToolExecution,
): Promise<{ path: string; before: string; after: string }> {
  if (args.file_path.trim() === '') throw new Error('file_path must be a non-empty string')
  if (args.old_string === '') throw new Error('old_string must be a non-empty string')
  if (args.old_string === args.new_string) throw new Error('old_string and new_string must differ')
  const remotePath = toRemotePath(env.binding, args.file_path)
  await assertWritable(env, exec, remotePath, args)
  try {
    const intent = await env.intent('fs/edit-intent', remotePath, exec) as { version?: string } | undefined
    const existing = await env.backend.stat(remotePath, exec.signal)
    if (existing === undefined || (intent?.version !== undefined && versionOf(existing) !== intent.version)) {
      throw new RemoteFsError(`cannot edit "${remotePath}": file changed since it was read`, 'FS_STALE_VERSION')
    }
    if (existing.type !== 'file') throw new RemoteFsError(`cannot edit "${remotePath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
    const bytes = await env.backend.readBytes(remotePath, READ_MAX_BYTES, exec.signal)
    const confirmed = await env.backend.stat(remotePath, exec.signal)
    if (confirmed === undefined || versionOf(confirmed) !== versionOf(existing)) {
      throw new RemoteFsError(`cannot edit "${remotePath}": file changed while it was being read`, 'FS_STALE_VERSION')
    }
    const original = decodeText(bytes, remotePath, 'edit')
    const crlf = original.includes('\r\n')
    const before = normalizeText(original)
    const oldString = normalizeText(args.old_string)
    const newString = normalizeText(args.new_string)
    const count = occurrenceCount(before, oldString)
    if (count === 0) throw new RemoteFsError(`old_string was not found in "${remotePath}"`, 'FS_EDIT_NOT_FOUND')
    if (count > 1 && args.replace_all !== true) {
      throw new RemoteFsError(`old_string matched ${String(count)} times in "${remotePath}"; provide a more specific old_string or set replace_all to true`, 'FS_AMBIGUOUS_EDIT')
    }
    const after = args.replace_all === true ? before.split(oldString).join(newString) : before.replace(oldString, newString)
    await env.backend.writeText(
      remotePath,
      crlf ? after.replace(/\n/gu, '\r\n') : after,
      { kind: 'sha256', value: sha256(bytes) },
      exec.signal,
    )
    const afterInfo = await env.backend.stat(remotePath, exec.signal)
    if (afterInfo !== undefined) env.observe(remotePath, { kind: 'present', version: versionOf(afterInfo) }, exec)
    return { path: remotePath, before, after }
  } catch (error) {
    throw remediate(error, remotePath)
  }
}

function splitBrace(pattern: string): { before: string; alternatives: string[]; after: string } | undefined {
  let start = -1
  let depth = 0
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]
    if (char === '{') {
      if (depth === 0) start = index
      depth += 1
    } else if (char === '}' && depth > 0) {
      depth -= 1
      if (depth !== 0 || start === -1) continue
      const body = pattern.slice(start + 1, index)
      const alternatives: string[] = []
      let partStart = 0
      let partDepth = 0
      for (let bodyIndex = 0; bodyIndex < body.length; bodyIndex += 1) {
        if (body[bodyIndex] === '{') partDepth += 1
        else if (body[bodyIndex] === '}') partDepth -= 1
        else if (body[bodyIndex] === ',' && partDepth === 0) {
          alternatives.push(body.slice(partStart, bodyIndex))
          partStart = bodyIndex + 1
        }
      }
      if (alternatives.length === 0) return undefined
      alternatives.push(body.slice(partStart))
      return { before: pattern.slice(0, start), alternatives, after: pattern.slice(index + 1) }
    }
  }
  return undefined
}

function expandBraces(pattern: string): string[] {
  const brace = splitBrace(pattern)
  if (brace === undefined) return [pattern]
  return brace.alternatives.flatMap(alternative => expandBraces(`${brace.before}${alternative}${brace.after}`))
}

function globExpression(pattern: string): string {
  let expression = ''
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]!
    if (char === '*' && pattern[index + 1] === '*') {
      expression += pattern[index + 2] === '/' ? '(?:.*/)?' : '.*'
      index += pattern[index + 2] === '/' ? 2 : 1
    } else if (char === '*') expression += '[^/]*'
    else if (char === '?') expression += '[^/]'
    else if (char === '[') {
      const close = pattern.indexOf(']', index + 1)
      if (close === -1) expression += '\\['
      else {
        const raw = pattern.slice(index + 1, close)
        const negated = raw.startsWith('!') || raw.startsWith('^')
        const body = (negated ? raw.slice(1) : raw).replace(/\\/gu, '\\\\')
        expression += `[${negated ? '^' : ''}${body}]`
        index = close
      }
    } else expression += char.replace(/[.+^${}()|[\]\\]/gu, '\\$&')
  }
  return expression
}

export function globToRegExp(pattern: string): RegExp {
  const expressions = expandBraces(pattern).map(globExpression)
  return new RegExp(`^(?:${expressions.join('|')})$`, 'u')
}

async function remoteGlob(
  env: ToolEnvironment,
  args: { pattern: string; path?: string },
  exec: ToolExecution,
): Promise<{ root: string; paths: string[] }> {
  if (args.pattern.trim() === '') throw new Error('pattern must be a non-empty string')
  const root = args.path === undefined ? env.binding.remotePath : toRemotePath(env.binding, args.path)
  const info = await env.backend.stat(root, exec.signal)
  if (info === undefined) throw new RemoteFsError(`cannot search "${root}": not found`, 'FS_NOT_FOUND')
  if (info.type !== 'dir') throw new RemoteFsError(`cannot search "${root}": not a directory`, 'FS_NOT_DIRECTORY')
  const command = `node -e ${shellQuote(GLOB_SCRIPT)} -- ${shellQuote(root)}`
  const run = await env.backend.run(command, { cwd: root, timeoutMs: SEARCH_TIMEOUT_MS, maxBytes: SEARCH_MAX_BYTES, signal: exec.signal })
  if (run.aborted) throw new Error('glob aborted')
  if (run.timedOut) throw new Error('glob timed out; narrow the pattern or path')
  if (run.stdoutTruncated) throw new Error('glob output exceeded the remote result limit; narrow the pattern or path')
  if (run.exitCode !== 0) throw new Error(`glob failed: ${run.stderr.trim() || 'remote traversal failed'}`)
  const pattern = args.pattern.replace(/^\.\//u, '')
  const matcher = globToRegExp(pattern)
  const anchored = pattern.includes('/')
  let listed: Array<{ path: string; mtime: number }>
  try { listed = JSON.parse(run.stdout) as typeof listed }
  catch { throw new Error('glob failed: remote host returned an invalid file listing') }
  const found = listed.filter(item => {
    const relative = item.path.slice(root === '/' ? 1 : root.length + 1)
    return matcher.test(anchored ? relative : posix.basename(item.path))
  })
  found.sort((left, right) => right.mtime - left.mtime || left.path.localeCompare(right.path))
  return {
    root: args.path === undefined ? '.' : relativeToRemoteRoot(env.binding, root),
    paths: found.map(item => relativeToRemoteRoot(env.binding, item.path)),
  }
}

async function remoteGrep(
  env: ToolEnvironment,
  args: { pattern: string; path?: string; include?: string },
  exec: ToolExecution,
): Promise<{ matches: Array<{ path: string; lineNumber: number; line: string }> }> {
  if (args.pattern === '') throw new Error('pattern must be a non-empty string')
  const root = args.path === undefined ? env.binding.remotePath : toRemotePath(env.binding, args.path)
  const info = await env.backend.stat(root, exec.signal)
  if (info === undefined) throw new RemoteFsError(`cannot search "${root}": not found`, 'FS_NOT_FOUND')
  const include = args.include === undefined ? '' : `--glob ${shellQuote(args.include)} `
  const includeMatcher = args.include === undefined ? '' : globToRegExp(args.include).source
  const includePath = args.include?.includes('/') === true ? '1' : '0'
  const fallback = `find ${shellQuote(root)} \\( -name .git -o -name .svn -o -name .hg \\) -prune -o -type f -print0 2>/dev/null | node -e ${shellQuote(GREP_FALLBACK_SCRIPT)} -- ${shellQuote(args.pattern)} ${shellQuote(includeMatcher)} ${includePath} ${shellQuote(root)}`
  const command = `if command -v rg >/dev/null 2>&1; then rg --no-heading --with-filename --line-number --null --color never --no-messages ${include}-e ${shellQuote(args.pattern)} -- ${shellQuote(root)}; else ${fallback}; fi`
  const run = await env.backend.run(command, { cwd: info.type === 'dir' ? root : posix.dirname(root), timeoutMs: SEARCH_TIMEOUT_MS, maxBytes: SEARCH_MAX_BYTES, signal: exec.signal })
  if (run.aborted) throw new Error('grep aborted')
  if (run.timedOut) throw new Error('grep timed out; narrow the pattern or path')
  if (run.stdoutTruncated || run.exitCode === 75) throw new Error('grep output exceeded the remote result limit; narrow the pattern or path')
  if (run.exitCode !== 0 && run.exitCode !== 1) throw new Error(`grep failed: ${run.stderr.trim() || 'invalid pattern'}`)
  const matches: Array<{ path: string; lineNumber: number; line: string }> = []
  let cursor = 0
  while (cursor < run.stdout.length) {
    const nul = run.stdout.indexOf('\0', cursor)
    if (nul === -1) break
    const end = run.stdout.indexOf('\n', nul + 1)
    const recordEnd = end === -1 ? run.stdout.length : end
    const rest = run.stdout.slice(nul + 1, recordEnd)
    const colon = rest.indexOf(':')
    const lineNumber = Number(rest.slice(0, colon))
    if (colon !== -1 && Number.isInteger(lineNumber)) {
      matches.push({
        path: relativeToRemoteRoot(env.binding, run.stdout.slice(cursor, nul)),
        lineNumber,
        line: rest.slice(colon + 1).replace(/\r$/u, ''),
      })
    }
    cursor = recordEnd + 1
  }
  return { matches }
}

async function remoteBash(
  env: ToolEnvironment,
  args: { command: string; description: string; timeoutMs?: number; workdir?: string; run_in_background?: boolean; sandbox_permissions?: string },
  exec: ToolExecution,
): Promise<BashValue> {
  if (typeof args.command !== 'string' || args.command.trim() === '') throw new Error('invalid command: expected a non-empty string')
  if (typeof args.description !== 'string' || args.description.trim() === '') throw new Error('invalid description: expected a non-empty string')
  if (args.run_in_background === true) throw new Error('run_in_background is not supported for remote projects yet; use nohup and inspect its log instead')
  if (args.sandbox_permissions !== undefined) throw new Error('sandbox escalation is not available in remote workspaces')
  const sandboxMode = await env.sandboxMode(exec)
  if (sandboxMode === 'read-only') throw new Error('[sandbox: file access denied under read-only mode] remote commands are disabled')
  if (sandboxMode === 'workspace-write') {
    throw new Error('[sandbox: command execution denied under workspace-write mode] remote shells cannot enforce workspace-only filesystem access; use Full access explicitly')
  }
  const requestedTimeout = args.timeoutMs === undefined
    ? BASH_DEFAULT_TIMEOUT_MS
    : positiveInteger(args.timeoutMs, 'timeoutMs')
  const timeoutMs = Math.min(requestedTimeout, BASH_MAX_TIMEOUT_MS)
  const cwd = args.workdir === undefined ? env.binding.remotePath : toRemotePath(env.binding, args.workdir)
  const run = await env.backend.run(args.command, { cwd, timeoutMs, maxBytes: BASH_MAX_OUTPUT_BYTES, signal: exec.signal })
  if (run.aborted) throw exec.signal.reason instanceof Error ? exec.signal.reason : new Error('aborted')
  return {
    kind: 'foreground', cwd, exitCode: run.exitCode, signal: run.signal,
    timedOut: run.timedOut, aborted: false, timeoutMs,
    stdout: { text: run.stdout, truncated: run.stdoutTruncated },
    stderr: { text: run.stderr, truncated: run.stderrTruncated },
  }
}

function remotePrompt(binding: RemoteWorkspaceBinding, hostLabel: string): string {
  return [
    `This session is bound to the remote project "${binding.title}" on ${hostLabel}, rooted at ${binding.remotePath}.`,
    'The read, write, edit, glob, grep, and bash tools operate on that remote host through its connected daemon, not on this DSH host.',
    `Use POSIX paths absolute under ${binding.remotePath}, or paths relative to that remote project root.`,
    `The local directory ${binding.localPath} is only a DSH workspace binding; never store project files there.`,
    'Remote bash runs in a fresh shell for each call. run_in_background is unavailable; use nohup with an explicit log file when necessary.',
  ].join('\n')
}

/** Mount remote routing for new and already-live Agents; local workspaces remain untouched. */
export function mountRemoteAgentTools(
  ctx: Context,
  registry: RemoteProjectRegistry,
  log: { info(message: string): void; warn(message: string): void },
): () => Promise<void> {
  const cordis = ctx as unknown as {
    on(event: string, listener: (...args: unknown[]) => unknown, options?: { global: boolean }): () => void
    emit(event: string, ...args: unknown[]): void
    waterfall?(event: string, ...args: unknown[]): Promise<unknown>
    get(name: string): unknown
  }
  const scopes = new Map<AgentLike, PromiseLike<void> & { dispose(): Promise<void> }>()
  const modeScopes = new Map<AgentLike, PromiseLike<void> & { dispose(): Promise<void> }>()
  const attaching = new Map<AgentLike, Promise<void>>()
  const disposed = new WeakSet<AgentLike>()
  const modeRepairs = new Set<Promise<void>>()
  let stopping = false

  const hasLocalPtc = (agent: AgentLike): boolean => {
    const presets = cordis.get('agentPresets') as AgentPresetServiceLike | undefined
    return (presets?.composedPreset(agent.ctx) ?? agent.session.header.agentPreset) === 'ptc'
      || presets?.serviceFor(agent, 'ptcRuntime') !== undefined
  }

  const selectRemoteMode = async (agent: AgentLike): Promise<void> => {
    if (stopping || disposed.has(agent) || !hasLocalPtc(agent)) return
    const binding = registry.bindingForCwd(agent.session.header.cwd)
    if (binding === undefined) return
    const presets = cordis.get('agentPresets') as AgentPresetServiceLike | undefined
    if (presets === undefined) {
      throw new Error('remote workspaces require the agentPresets service to replace unsupported PTC mode')
    }
    await presets.select(agent, 'standard')
    log.info(`remote project ${binding.projectId}: changed blank Session ${agent.session.id ?? '?'} from PTC to Standard mode`)
  }

  const attach = async (agent: AgentLike): Promise<void> => {
    if (stopping || disposed.has(agent) || scopes.has(agent)) return
    const pending = attaching.get(agent)
    if (pending !== undefined) return await pending
    const task = attachOnce(agent)
    attaching.set(agent, task)
    try { await task } finally { attaching.delete(agent) }
  }

  const attachOnce = async (agent: AgentLike): Promise<void> => {
    const binding = registry.bindingForCwd(agent.session.header.cwd)
    if (binding === undefined) return
    if (!modeScopes.has(agent)) {
      // Install before selection so a hot-loaded, already-started PTC Session
      // stays denied even when the registry refuses to change its preset.
      const modeScope = agent.ctx.inject(['tools'], scoped => {
        scoped.tools.guard(exec => {
          if (exec.name === 'run_code' || hasLocalPtc(exec.agent ?? agent)) {
            return 'remote projects do not support host-local PTC execution; use a new Standard-mode session in this remote project'
          }
          return undefined
        })
      })
      modeScopes.set(agent, modeScope)
      await modeScope
    }
    await selectRemoteMode(agent)
    const fiber = agent.ctx.inject(['tools', 'systemPrompt'], scoped => {
      const backend = new RemoteAgentBackend(registry.hub, binding)
      const environment: ToolEnvironment = {
        binding,
        backend,
        readLimit: readLimitOf(scoped.tools.get('read', agent)),
        sandboxMode: async exec => {
          const policy = cordis.get('sandboxPolicy') as { resolve(input: object): { mode?: string } } | undefined
          return exec.agent === undefined ? undefined : policy?.resolve({ session: exec.agent.session }).mode
        },
        observe: (remotePath, observation, exec) => { cordis.emit('fs/observed', fsTarget(binding, remotePath), observation, exec) },
        intent: async (event, remotePath, exec) => cordis.waterfall === undefined
          ? undefined
          : await cordis.waterfall(event, fsTarget(binding, remotePath), exec, () => undefined),
      }
      const guard = (exec: ToolExecution): void => {
        const current = registry.bindingForCwd(exec.agent?.session.header.cwd)
        if (current === undefined || pathKey(current.localPath) !== pathKey(binding.localPath)) {
          throw new Error('this session is no longer bound to the remote project; start a new session in that project')
        }
      }
      const wrap = (name: string, execute: (args: never, exec: ToolExecution) => Promise<unknown>): boolean => {
        const builtin = scoped.tools.get(name, agent)
        if (builtin === undefined) return false
        scoped.tools.register({
          ...builtin,
          execute: async (args: unknown, rawExec: unknown) => {
            const exec = rawExec as ToolExecution
            guard(exec)
            return await execute(args as never, exec)
          },
        })
        return true
      }
      const routed: string[] = []
      const route = (name: string, execute: (args: never, exec: ToolExecution) => Promise<unknown>): void => {
        if (!wrap(name, execute)) {
          throw new Error(`remote project ${binding.projectId}: required tool ${name} is unavailable`)
        }
        routed.push(name)
      }
      route('read', async (args, exec) => await remoteRead(environment, args, exec))
      route('write', async (args, exec) => await remoteWrite(environment, args, exec))
      route('edit', async (args, exec) => await remoteEdit(environment, args, exec))
      route('glob', async (args, exec) => await remoteGlob(environment, args, exec))
      route('grep', async (args, exec) => await remoteGrep(environment, args, exec))
      const keepCwd = bashOutputAcceptsCwd(scoped.tools.get('bash', agent))
      route('bash', async (args, exec) => {
        const value = await remoteBash(environment, args, exec)
        if (keepCwd) return value
        const { cwd: _cwd, ...compatible } = value
        return compatible
      })
      for (const name of ['apply_patch', 'read_image']) {
        if (scoped.tools.get(name, agent) === undefined) continue
        scoped.tools.restrict({ deny: [name] })
        routed.push(`hide ${name}`)
      }
      scoped.systemPrompt.section({
        name: 'remote-hub:workspace',
        order: scoped.systemPrompt.getSectionOrder('TOOL_READ') - 10,
        text: remotePrompt(binding, registry.hub.getHost(binding.hostId)?.label ?? binding.hostId),
        retirement: 'The session is no longer bound to a remote project.',
      })
      log.info(`remote project ${binding.projectId}: routed Agent tools ${routed.join(', ') || 'none'} (${agent.session.id ?? '?'})`)
    })
    if (stopping || disposed.has(agent)) {
      await fiber.dispose()
      return
    }
    scopes.set(agent, fiber)
    await fiber
  }

  const detach = async (agent: AgentLike): Promise<void> => {
    disposed.add(agent)
    await attaching.get(agent)?.catch(() => undefined)
    const fibers = [scopes.get(agent), modeScopes.get(agent)].filter(fiber => fiber !== undefined)
    scopes.delete(agent)
    modeScopes.delete(agent)
    for (const fiber of fibers) {
      try {
        await fiber.dispose()
      } catch (error) {
        log.warn(`remote Agent tool cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  const onCreated = cordis.on('agent/created', async payload => {
    const agent = (payload as { agent?: AgentLike } | undefined)?.agent
    if (agent !== undefined) await attach(agent)
  })
  const onDisposed = cordis.on('agent/disposed', payload => {
    const agent = (payload as { agent?: AgentLike } | undefined)?.agent
    if (agent !== undefined) void detach(agent)
  })
  const onPresetSelected = cordis.on('agent-preset/selected', (sessionId, preset) => {
    if (stopping || preset === 'standard') return
    const agents = cordis.get('agents') as { get?(id: string): AgentLike | undefined; list?(): AgentLike[] } | undefined
    const agent = agents?.get?.(String(sessionId))
      ?? agents?.list?.().find(item => item.session.id === sessionId)
    if (agent === undefined) return
    // Do not await inside the selection notification: select() serializes on
    // the selection that emitted it. The tool guard closes that short window.
    const repair = selectRemoteMode(agent).catch(error => {
      log.warn(`could not restore Standard mode for remote Session ${agent.session.id ?? '?'}: ${error instanceof Error ? error.message : String(error)}`)
    })
    modeRepairs.add(repair)
    void repair.finally(() => { modeRepairs.delete(repair) })
  }, { global: true })
  try {
    const agents = cordis.get('agents') as { list?(): unknown[] } | undefined
    for (const agent of agents?.list?.() ?? []) {
      void attach(agent as AgentLike).catch(error => {
        log.warn(`could not route a live Agent to its remote workspace: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
  } catch (error) {
    log.warn(`could not scan live Agents for remote workspaces: ${error instanceof Error ? error.message : String(error)}`)
  }
  return async () => {
    stopping = true
    onCreated()
    onDisposed()
    onPresetSelected()
    await Promise.allSettled([...modeRepairs])
    await Promise.allSettled([...attaching.values()])
    await Promise.all([...new Set([...scopes.keys(), ...modeScopes.keys()])].map(async agent => await detach(agent)))
  }
}
