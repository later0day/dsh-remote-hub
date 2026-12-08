/** Browser-side polling owner for the authenticated remote-host list. */
import { REMOTE_HOSTS_API_PATH, type RemoteHostView } from '../hostsApi.ts'

export type { RemoteHostView } from '../hostsApi.ts'

const ABSENT_POLL_INTERVAL_MS = 15_000
const ABSENT_REQUEST_TIMEOUT_MS = 10_000

/** Stable snapshot consumed through the slot renderer's generated hook. */
export interface RemoteHostsSnapshot {
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly hosts: readonly RemoteHostView[]
  readonly refreshing: boolean
  readonly error?: string
}

/** Observable source accepted by the slot injection hooks compartment. */
export interface RemoteHostsSource {
  getSnapshot(): RemoteHostsSnapshot
  subscribe(listener: () => void): () => void
}

interface FetchResponse {
  readonly ok: boolean
  readonly status: number
  json(): Promise<unknown>
}

type FetchHosts = (input: string, init: {
  readonly credentials: 'same-origin'
  readonly headers: { readonly accept: 'application/json' }
  readonly signal: AbortSignal
}) => Promise<FetchResponse>

/** Resolve one plugin route under the page's reverse-proxy directory. */
export function pluginApiUrl(
  path: string,
  base: string = document.querySelector<HTMLBaseElement>('base[href]')?.href ?? document.baseURI,
): string {
  const directory = new URL(base)
  directory.search = ''
  directory.hash = ''
  if (!directory.pathname.endsWith('/')) directory.pathname += '/'
  return new URL(path.replace(/^\//u, ''), directory).toString()
}

/** Resolve the inventory route under the page's reverse-proxy directory. */
export function remoteHostsUrl(
  base: string = document.querySelector<HTMLBaseElement>('base[href]')?.href ?? document.baseURI,
): string {
  return pluginApiUrl(REMOTE_HOSTS_API_PATH, base)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function requiredString(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`remote host field ${key} must be a string`)
  return value
}

function optionalString(row: Record<string, unknown>, key: string): string | undefined {
  const value = row[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new Error(`remote host field ${key} must be a string`)
  return value
}

function parseHost(value: unknown): RemoteHostView {
  if (!isRecord(value)) throw new Error('remote host entry must be an object')
  const state = value.state
  if (state !== 'online' && state !== 'offline' && state !== 'revoked') {
    throw new Error('remote host state is invalid')
  }
  const generation = value.generation
  if (!Number.isSafeInteger(generation) || typeof generation !== 'number' || generation < 0) {
    throw new Error('remote host generation is invalid')
  }
  const capabilities = value.capabilities
  if (!Array.isArray(capabilities) || !capabilities.every(item => typeof item === 'string')) {
    throw new Error('remote host capabilities are invalid')
  }
  return {
    id: requiredString(value, 'id'),
    label: requiredString(value, 'label'),
    state,
    generation,
    lastHeartbeatAt: optionalString(value, 'lastHeartbeatAt'),
    remoteAddress: optionalString(value, 'remoteAddress'),
    os: requiredString(value, 'os'),
    arch: requiredString(value, 'arch'),
    hostname: requiredString(value, 'hostname'),
    capabilities: [...capabilities],
  }
}

/**
 * Parse the untrusted browser response before publishing it to React.
 * @param value - Decoded JSON response.
 * @returns Validated remote hosts.
 */
export function parseRemoteHostsResponse(value: unknown): readonly RemoteHostView[] {
  if (!isRecord(value) || !Array.isArray(value.hosts)) throw new Error('remote hosts response is invalid')
  return value.hosts.map(parseHost)
}

interface RemoteHostsControllerOptions {
  readonly pollIntervalMs: () => number
  readonly requestTimeoutMs: () => number
  readonly reportListenerError: (error: unknown) => void
}

const DEFAULT_OPTIONS: RemoteHostsControllerOptions = {
  pollIntervalMs: () => ABSENT_POLL_INTERVAL_MS,
  requestTimeoutMs: () => ABSENT_REQUEST_TIMEOUT_MS,
  reportListenerError: error => { console.error('remote-hub inventory listener failed', error) },
}

/** Own polling, request cancellation, and stable browser snapshots. */
export class RemoteHostsController {
  private snapshot: RemoteHostsSnapshot = { status: 'idle', hosts: [], refreshing: false }
  private readonly listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private abort: AbortController | undefined
  private request: Promise<void> | undefined
  private disposed = false

  readonly source: RemoteHostsSource = {
    getSnapshot: () => this.snapshot,
    subscribe: listener => {
      if (this.disposed) return () => undefined
      this.listeners.add(listener)
      if (this.listeners.size === 1) this.startPolling()
      let active = true
      return () => {
        if (!active) return
        active = false
        this.listeners.delete(listener)
        if (this.listeners.size === 0) this.stopPolling()
      }
    },
  }

  constructor(
    private readonly fetchHosts: FetchHosts = globalThis.fetch.bind(globalThis),
    private readonly resolveUrl: () => string = remoteHostsUrl,
    private readonly options: RemoteHostsControllerOptions = DEFAULT_OPTIONS,
  ) {}

  /** Start one refresh; concurrent callers share the active request. */
  readonly refresh = (): Promise<void> => {
    if (this.disposed) return Promise.resolve()
    if (this.request !== undefined) return this.request
    const request = this.load().finally(() => {
      if (this.request === request) this.request = undefined
    })
    this.request = request
    return request
  }

  /** Stop timers, requests, and publications. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.stopPolling()
    this.listeners.clear()
  }

  private startPolling(): void {
    this.schedulePoll()
    void this.refresh()
  }

  private schedulePoll(): void {
    if (this.disposed || this.listeners.size === 0 || this.timer !== undefined) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (this.disposed || this.listeners.size === 0) return
      void this.refresh()
      this.schedulePoll()
    }, this.options.pollIntervalMs())
  }

  private stopPolling(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    this.request = undefined
    this.abort?.abort()
  }

  private async load(): Promise<void> {
    this.abort?.abort()
    const abort = new AbortController()
    let timedOut = false
    const deadline = setTimeout(() => {
      timedOut = true
      abort.abort()
    }, this.options.requestTimeoutMs())
    this.abort = abort
    try {
      this.publish({
        ...this.snapshot,
        status: this.snapshot.hosts.length === 0 ? 'loading' : this.snapshot.status,
        refreshing: true,
        error: undefined,
      })
      if (this.disposed || abort.signal.aborted) return
      const response = await this.fetchHosts(this.resolveUrl(), {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal: abort.signal,
      })
      if (!response.ok) throw new Error(`remote hosts request failed with HTTP ${response.status}`)
      const hosts = parseRemoteHostsResponse(await response.json())
      if (abort.signal.aborted || this.disposed) return
      this.publish({
        status: 'ready',
        hosts,
        refreshing: false,
      })
    } catch (error) {
      if (this.disposed || (abort.signal.aborted && !timedOut)) return
      this.publish({
        ...this.snapshot,
        status: this.snapshot.hosts.length === 0 ? 'error' : 'ready',
        refreshing: false,
        error: timedOut
          ? 'remote hosts request timed out'
          : error instanceof Error ? error.message : String(error),
      })
    } finally {
      clearTimeout(deadline)
      if (this.abort === abort) this.abort = undefined
    }
  }

  private publish(snapshot: RemoteHostsSnapshot): void {
    if (this.disposed) return
    this.snapshot = snapshot
    for (const listener of [...this.listeners]) {
      try { listener() }
      catch (error) { this.options.reportListenerError(error) }
    }
  }
}
