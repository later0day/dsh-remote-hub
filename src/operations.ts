/**
 * Hub-side Phase-2 stream router: sends text exec/file commands over the WSS
 * connection and collects binary stdout/stderr/file-data frames back, resolving
 * the MCP tool call to a plain JSON result once the stream completes.
 * @module dsh-remote-hub/operations
 */
import type { WebSocket } from 'ws'
import { randomUUID } from 'node:crypto'

const CHANNEL_STDOUT = 0x01
const CHANNEL_STDERR = 0x02
const CHANNEL_FILE_DATA = 0x03
const CHANNEL_PTY_OUTPUT = 0x04
const CHANNEL_PTY_INPUT = 0x05

interface ChannelBuffer { buf: Buffer[]; bytes: number; maxBytes: number; truncated: boolean }

interface PtySession {
  readonly streamId: number
  readonly ws: WebSocket
  buffer: Buffer[]
  cursor: number
  exited: boolean
  listeners: unknown[]
  timer: NodeJS.Timeout
  settleOpen(value: { streamId: number } | Error): void
}

export interface OperationHandle {
  readonly operationId: string
  readonly streamId: number
  sender(): void
}

type Operation = OperationHandle & {
  resolve(value: unknown): void
  reject(error: Error): void
  started: boolean
  stdout?: ChannelBuffer
  stderr?: ChannelBuffer
  outputMaxBytes?: number
  exitCode?: number | null
  truncated: boolean
  timer: NodeJS.Timeout
  /** File read/write extra info */
  path?: string
  received: number
  committed: boolean
  sha256?: string
  /** Accumulated file-data for file reads. */
  data?: ChannelBuffer
  abortSignal?: AbortSignal
  onAbort?: () => void
}

function deadline(seconds: number) { return Date.now() + seconds * 1000 }

function appendTail(target: ChannelBuffer, payload: Buffer): void {
  target.buf.push(payload)
  target.bytes += payload.byteLength
  while (target.bytes > target.maxBytes && target.buf.length > 0) {
    target.truncated = true
    const first = target.buf[0]!
    const excess = target.bytes - target.maxBytes
    if (first.byteLength <= excess) {
      target.buf.shift()
      target.bytes -= first.byteLength
    } else {
      target.buf[0] = first.subarray(excess)
      target.bytes -= excess
    }
  }
  // Tail retention may cut through the first UTF-8 code point. Discard its
  // continuation bytes rather than returning a replacement character.
  if (target.truncated) {
    while (target.buf.length > 0) {
      const first = target.buf[0]!
      let offset = 0
      while (offset < first.byteLength && (first[offset]! & 0xc0) === 0x80) offset += 1
      if (offset === 0) break
      target.bytes -= offset
      if (offset < first.byteLength) {
        target.buf[0] = first.subarray(offset)
        break
      }
      target.buf.shift()
    }
  }
}

const MAX_CHANNEL = 0x03

export class OperationRouter {
  private nextId = 0
  private readonly ops = new Map<string, Operation>()
  private readonly byStream = new Map<number, Operation>()
  private readonly pendingSends = new Map<string, () => void>()

  newStreamId(): number { return ++this.nextId }

  /** Create an exec operation and send the request frame. */
  sendExec(
    ws: WebSocket,
    command: string,
    options: { cwd?: string; env?: Record<string, string>; deadlineMs?: number; roots?: readonly string[]; scope?: string; maxBytes?: number; signal?: AbortSignal } = {},
    timeout: number = 60,
  ): Promise<unknown> {
    const opId = randomUUID()
    const streamId = this.newStreamId()
    const timer = setTimeout(() => this.cancel(ws, opId, new Error('exec timed out')), timeout * 1000)
    timer.unref()

    return new Promise((resolve, reject) => {
      const op: Operation = {
        operationId: opId, streamId, resolve, reject, started: false, truncated: false,
        sender: () => {}, received: 0, committed: false, timer,
        outputMaxBytes: options.maxBytes ?? 16 * 1024 * 1024,
        ...(options.signal === undefined ? {} : { abortSignal: options.signal }),
      }
      this.ops.set(opId, op)
      this.byStream.set(streamId, op)
      this.followAbort(ws, op)
      if (!this.ops.has(opId)) return
      ws.send(JSON.stringify({
        type: 'exec-request',
        streamId, operationId: opId, command,
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
        ...(options.env === undefined ? {} : { env: options.env }),
        ...(options.deadlineMs === undefined ? {} : { deadlineMs: options.deadlineMs }),
        maxOutputBytes: options.maxBytes ?? 16 * 1024 * 1024,
        ...(options.roots === undefined ? {} : { roots: options.roots }),
        ...(options.scope === undefined ? {} : { scope: options.scope }),
      }))
    })
  }

