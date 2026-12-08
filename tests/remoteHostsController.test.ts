import { describe, expect, it, vi } from 'vitest'
import { parseRemoteHostsResponse, remoteHostsUrl, RemoteHostsController } from '../src/client/remoteHostsController.ts'

const HOST = {
  id: 'host-1', label: 'Build host', state: 'online', generation: 3,
  lastHeartbeatAt: '2026-12-04T00:01:30.000Z', remoteAddress: '127.0.0.1',
  os: 'linux', arch: 'x64', hostname: 'builder', capabilities: ['exec-v1'],
} as const

function success(hosts: readonly unknown[] = [HOST]) {
  return { ok: true, status: 200, json: async () => ({ hosts }) }
}

describe('remote host route resolution', () => {
  it('preserves a proxy prefix whose page URL omits its trailing slash', () => {
    expect(remoteHostsUrl('https://example.test/dataops/proxy/3080?token=secret#section')).toBe(
      'https://example.test/dataops/proxy/3080/plugins/dsh-remote-hub/hosts',
    )
  })
})

describe('remote hosts response parser', () => {
  it('accepts complete host data', () => {
    expect(parseRemoteHostsResponse({ hosts: [HOST] })).toEqual([HOST])
  })

  it.each([
    null,
    {},
    { hosts: [{}] },
    { hosts: [{ ...HOST, state: 'missing' }] },
    { hosts: [{ ...HOST, capabilities: [1] }] },
  ])('rejects malformed browser data', value => {
    expect(() => parseRemoteHostsResponse(value)).toThrow()
  })
})

describe('RemoteHostsController', () => {
  it('publishes loading and ready snapshots', async () => {
    let resolveFetch: ((value: ReturnType<typeof success>) => void) | undefined
    const fetchHosts = vi.fn(() => new Promise<ReturnType<typeof success>>(resolve => { resolveFetch = resolve }))
    const controller = new RemoteHostsController(fetchHosts, () => '/base/plugins/dsh-remote-hub/hosts')
    const states: string[] = []
    const unsubscribe = controller.source.subscribe(() => { states.push(controller.source.getSnapshot().status) })
    const request = controller.refresh()
    expect(controller.source.getSnapshot()).toMatchObject({ status: 'loading', refreshing: true, hosts: [] })
    resolveFetch?.(success())
    await request
    expect(fetchHosts).toHaveBeenCalledWith('/base/plugins/dsh-remote-hub/hosts', expect.objectContaining({ credentials: 'same-origin' }))
    expect(controller.source.getSnapshot()).toMatchObject({ status: 'ready', refreshing: false, hosts: [HOST] })
    expect(states).toEqual(['loading', 'ready'])
    unsubscribe()
    controller.dispose()
  })

  it('retains loaded hosts when a later refresh fails', async () => {
    const fetchHosts = vi.fn()
      .mockResolvedValueOnce(success())
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) })
    const controller = new RemoteHostsController(fetchHosts, () => '/hosts')
    await controller.refresh()
    await controller.refresh()
    expect(controller.source.getSnapshot()).toMatchObject({
      status: 'ready', refreshing: false, hosts: [HOST], error: 'remote hosts request failed with HTTP 503',
    })
    controller.dispose()
  })

  it('times out a request that never completes', async () => {
    vi.useFakeTimers()
    try {
      const fetchHosts = vi.fn((_input: string, init: { signal: AbortSignal }) => new Promise<ReturnType<typeof success>>((_resolve, reject) => {
        init.signal.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')) })
      }))
      const controller = new RemoteHostsController(fetchHosts, () => '/hosts')
      const request = controller.refresh()
      await vi.advanceTimersByTimeAsync(10_000)
      await request
      expect(controller.source.getSnapshot()).toMatchObject({
        status: 'error', refreshing: false, error: 'remote hosts request timed out',
      })
      controller.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts a replacement request when remounted during abort', async () => {
    const fetchHosts = vi.fn((_input: string, init: { signal: AbortSignal }) => new Promise<ReturnType<typeof success>>((_resolve, reject) => {
      init.signal.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')) })
    }))
    const controller = new RemoteHostsController(fetchHosts, () => '/hosts')
    const unsubscribe = controller.source.subscribe(() => undefined)
    unsubscribe()
    const unsubscribeAgain = controller.source.subscribe(() => undefined)
    expect(fetchHosts).toHaveBeenCalledTimes(2)
    unsubscribeAgain()
    await Promise.resolve()
    controller.dispose()
  })

  it('contains a throwing subscriber and still notifies the others', async () => {
    const reportListenerError = vi.fn()
    const controller = new RemoteHostsController(
      vi.fn().mockResolvedValue(success()),
      () => '/hosts',
      { pollIntervalMs: () => 15_000, requestTimeoutMs: () => 10_000, reportListenerError },
    )
    const unsubscribeThrowing = controller.source.subscribe(() => { throw new Error('listener failed') })
    const listener = vi.fn()
    const unsubscribeListener = controller.source.subscribe(listener)
    await controller.refresh()
    expect(reportListenerError).toHaveBeenCalledWith(expect.objectContaining({ message: 'listener failed' }))
    expect(listener).toHaveBeenCalled()
    unsubscribeThrowing()
    unsubscribeListener()
    controller.dispose()
  })

  it('does not arm polling after synchronous disposal by a subscriber', () => {
    vi.useFakeTimers()
    try {
      const controller = new RemoteHostsController(
        vi.fn().mockResolvedValue(success()),
        () => '/hosts',
        { pollIntervalMs: () => 15_000, requestTimeoutMs: () => 10_000, reportListenerError: vi.fn() },
      )
      controller.source.subscribe(() => { controller.dispose() })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('aborts an active request when disposed', async () => {
    let aborted = false
    const fetchHosts = vi.fn((_input: string, init: { signal: AbortSignal }) => new Promise<ReturnType<typeof success>>((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        aborted = true
        reject(new DOMException('aborted', 'AbortError'))
      })
    }))
    const controller = new RemoteHostsController(fetchHosts, () => '/hosts')
    const request = controller.refresh()
    controller.dispose()
    await request
    expect(aborted).toBe(true)
  })
})
