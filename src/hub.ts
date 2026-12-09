/** Outbound-WSS device admission, heartbeat leases and online registry. */
import { randomBytes } from 'node:crypto'
import type { Duplex } from 'node:stream'
import type { IncomingMessage } from 'node:http'
import { WebSocket, WebSocketServer, type RawData } from 'ws'
import { parseClientFrame, verifyHello, type ChallengeFrame, type HelloFrame, type ServerFrame } from './protocol.ts'
import { OperationRouter } from './operations.ts'
import { RemoteHubStore } from './store.ts'
import { PROTOCOL_VERSION, WS_SUBPROTOCOL, type DaemonFacts, type HostRecord, type HostView } from './types.ts'
import type { ResolvedConfig } from './config.ts'

export const CLOSE_SUPERSEDED = 4001
export const CLOSE_HEARTBEAT_TIMEOUT = 4002
export const CLOSE_REVOKED = 4003
export const CLOSE_AUTH_FAILED = 4004
export const CLOSE_PROTOCOL_MISMATCH = 4005

interface Connection {
  readonly ws: WebSocket
  readonly host: HostRecord
  readonly router: OperationRouter
  readonly connectedAt: number
  readonly remoteAddress?: string
  lastHeartbeatAt: number
  lastHeartbeatSeq: number
  lastPongAt: number
}

export interface HubLogger {
  info(message: string): void
  warn(message: string): void
}

function rawText(data: RawData): string {
  if (typeof data === 'string') return data
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  return Buffer.concat(data).toString('utf8')
}

function factsOf(hello: HelloFrame): DaemonFacts {
  return {
    bootId: hello.bootId,
    daemonVersion: hello.daemonVersion,
    os: hello.os,
    arch: hello.arch,
    hostname: hello.hostname,
    capabilities: hello.capabilities,
  }
}

function remoteAddress(req: IncomingMessage): string | undefined {
  const forwarded = req.headers['x-forwarded-for']
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]
  return first?.trim() || req.socket.remoteAddress
}

export class RemoteHub {
  private readonly wss: WebSocketServer
  private readonly connections = new Map<string, Connection>()
  private readonly leaseTimer: NodeJS.Timeout
  private closed = false

