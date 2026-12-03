/**
 * Hub-side Phase-2 stream router: sends text exec/file commands over the WSS
 * connection and collects binary stdout/stderr/file-data frames back, resolving
 * the MCP tool call to a plain JSON result once the stream completes.
 * @module dsh-remote-hub/operations
 */
import type { WebSocket } from 'ws'
import { randomUUID } from 'node:crypto'

interface ChannelBuffer { buf: Buffer[]; bytes: number; maxBytes: number }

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
  exitCode?: number | null
  signal?: string
  truncated: boolean
  timer: NodeJS.Timeout
  /** File read/write extra info */
  path?: string
  received: number
  committed: boolean
  sha256?: string
  /** Accumulated file-data for file reads. */
  data?: ChannelBuffer
}

function deadline(seconds: number) { return Date.now() + seconds * 1000 }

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
    options: { cwd?: string; env?: Record<string, string>; deadlineMs?: number } = {},
    timeout: number = 60,
  ): Promise<unknown> {
    const opId = randomUUID()
    const streamId = this.newStreamId()
    const timer = setTimeout(() => this.settle(opId, 'exec timed out', null), timeout * 1000)
    timer.unref()

    return new Promise((resolve, reject) => {
      this.ops.set(opId, { operationId: opId, streamId, resolve, reject, started: false, truncated: false, sender: () => {}, received: 0, committed: false, timer })
      this.byStream.set(streamId, this.ops.get(opId)!)
      ws.send(JSON.stringify({
        type: 'exec-request',
        streamId, operationId: opId, command,
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
        ...(options.env === undefined ? {} : { env: options.env }),
        ...(options.deadlineMs === undefined ? {} : { deadlineMs: options.deadlineMs }),
      }))
    })
  }

  /** Create a file-read operation and collect the binary file data. */
  sendFileRead(
    ws: WebSocket,
    path: string,
    options: { offset?: number; maxBytes?: number } = {},
    timeout: number = 60,
  ): Promise<unknown> {
    const opId = randomUUID()
    const streamId = this.newStreamId()
    const timer = setTimeout(() => this.settle(opId, 'file read timed out', null), timeout * 1000)
    timer.unref()

    return new Promise((resolve, reject) => {
      this.ops.set(opId, { operationId: opId, streamId, resolve, reject, started: false, truncated: false, sender: () => {}, received: 0, committed: false, timer,
        path, data: { buf: [], bytes: 0, maxBytes: options.maxBytes ?? 16 * 1024 * 1024 } })
      this.byStream.set(streamId, this.ops.get(opId)!)
      ws.send(JSON.stringify({
        type: 'file-read-request',
        streamId, operationId: opId, path,
        offset: options.offset ?? 0,
        maxBytes: options.maxBytes ?? 1024 * 1024,
      }))
    })
  }

  /** Create a file-write operation: stream bytes as binary file-data frames. */
  sendFileWrite(
    ws: WebSocket,
    path: string,
    content: Buffer,
    options: { mode?: number } = {},
    timeout: number = 60,
  ): Promise<unknown> {
    const opId = randomUUID()
    const streamId = this.newStreamId()
    const timer = setTimeout(() => this.settle(opId, 'file write timed out', null), timeout * 1000)
    timer.unref()

    return new Promise<unknown>((resolve, reject) => {
      const op: Operation = { operationId: opId, streamId, resolve, reject, started: false, truncated: false, sender: () => {}, received: 0, committed: false, timer, path }
      this.ops.set(opId, op)
      this.byStream.set(streamId, op)
      ws.send(JSON.stringify({
        type: 'file-write-request',
        streamId, operationId: opId, path,
        size: content.byteLength,
        ...(options.mode === undefined ? {} : { mode: options.mode }),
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
    const op = streamId === 0 ? this.ops.get(opId) : this.byStream.get(streamId)
    if (op === undefined) return

    if (frame.type === 'exec-accepted') {
      op.started = true
      op.stdout = { buf: [], bytes: 0, maxBytes: 16 * 1024 * 1024 }
      op.stderr = { buf: [], bytes: 0, maxBytes: 16 * 1024 * 1024 }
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
      const op = this.byStream.get(streamId)
      if (op === undefined) continue
      const target = channel === 1 ? op.stdout : channel === 2 ? op.stderr : undefined
      if (target !== undefined) {
        const remaining = target.maxBytes - target.bytes
        if (remaining > 0) {
          const data = payload.byteLength > remaining ? payload.subarray(0, remaining) : payload
          target.buf.push(data)
          target.bytes += data.byteLength
        }
        if (target.bytes >= target.maxBytes) op.truncated = true
      } else if (channel === 3) {
        op.received += payload.byteLength
        if (op.data !== undefined && op.received <= op.data.maxBytes) {
          op.data.buf.push(payload)
        }
      }
    }
  }

  private settle(opId: string, error: string | null, terminal: Record<string, unknown> | null): void {
    const op = this.ops.get(opId)
    if (op === undefined) return
    this.ops.delete(opId)
    this.byStream.delete(op.streamId)
    clearTimeout(op.timer)
    if (error !== null) {
      op.reject(new Error(error))
      return
    }
    if (terminal === null) return
    if (terminal.type === 'exec-exit') {
      const stdout = op.stdout?.buf !== undefined && op.stdout.buf.length > 0 ? Buffer.concat(op.stdout.buf).toString('utf8') : ''
      const stderr = op.stderr?.buf !== undefined && op.stderr.buf.length > 0 ? Buffer.concat(op.stderr.buf).toString('utf8') : ''
      op.resolve({
        operationId: opId,
        stdout, stderr, truncated: op.truncated || Boolean(terminal.truncated),
        exitCode: terminal.exitCode, signal: terminal.signal,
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