  /** Create a file-read operation and collect the binary file data. */
  sendFileRead(
    ws: WebSocket,
    path: string,
    options: { offset?: number; maxBytes?: number; roots?: readonly string[]; scope?: string; signal?: AbortSignal } = {},
    timeout: number = 60,
  ): Promise<unknown> {
    const opId = randomUUID()
    const streamId = this.newStreamId()
    const timer = setTimeout(() => this.cancel(ws, opId, new Error('file read timed out')), timeout * 1000)
    timer.unref()

    return new Promise((resolve, reject) => {
      const op: Operation = {
        operationId: opId, streamId, resolve, reject, started: false, truncated: false,
        sender: () => {}, received: 0, committed: false, timer, path,
        data: { buf: [], bytes: 0, maxBytes: options.maxBytes ?? 16 * 1024 * 1024, truncated: false },
        ...(options.signal === undefined ? {} : { abortSignal: options.signal }),
      }
      this.ops.set(opId, op)
      this.byStream.set(streamId, op)
      this.followAbort(ws, op)
      if (!this.ops.has(opId)) return
      ws.send(JSON.stringify({
        type: 'file-read-request',
        streamId, operationId: opId, path,
        offset: options.offset ?? 0,
        maxBytes: options.maxBytes ?? 1024 * 1024,
        ...(options.roots === undefined ? {} : { roots: options.roots }),
        ...(options.scope === undefined ? {} : { scope: options.scope }),
      }))
    })
  }

  /** Create a file-write operation: stream bytes as binary file-data frames. */
  sendFileWrite(
    ws: WebSocket,
    path: string,
    content: Buffer,
    options: { mode?: number; roots?: readonly string[]; scope?: string; signal?: AbortSignal } = {},
    timeout: number = 60,
  ): Promise<unknown> {
    const opId = randomUUID()
    const streamId = this.newStreamId()
    const timer = setTimeout(() => this.cancel(ws, opId, new Error('file write timed out')), timeout * 1000)
    timer.unref()

    return new Promise<unknown>((resolve, reject) => {
      const op: Operation = {
        operationId: opId, streamId, resolve, reject, started: false, truncated: false,
        sender: () => {}, received: 0, committed: false, timer, path,
        ...(options.signal === undefined ? {} : { abortSignal: options.signal }),
      }
      this.ops.set(opId, op)
      this.byStream.set(streamId, op)
      this.followAbort(ws, op)
      if (!this.ops.has(opId)) return
      ws.send(JSON.stringify({
        type: 'file-write-request',
        streamId, operationId: opId, path,
        size: content.byteLength,
        ...(options.mode === undefined ? {} : { mode: options.mode }),
        ...(options.roots === undefined ? {} : { roots: options.roots }),
        ...(options.scope === undefined ? {} : { scope: options.scope }),
      }))
      // Binary file-data frames are sent only after the daemon's
      // file-write-acceptance registers its listener, otherwise the frames can
      // arrive first and be dropped. Zero-byte writes are refused by the tool
      // layer, so at least one frame is always sent here.
      const sendData = () => {
        for (let offset = 0; offset < content.byteLength; offset += 0xffff) {
          const piece = content.subarray(offset, offset + 0xffff)
          const header = Buffer.allocUnsafe(7)
          header[0] = 3 // CHANNEL_FILE_DATA
          header.writeUInt32BE(streamId, 1)
          header.writeUInt16BE(piece.byteLength, 5)
          ws.send(Buffer.concat([header, piece]))
        }
        if (content.byteLength === 0) {
          const header = Buffer.allocUnsafe(7)
          header[0] = 3
          header.writeUInt32BE(streamId, 1)
          header.writeUInt16BE(0, 5)
          ws.send(header)
        }
      }
      if (op.started) sendData()
      else this.pendingSends.set(opId, sendData)
    })
  }