  constructor(
    readonly store: RemoteHubStore,
    readonly config: ResolvedConfig,
    private readonly logger: HubLogger,
  ) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: config.maxPayloadBytes,
      perMessageDeflate: false,
      handleProtocols: protocols => protocols.has(WS_SUBPROTOCOL) ? WS_SUBPROTOCOL : false,
    })
    const sweepMs = Math.max(500, Math.min(config.heartbeatIntervalSeconds * 1000, 5_000))
    this.leaseTimer = setInterval(() => { this.sweepLeases() }, sweepMs)
    this.leaseTimer.unref()
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (this.closed) { socket.destroy(); return }
    const requested = String(req.headers['sec-websocket-protocol'] ?? '').split(',').map(value => value.trim())
    if (!requested.includes(WS_SUBPROTOCOL)) {
      const body = 'required WebSocket subprotocol is missing'
      socket.end(`HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nSec-WebSocket-Protocol: ${WS_SUBPROTOCOL}\r\nContent-Length: ${String(Buffer.byteLength(body))}\r\n\r\n${body}`)
      return
    }
    this.wss.handleUpgrade(req, socket, head, ws => { this.beginAdmission(ws, req) })
  }

  listHosts(): readonly HostView[] {
    return this.store.listHosts()
      .map(host => this.view(host))
      .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
  }

  getHost(id: string): HostView | undefined {
    const host = this.store.getHost(id)
    return host === undefined ? undefined : this.view(host)
  }

  revokeHost(id: string, reason?: string): HostView {
    const host = this.store.revokeHost(id, reason)
    const live = this.connections.get(id)
    if (live !== undefined) {
      this.send(live.ws, { type: 'error', code: 'revoked', message: 'device authorization was revoked' })
      live.ws.close(CLOSE_REVOKED, 'revoked')
    }
    return this.view(host)
  }

  /** Execute a command on a connected host and return stdout/stderr. */
  exec(hostId: string, command: string, options: { cwd?: string; env?: Record<string, string>; deadlineMs?: number; timeout?: number; scope?: string; maxBytes?: number; signal?: AbortSignal } = {}): Promise<unknown> {
    const live = this.connections.get(hostId)
    if (live === undefined) throw new Error(`host ${hostId} is not connected`)
    return live.router.sendExec(
      live.ws,
      command,
      { ...options, roots: this.config.remoteRoots },
      options.timeout ?? this.config.execTimeoutSeconds,
    )
  }

  /** Read a remote file under the configured roots; returns base64 content. */
  readFile(hostId: string, path: string, options: { offset?: number; maxBytes?: number; timeout?: number; scope?: string; signal?: AbortSignal } = {}): Promise<unknown> {
    const live = this.connections.get(hostId)
    if (live === undefined) throw new Error(`host ${hostId} is not connected`)
    return live.router.sendFileRead(
      live.ws,
      path,
      { ...options, roots: this.config.remoteRoots },
      options.timeout ?? this.config.execTimeoutSeconds,
    )
  }

  /** Open an interactive PTY on a connected host. */
  openPty(hostId: string, options: { command?: string; cols?: number; rows?: number; cwd?: string; scope?: string } = {}): Promise<{ streamId: number }> {
    const live = this.connections.get(hostId)
    if (live === undefined) throw new Error(`host ${hostId} is not connected`)
    return live.router.openPty(live.ws, { ...options, roots: this.config.remoteRoots })
  }

  /** Route PTY calls to a connected host's router. */
  pty(hostId: string): { write(streamId: number, data: string): boolean; drain(streamId: number): string; resize(streamId: number, cols: number, rows: number): void; close(streamId: number): void; list(): readonly number[] } {
    const live = this.connections.get(hostId)
    if (live === undefined) throw new Error(`host ${hostId} is not connected`)
    return {
      write: (streamId, data) => live.router.writePty(streamId, data),
      drain: streamId => live.router.drainPty(streamId),
      resize: (streamId, cols, rows) => live.router.resizePty(streamId, cols, rows),
      close: streamId => live.router.closePty(streamId),
      list: () => live.router.ptyList(),
    }
  }

  /** Write a remote file under the configured roots via atomic temp+rename. */
  writeFile(hostId: string, path: string, content: Buffer, options: { mode?: number; timeout?: number; scope?: string; signal?: AbortSignal } = {}): Promise<unknown> {
    const live = this.connections.get(hostId)
    if (live === undefined) throw new Error(`host ${hostId} is not connected`)
    return live.router.sendFileWrite(
      live.ws,
      path,
      content,
      { ...options, roots: this.config.remoteRoots },
      options.timeout ?? this.config.execTimeoutSeconds,
    )
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    clearInterval(this.leaseTimer)
    for (const connection of [...this.connections.values()]) {
      this.releaseConnection(connection)
      connection.ws.close(1001, 'server shutdown')
    }
    this.wss.close()
  }

  private beginAdmission(ws: WebSocket, req: IncomingMessage): void {
    const challenge: ChallengeFrame = {
      type: 'challenge', protocol: PROTOCOL_VERSION,
      challenge: randomBytes(32).toString('base64url'),
      serverTime: new Date().toISOString(),
    }
    const deadline = setTimeout(() => {
      this.send(ws, { type: 'error', code: 'hello-timeout', message: 'device hello did not arrive in time' })
      ws.close(CLOSE_AUTH_FAILED, 'hello timeout')
    }, this.config.helloTimeoutSeconds * 1000)
    deadline.unref()

    const fail = (code: number, reason: string, detail: string): void => {
      clearTimeout(deadline)
      this.send(ws, { type: 'error', code: reason, message: detail })
      ws.close(code, reason)
    }
    const onError = (error: Error): void => { this.logger.warn(`remote-hub WebSocket error before admission: ${error.message}`) }
    ws.on('error', onError)
    ws.once('message', data => {
      clearTimeout(deadline)
      let hello: HelloFrame
      try {
        const frame = parseClientFrame(rawText(data))
        if (frame === undefined || frame.type !== 'hello') throw new Error('first frame must be hello')
        hello = frame
      } catch (error) {
        fail(CLOSE_AUTH_FAILED, 'malformed-hello', error instanceof Error ? error.message : String(error))
        return
      }
      if (!verifyHello(challenge.challenge, hello)) {
        fail(CLOSE_AUTH_FAILED, 'invalid-signature', 'device challenge signature is invalid')
        return
      }
      try {
        const address = remoteAddress(req)
        const seen = {
          lastHeartbeatAt: new Date().toISOString(),
          ...(address === undefined ? {} : { remoteAddress: address }),
        }
        const host = hello.enrollmentToken === undefined
          ? this.store.activateHost(hello.deviceId as string, hello.publicKeyPem, factsOf(hello), seen)
          : this.store.registerHost(hello.enrollmentToken, hello.publicKeyPem, factsOf(hello), seen)
        this.admit(ws, host, address, onError)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const revoked = /revoked/u.test(message)
        fail(revoked ? CLOSE_REVOKED : CLOSE_AUTH_FAILED, revoked ? 'revoked' : 'authentication-failed', message)
      }
    })
    this.send(ws, challenge)
  }

  private admit(ws: WebSocket, host: HostRecord, address: string | undefined, admissionError: (error: Error) => void): void {
    const prior = this.connections.get(host.id)
    if (prior !== undefined && prior.ws !== ws) {
      prior.router.close(new Error(`host ${host.id} connection was superseded`))
      this.send(prior.ws, { type: 'error', code: 'superseded', message: 'a newer connection owns this device' })
      prior.ws.close(CLOSE_SUPERSEDED, 'superseded')
    }
    const now = Date.now()
    const connection: Connection = {
      ws, host, router: new OperationRouter(), connectedAt: now,
      ...(address === undefined ? {} : { remoteAddress: address }),
      lastHeartbeatAt: now, lastHeartbeatSeq: 0, lastPongAt: now,
    }
    this.connections.set(host.id, connection)
    ws.off('error', admissionError)
    ws.on('error', error => { this.logger.warn(`remote-hub ${host.id} WebSocket error: ${error.message}`) })
    ws.on('pong', () => { connection.lastPongAt = Date.now() })
    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer)
        connection.router.acceptBinary(buf)
        return
      }
      this.handleFrame(connection, rawText(data))
    })
    ws.once('close', () => { this.releaseConnection(connection) })
    this.send(ws, {
      type: 'welcome', protocol: PROTOCOL_VERSION,
      deviceId: host.id, generation: host.connectionGeneration,
      heartbeatIntervalMs: this.config.heartbeatIntervalSeconds * 1000,
      leaseMs: this.config.leaseSeconds * 1000,
      serverTime: new Date().toISOString(),
    })
    this.logger.info(`remote-hub host ${host.id} (${host.label}) online generation=${String(host.connectionGeneration)}`)
  }

  private handleFrame(connection: Connection, text: string): void {
    let frame
    try { frame = parseClientFrame(text) }
    catch (error) {
      if (error instanceof Error && /JSON|not an object/u.test(error.message)) {
        this.send(connection.ws, { type: 'error', code: 'malformed-frame', message: error.message })
        connection.ws.close(CLOSE_AUTH_FAILED, 'malformed frame')
        return
      }
      // Phase-2 unknown frame — let the operation router decide
      try { connection.router.acceptText(Buffer.from(text, 'utf8')) } catch { /* ignore */ }
      return
    }
    if (frame === undefined) {
      try { connection.router.acceptText(Buffer.from(text, 'utf8')) } catch { /* ignore */ }
      return
    }
    if (frame.type === 'heartbeat') {
      if (frame.generation !== connection.host.connectionGeneration || frame.bootId !== connection.host.bootId) {
        connection.ws.close(CLOSE_SUPERSEDED, 'stale generation')
        return
      }
      if (frame.seq <= connection.lastHeartbeatSeq) {
        // Cumulative ACK makes a retried heartbeat harmless.
        this.send(connection.ws, { type: 'heartbeat-ack', generation: frame.generation, seq: connection.lastHeartbeatSeq, serverTime: new Date().toISOString() })
        return
      }
      connection.lastHeartbeatSeq = frame.seq
      connection.lastHeartbeatAt = Date.now()
      this.send(connection.ws, { type: 'heartbeat-ack', generation: frame.generation, seq: frame.seq, serverTime: new Date().toISOString() })
      return
    }
    if (frame.type === 'pong') {
      connection.lastPongAt = Date.now()
      return
    }
    connection.ws.close(CLOSE_AUTH_FAILED, 'unknown frame after admission')
  }

  private sweepLeases(): void {
    const now = Date.now()
    for (const connection of this.connections.values()) {
      if (now - connection.lastHeartbeatAt > this.config.leaseSeconds * 1000) {
        // Lease state is authoritative even when the stopped/unreachable peer
        // cannot complete a WebSocket close handshake.
        this.releaseConnection(connection)
        this.send(connection.ws, { type: 'error', code: 'heartbeat-timeout', message: 'heartbeat lease expired' })
        connection.ws.close(CLOSE_HEARTBEAT_TIMEOUT, 'heartbeat timeout')
        const force = setTimeout(() => { if (connection.ws.readyState !== WebSocket.CLOSED) connection.ws.terminate() }, 1_000)
        force.unref()
        continue
      }
      if (connection.ws.readyState === WebSocket.OPEN) connection.ws.ping()
    }
  }

  private releaseConnection(connection: Connection): void {
    if (this.connections.get(connection.host.id) !== connection) return
    connection.router.close(new Error(`host ${connection.host.id} disconnected`))
    try {
      this.store.recordHostSeen(
        connection.host.id,
        new Date(connection.lastHeartbeatAt).toISOString(),
        connection.remoteAddress,
      )
    } catch (error) {
      this.logger.warn(`remote-hub could not persist last-seen state for ${connection.host.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
    this.connections.delete(connection.host.id)
  }

  private view(host: HostRecord): HostView {
    const connection = this.connections.get(host.id)
    const state = host.revokedAt !== undefined ? 'revoked' : connection === undefined ? 'offline' : 'online'
    return {
      id: host.id, label: host.label, state,
      generation: host.connectionGeneration,
      createdAt: host.createdAt, updatedAt: host.updatedAt,
      ...(connection === undefined
        ? {
            ...(host.lastHeartbeatAt === undefined ? {} : { lastHeartbeatAt: host.lastHeartbeatAt }),
            ...(host.remoteAddress === undefined ? {} : { remoteAddress: host.remoteAddress }),
          }
        : {
            connectedAt: new Date(connection.connectedAt).toISOString(),
            lastHeartbeatAt: new Date(connection.lastHeartbeatAt).toISOString(),
            ...(connection.remoteAddress === undefined ? {} : { remoteAddress: connection.remoteAddress }),
          }),
      bootId: host.bootId, daemonVersion: host.daemonVersion,
      os: host.os, arch: host.arch, hostname: host.hostname,
      capabilities: host.capabilities,
      ...(host.revokedAt === undefined ? {} : { revokedAt: host.revokedAt }),
      ...(host.revokedReason === undefined ? {} : { revokedReason: host.revokedReason }),
    }
  }

  private send(ws: WebSocket, frame: ServerFrame): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame))
  }
}
