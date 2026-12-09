/** Remote Agent tool backend over the daemon's outbound-WSS exec and file channels. */
import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import type { RemoteHub } from './hub.ts'
import { shellQuote } from './shell.ts'
import type { RemoteWorkspaceBinding } from './workspaceBindings.ts'

export interface RemoteStat {
  readonly type: 'dir' | 'file' | 'symlink' | 'other'
  readonly size: number
  readonly mtimeMs: number
  readonly mtimeIdentity?: string
}

export interface RemoteRunResult {
  readonly stdout: string
  readonly stderr: string
  readonly stdoutTruncated: boolean
  readonly stderrTruncated: boolean
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
  readonly aborted: boolean
}

export interface RemoteRunOptions {
  readonly cwd: string
  readonly timeoutMs: number
  readonly maxBytes: number
  readonly signal?: AbortSignal
}

interface ExecResult {
  readonly stdout?: string
  readonly stderr?: string
  readonly stdoutTruncated?: boolean
  readonly stderrTruncated?: boolean
  readonly truncated?: boolean
  readonly exitCode?: number | null
  readonly signal?: string | null
  readonly timedOut?: boolean
}

interface ReadResult {
  readonly content?: string
  readonly bytes?: number
  readonly truncated?: boolean
}

export type RemoteWriteCondition =
  | { readonly kind: 'absent' }
  | { readonly kind: 'sha256'; readonly value: string }

const STAT_SCRIPT = String.raw`
const fs = require('node:fs')
const target = process.argv[1]
try {
  const info = fs.statSync(target, { bigint: true })
  const type = info.isDirectory() ? 'directory' : info.isFile() ? (info.size === 0n ? 'regular empty file' : 'regular file') : 'other'
  process.stdout.write('__DSH_STAT__' + type + '\t' + String(info.size) + '\t' + String(Number(info.mtimeNs) / 1e9) + '\t' + String(info.mtimeNs) + '\n')
} catch (error) {
  if (error && error.code === 'ENOENT') process.exit(44)
  throw error
}
`