  /** Handle a text frame from the daemon. */
  acceptText(data: Buffer): void {
    let frame: Record<string, unknown>
    try { frame = JSON.parse(data.toString()) as Record<string, unknown> }
    catch { return }

    const opId = String(frame.operationId ?? '')
    const streamId = Number(frame.streamId ?? 0)
    // PTY frames are routed by streamId before operation lookup: PTY sessions
    // live in ptySessions, not in the operations table.
    if (frame.type === 'pty-opened' || frame.type === 'pty-error' || frame.type === 'pty-exit') {
      const ptyFrame = frame as unknown as { type: string; streamId: number; error?: string }
      if (frame.type === 'pty-opened' || frame.type === 'pty-error') {
        const session = this.ptySessions.get(streamId)
        if (session === undefined) return
        if (frame.type === 'pty-opened') session.settleOpen({ streamId })
        else session.settleOpen(new Error(String(ptyFrame.error ?? 'pty open failed')))
        return
      }
      this.finishPty(streamId)
      return
    }
    const op = streamId === 0 ? this.ops.get(opId) : this.byStream.get(streamId)
    if (op === undefined) return

    if (frame.type === 'exec-accepted') {
      op.started = true
      op.stdout = { buf: [], bytes: 0, maxBytes: op.outputMaxBytes ?? 16 * 1024 * 1024, truncated: false }
      op.stderr = { buf: [], bytes: 0, maxBytes: op.outputMaxBytes ?? 16 * 1024 * 1024, truncated: false }
      return
    }
    if (frame.type === 'exec-exit') {
      this.settle(op.operationId, null, frame)
      return
    }
    if (frame.type === 'file-read-result') {
      this.settle(op.operationId, null, frame)
      return
    }
    if (frame.type === 'file-write-accepted') {
      op.started = true
      const send = this.pendingSends.get(op.operationId)
      if (send !== undefined) { this.pendingSends.delete(op.operationId); send() }
      return
    }
    if (frame.type === 'file-write-result') {
      this.settle(op.operationId, null, frame)
      return
    }
  }

  /** Handle binary stdout/stderr/file-data frames from the daemon. */
  acceptBinary(src: Buffer): void {
    let offset = 0
    while (offset + 7 <= src.byteLength) {
      const length = src.readUInt16BE(offset + 5)
      if (src.byteLength < offset + 7 + length) break
      const channel = src[offset] ?? 1
      const streamId = src.readUInt32BE(offset + 1)
      const payload = src.subarray(offset + 7, offset + 7 + length)
      offset += 7 + length
      if (channel === CHANNEL_PTY_OUTPUT) {
        this.appendPtyOutput(streamId, payload)
        continue
      }
      const op = this.byStream.get(streamId)
      if (op === undefined) continue
      const target = channel === CHANNEL_STDOUT ? op.stdout : channel === CHANNEL_STDERR ? op.stderr : undefined
      if (target !== undefined) {
        appendTail(target, payload)
        if (target.truncated) op.truncated = true
      } else if (channel === CHANNEL_FILE_DATA) {
        op.received += payload.byteLength
        if (op.data !== undefined && op.received <= op.data.maxBytes) {
          op.data.buf.push(payload)
        }
      }
    }
  }

  // ---- Phase-3 PTY sessions ----

  private readonly ptySessions = new Map<number, PtySession>()