const PREPARE_PARENT_SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const [parentInput, rootInput] = process.argv.slice(1)
const root = fs.realpathSync(rootInput)
const contained = target => {
  const child = path.relative(root, target)
  return child === '' || (child !== '..' && !child.startsWith('..' + path.sep) && !path.isAbsolute(child))
}
let existing = parentInput
while (!fs.existsSync(existing)) {
  const next = path.dirname(existing)
  if (next === existing) break
  existing = next
}
if (!contained(fs.realpathSync(existing))) {
  process.stderr.write('parent resolves outside remote project root')
  process.exit(73)
}
fs.mkdirSync(parentInput, { recursive: true })
if (!contained(fs.realpathSync(parentInput))) {
  process.stderr.write('parent resolves outside remote project root')
  process.exit(73)
}
`

const CONDITIONAL_WRITE_SCRIPT = String.raw`
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const [tempInput, targetInput, rootInput, kind, expected] = process.argv.slice(1)
const root = fs.realpathSync(rootInput)
const parent = fs.realpathSync(path.dirname(targetInput))
if (root !== '/' && parent !== root && !parent.startsWith(root + '/')) throw new Error('target parent escaped the remote workspace')
const temp = fs.realpathSync(tempInput)
if (path.dirname(temp) !== parent) throw new Error('staged write escaped the target directory')
const target = path.join(parent, path.basename(targetInput))
const lock = target + '.dsh-write-lock'
let locked = false
try {
  try {
    fs.mkdirSync(lock)
  } catch (error) {
    if (!(error && error.code === 'EEXIST') || Date.now() - fs.statSync(lock).mtimeMs < 60_000) throw error
    fs.rmSync(lock, { recursive: true, force: true })
    fs.mkdirSync(lock)
  }
  locked = true
  if (kind === 'absent') {
    try {
      fs.lstatSync(target)
      throw new Error('target already exists')
    } catch (error) {
      if (!(error && error.code === 'ENOENT')) throw error
    }
  } else {
    const info = fs.lstatSync(target)
    if (!info.isFile()) throw new Error('target is no longer a regular file')
    const actual = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex')
    if (actual !== expected) throw new Error('target changed since it was read')
  }
  fs.renameSync(temp, target)
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error))
  process.exitCode = 73
} finally {
  try { fs.rmSync(temp, { force: true }) } catch {}
  if (locked) try { fs.rmdirSync(lock) } catch {}
}
`

function trimTail(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.byteLength <= maxBytes) return { text, truncated: false }
  let start = bytes.byteLength - maxBytes
  while (start < bytes.byteLength && ((bytes[start] ?? 0) & 0xc0) === 0x80) start += 1
  return { text: bytes.subarray(start).toString('utf8'), truncated: true }
}

export function versionOf(stat: RemoteStat): string {
  return `${String(stat.size)}:${stat.mtimeIdentity ?? String(stat.mtimeMs)}`
}

export class RemoteAgentBackend {
  constructor(
    private readonly hub: RemoteHub,
    private readonly binding: RemoteWorkspaceBinding,
  ) {}

  async stat(remotePath: string, signal?: AbortSignal): Promise<RemoteStat | undefined> {
    const marker = '__DSH_STAT__'
    const result = await this.run(
      `node -e ${shellQuote(STAT_SCRIPT)} -- ${shellQuote(remotePath)}`,
      { cwd: this.binding.remotePath, timeoutMs: 10_000, maxBytes: 8 * 1024, ...(signal === undefined ? {} : { signal }) },
    )
    if (result.exitCode === 44) return undefined
    if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `cannot stat "${remotePath}"`)
    const line = result.stdout.split('\n').find(value => value.startsWith(marker))
    if (line === undefined) throw new Error(`invalid stat response for "${remotePath}"`)
    const [description, rawSize, rawMtime, mtimeIdentity] = line.slice(marker.length).split('\t')
    const size = Number(rawSize)
    const mtimeMs = Number(rawMtime) * 1_000
    if (!Number.isFinite(size) || !Number.isFinite(mtimeMs)) throw new Error(`invalid stat response for "${remotePath}"`)
    const type = description === 'directory'
      ? 'dir'
      : description === 'regular file' || description === 'regular empty file'
        ? 'file'
        : description === 'symbolic link'
          ? 'symlink'
          : 'other'
    return { type, size, mtimeMs, ...(mtimeIdentity === undefined ? {} : { mtimeIdentity }) }
  }

  async readBytes(remotePath: string, maxBytes: number, signal?: AbortSignal): Promise<Buffer> {
    const raw = await this.hub.readFile(this.binding.hostId, remotePath, {
      maxBytes,
      scope: this.binding.remotePath,
      ...(signal === undefined ? {} : { signal }),
    }) as ReadResult
    if (raw.truncated === true || (raw.bytes ?? 0) > maxBytes) {
      throw new Error(`cannot read "${remotePath}": file exceeds ${String(maxBytes)} bytes`)
    }
    return Buffer.from(raw.content ?? '', 'base64')
  }

  async writeText(
    remotePath: string,
    content: string,
    condition: RemoteWriteCondition,
    signal?: AbortSignal,
  ): Promise<void> {
    const parent = posix.dirname(remotePath)
    const prepared = await this.run(
      `node -e ${shellQuote(PREPARE_PARENT_SCRIPT)} -- ${shellQuote(parent)} ${shellQuote(this.binding.remotePath)}`,
      {
      cwd: this.binding.remotePath,
      timeoutMs: 30_000,
      maxBytes: 8 * 1024,
      ...(signal === undefined ? {} : { signal }),
    })
    if (prepared.exitCode !== 0) throw new Error(prepared.stderr.trim() || `cannot create parent directory "${parent}"`)
    const temp = posix.join(parent, `.dsh-write-${randomUUID()}.tmp`)
    const staged = await this.hub.writeFile(this.binding.hostId, temp, Buffer.from(content, 'utf8'), {
      scope: this.binding.remotePath,
      ...(signal === undefined ? {} : { signal }),
    }) as { committed?: boolean }
    if (staged.committed !== true) throw new Error(`remote write could not be staged for "${remotePath}"`)
    let committed: RemoteRunResult
    try {
      committed = await this.run(
        `node -e ${shellQuote(CONDITIONAL_WRITE_SCRIPT)} -- ${shellQuote(temp)} ${shellQuote(remotePath)} ${shellQuote(this.binding.remotePath)} ${condition.kind} ${shellQuote(condition.kind === 'sha256' ? condition.value : '')}`,
        {
          cwd: this.binding.remotePath,
          timeoutMs: 30_000,
          maxBytes: 8 * 1024,
          ...(signal === undefined ? {} : { signal }),
        },
      )
    } finally {
      await this.run(
        `rm -f -- ${shellQuote(temp)}`,
        { cwd: this.binding.remotePath, timeoutMs: 10_000, maxBytes: 8 * 1024 },
      ).catch(() => undefined)
    }
    if (committed.exitCode !== 0) {
      const error = new Error(committed.stderr.trim() || `remote write condition failed for "${remotePath}"`) as Error & { code?: string }
      error.code = condition.kind === 'absent' ? 'FS_NOT_OBSERVED' : 'FS_STALE_VERSION'
      throw error
    }
  }

  async run(command: string, options: RemoteRunOptions): Promise<RemoteRunResult> {
    try {
      const raw = await this.hub.exec(this.binding.hostId, command, {
        cwd: options.cwd,
        scope: this.binding.remotePath,
        deadlineMs: options.timeoutMs,
        timeout: Math.max(1, Math.ceil(options.timeoutMs / 1_000) + 2),
        maxBytes: options.maxBytes,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      }) as ExecResult
      const stdout = trimTail(raw.stdout ?? '', options.maxBytes)
      const stderr = trimTail(raw.stderr ?? '', options.maxBytes)
      return {
        stdout: stdout.text,
        stderr: stderr.text,
        stdoutTruncated: stdout.truncated || raw.stdoutTruncated === true || raw.truncated === true,
        stderrTruncated: stderr.truncated || raw.stderrTruncated === true || raw.truncated === true,
        exitCode: typeof raw.exitCode === 'number' ? raw.exitCode : null,
        signal: typeof raw.signal === 'string' ? raw.signal : null,
        timedOut: raw.timedOut === true,
        aborted: false,
      }
    } catch (error) {
      if (options.signal?.aborted === true) {
        return {
          stdout: '', stderr: '', stdoutTruncated: false, stderrTruncated: false,
          exitCode: null, signal: null, timedOut: false, aborted: true,
        }
      }
      if (/timed out/iu.test(error instanceof Error ? error.message : String(error))) {
        return {
          stdout: '', stderr: '', stdoutTruncated: false, stderrTruncated: false,
          exitCode: null, signal: null, timedOut: true, aborted: false,
        }
      }
      throw error
    }
  }
}