  /** Open a PTY on the daemon; resolves once the daemon confirms. */
  openPty(ws: WebSocket, options: { command?: string; cols?: number; rows?: number; cwd?: string; roots?: readonly string[]; scope?: string } = {}, timeout = 15): Promise<{ streamId: number }> {
    const streamId = this.newStreamId()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.ptySessions.delete(streamId); reject(new Error('pty open timed out')) }, timeout * 1000)
      timer.unref()
      const session: PtySession = {
        streamId, ws,
        buffer: [],
        cursor: 0,
        exited: false,
        listeners: [],
        timer,
        settleOpen: value => {
          clearTimeout(timer)
          if (this.ptySessions.get(streamId) !== session) return
          if (value instanceof Error) { this.ptySessions.delete(streamId); reject(value); return }
          resolve({ streamId })
        },
      }
      this.ptySessions.set(streamId, session)
      ws.send(JSON.stringify({ type: 'pty-open', streamId, ...options }))
    })
  }

  /** Write input to a PTY session as a binary pty-input frame. */
  writePty(streamId: number, data: string): boolean {
    const session = this.ptySessions.get(streamId)
    if (session === undefined || session.exited) return false
    const payload = Buffer.from(data, 'utf8')
    for (let offset = 0; offset < payload.byteLength; offset += 0xffff) {
      const piece = payload.subarray(offset, offset + 0xffff)
      const header = Buffer.allocUnsafe(7)
      header[0] = CHANNEL_PTY_INPUT
      header.writeUInt32BE(streamId, 1)
      header.writeUInt16BE(piece.byteLength, 5)
      session.ws.send(Buffer.concat([header, piece]))
    }
    if (payload.byteLength === 0) {
      const header = Buffer.allocUnsafe(7)
      header[0] = CHANNEL_PTY_INPUT
      header.writeUInt32BE(streamId, 1)
      header.writeUInt16BE(0, 5)
      session.ws.send(header)
    }
    return true
  }

  /** Collect output since the last drain; returns the new text. */
  drainPty(streamId: number): string {
    const session = this.ptySessions.get(streamId)
    if (session === undefined) throw new Error(`no pty session ${streamId}`)
    const fresh = session.buffer.slice(session.cursor)
    session.cursor = session.buffer.length
    return Buffer.concat(fresh).toString('utf8')
  }

  /** Resize a PTY session. */
  resizePty(streamId: number, cols: number, rows: number): void {
    const session = this.ptySessions.get(streamId)
    if (session === undefined) throw new Error(`no pty session ${streamId}`)
    session.ws.send(JSON.stringify({ type: 'pty-resize', streamId, cols, rows }))
  }

  /** Close a PTY session. */
  closePty(streamId: number): void {
    const session = this.ptySessions.get(streamId)
    if (session === undefined) throw new Error(`no pty session ${streamId}`)
    session.ws.send(JSON.stringify({ type: 'pty-close', streamId }))
  }

  /** List live PTY session ids. */
  ptyList(): readonly number[] { return [...this.ptySessions.keys()] }

  /** Reject every operation owned by a connection that is no longer usable. */
  close(error = new Error('remote host disconnected')): void {
    for (const opId of [...this.ops.keys()]) this.settle(opId, error, null)
    for (const session of [...this.ptySessions.values()]) {
      clearTimeout(session.timer)
      session.settleOpen(error)
      this.ptySessions.delete(session.streamId)
    }
  }

  /** Drop a PTY session's state (after pty-exit). */
  private finishPty(streamId: number): void {
    const session = this.ptySessions.get(streamId)
    if (session === undefined) return
    session.exited = true
    clearTimeout(session.timer)
    this.ptySessions.delete(streamId)
  }

  private appendPtyOutput(streamId: number, payload: Buffer): void {
    const session = this.ptySessions.get(streamId)
    if (session === undefined) return
    session.buffer.push(payload)
    if (session.buffer.length > 400) session.buffer.splice(0, session.buffer.length - 400)
  }

  private followAbort(ws: WebSocket, op: Operation): void {
    if (op.abortSignal === undefined) return
    const onAbort = () => {
      const reason = op.abortSignal?.reason
      this.cancel(ws, op.operationId, reason instanceof Error ? reason : new Error('operation aborted'))
    }
    op.onAbort = onAbort
    op.abortSignal.addEventListener('abort', onAbort, { once: true })
    if (op.abortSignal.aborted) onAbort()
  }

  private cancel(ws: WebSocket, opId: string, error: Error): void {
    const op = this.ops.get(opId)
    if (op === undefined) return
    try { ws.send(JSON.stringify({ type: 'stream-abort', streamId: op.streamId, operationId: op.operationId })) } catch { /* connection already closed */ }
    this.settle(opId, error, null)
  }

  private settle(opId: string, error: string | Error | null, terminal: Record<string, unknown> | null): void {
    const op = this.ops.get(opId)
    if (op === undefined) return
    this.ops.delete(opId)
    this.byStream.delete(op.streamId)
    this.pendingSends.delete(opId)
    clearTimeout(op.timer)
    if (op.abortSignal !== undefined && op.onAbort !== undefined) op.abortSignal.removeEventListener('abort', op.onAbort)
    if (error !== null) {
      op.reject(error instanceof Error ? error : new Error(error))
      return
    }
    if (terminal === null) return
    if (typeof terminal.error === 'string' && terminal.error.length > 0) {
      op.reject(new Error(terminal.error))
      return
    }
    if (terminal.type === 'exec-exit') {
      const stdout = op.stdout?.buf !== undefined && op.stdout.buf.length > 0 ? Buffer.concat(op.stdout.buf).toString('utf8') : ''
      const stderr = op.stderr?.buf !== undefined && op.stderr.buf.length > 0 ? Buffer.concat(op.stderr.buf).toString('utf8') : ''
      const hasChannelTruncation = typeof terminal.stdoutTruncated === 'boolean'
        && typeof terminal.stderrTruncated === 'boolean'
      op.resolve({
        operationId: opId,
        stdout, stderr,
        stdoutTruncated: op.stdout?.truncated === true || terminal.stdoutTruncated === true
          || (!hasChannelTruncation && terminal.truncated === true),
        stderrTruncated: op.stderr?.truncated === true || terminal.stderrTruncated === true
          || (!hasChannelTruncation && terminal.truncated === true),
        truncated: op.truncated || Boolean(terminal.truncated),
        exitCode: terminal.exitCode, signal: terminal.signal, timedOut: terminal.timedOut === true,
      })
    } else if (terminal.type === 'file-read-result') {
      const content = op.data !== undefined && op.data.buf.length > 0 ? Buffer.concat(op.data.buf) : Buffer.alloc(0)
      op.resolve({
        operationId: opId,
        bytes: op.received,
        truncated: Boolean(terminal.truncated),
        content: content.toString('base64'),
      })
    } else if (terminal.type === 'file-write-result') {
      op.resolve({
        operationId: opId,
        committed: Boolean(terminal.committed),
        sha256: terminal.sha256,
      })
    }
  }
}