import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebResourceRoute, WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { describe, expect, it, vi } from 'vitest'
import { REMOTE_HOSTS_API_PATH } from '../src/hostsApi.ts'
import { registerRemoteHostsRoute, registerRemoteProjectsRoutes, type RemoteHubHttpServer } from '../src/http.ts'
import { REMOTE_PROJECTS_API_PATH, REMOTE_PROJECTS_CREATE_API_PATH, type RemoteProjectBrowserView } from '../src/projectsApi.ts'
import type { HostView } from '../src/types.ts'

const HOST: HostView = {
  id: 'host-1', label: 'Build host', state: 'online', generation: 3,
  createdAt: '2026-12-04T00:00:00.000Z', updatedAt: '2026-12-04T00:01:00.000Z',
  connectedAt: '2026-12-04T00:01:00.000Z', lastHeartbeatAt: '2026-12-04T00:01:30.000Z',
  remoteAddress: '127.0.0.1', bootId: 'boot-1', daemonVersion: '0.1.0',
  os: 'linux', arch: 'x64', hostname: 'builder', capabilities: ['exec-v1'],
}

type Route = WebRoute | WebResourceRoute

function setup(): WebResourceRoute {
  let route: Route | undefined
  const webServer = {
    register(value: Route) { route = value; return () => undefined },
  } as RemoteHubHttpServer
  registerRemoteHostsRoute(webServer, { listHosts: () => [HOST] })
  if (route === undefined || !('resource' in route)) throw new Error('resource route was not registered')
  return route
}

describe('remote host browser route', () => {
  it('registers an authenticated exact resource with projected no-store JSON', async () => {
    const route = setup()
    expect(route).toMatchObject({ kind: 'exact', path: REMOTE_HOSTS_API_PATH, auth: 'required' })
    const denied = await route.resource(new Request(`http://localhost${REMOTE_HOSTS_API_PATH}`))
    expect(denied.status).toBe(403)
    const response = await route.resource(new Request(`http://localhost${REMOTE_HOSTS_API_PATH}`), ownerPeer())
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({
      hosts: [{
        id: 'host-1', label: 'Build host', state: 'online', generation: 3,
        lastHeartbeatAt: '2026-12-04T00:01:30.000Z', remoteAddress: '127.0.0.1',
        os: 'linux', arch: 'x64', hostname: 'builder', capabilities: ['exec-v1'],
      }],
    })
  })
})

const PROJECT: RemoteProjectBrowserView = {
  id: 'project-1', title: 'App', hostId: 'host-1', remotePath: '/workspace/app',
  createdAt: '2026-12-05T00:00:00.000Z', workspaceId: 'workspace-1', connectionState: 'online',
}

function setupProjectRoutes() {
  const routes: Route[] = []
  const disposers = [vi.fn(), vi.fn()]
  const webServer = {
    register(value: Route) {
      routes.push(value)
      return disposers[routes.length - 1] ?? vi.fn()
    },
  } as RemoteHubHttpServer
  const registry = {
    browserViews: vi.fn(async () => [PROJECT]),
    createConnected: vi.fn(async () => PROJECT),
  }
  const dispose = registerRemoteProjectsRoutes(webServer, registry, ['/workspace'])
  const list = routes.find((route): route is WebResourceRoute => route.path === REMOTE_PROJECTS_API_PATH && 'resource' in route)
  const create = routes.find((route): route is WebRoute => route.path === REMOTE_PROJECTS_CREATE_API_PATH && 'handler' in route)
  if (list === undefined || create === undefined) throw new Error('project routes were not registered')
  return { list, create, registry, dispose, disposers }
}

function ownerPeer(): NonNullable<Parameters<WebRoute['handler']>[2]> {
  return { principal: { kind: 'owner', id: 'owner' } } as unknown as NonNullable<Parameters<WebRoute['handler']>[2]>
}

function request(body: string, method = 'POST', contentType = 'application/json'): IncomingMessage {
  return {
    method,
    headers: { 'content-type': contentType },
    async *[Symbol.asyncIterator]() { yield Buffer.from(body) },
  } as unknown as IncomingMessage
}

function responseRecorder(): { response: ServerResponse; result: { status?: number; headers?: Record<string, string>; body?: string } } {
  const result: { status?: number; headers?: Record<string, string>; body?: string } = {}
  const response = {
    writeHead(status: number, headers: Record<string, string>) { result.status = status; result.headers = headers; return this },
    end(body?: string) { result.body = body },
  } as unknown as ServerResponse
  return { response, result }
}

describe('remote project browser routes', () => {
  it('lists projects for the owner and rejects another principal', async () => {
    const { list } = setupProjectRoutes()
    expect(list).toMatchObject({ kind: 'exact', path: REMOTE_PROJECTS_API_PATH, auth: 'required' })

    const denied = await list.resource(new Request(`http://localhost${REMOTE_PROJECTS_API_PATH}`), {
      principal: { kind: 'bearer', id: 'client' },
    } as unknown as Parameters<WebResourceRoute['resource']>[1])
    expect(denied.status).toBe(403)

    const response = await list.resource(new Request(`http://localhost${REMOTE_PROJECTS_API_PATH}`), ownerPeer())
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ projects: [PROJECT], remoteRoots: ['/workspace'] })
  })

  it('validates and creates a project for the owner', async () => {
    const { create, registry } = setupProjectRoutes()
    const { response, result } = responseRecorder()
    await create.handler(request('{"hostId":" host-1 ","remotePath":" /workspace/app ","title":" App "}'), response, ownerPeer())

    expect(registry.createConnected).toHaveBeenCalledWith('host-1', '/workspace/app', 'App')
    expect(result.status).toBe(201)
    expect(JSON.parse(result.body ?? '')).toEqual({ project: PROJECT })
  })

  it('rejects unauthorized, wrong-method, wrong-content-type, and invalid requests', async () => {
    const { create, registry } = setupProjectRoutes()
    const cases = [
      { req: request('{}'), peer: undefined, status: 403 },
      { req: request('{}', 'GET'), peer: ownerPeer(), status: 405 },
      { req: request('{}', 'POST', 'text/plain'), peer: ownerPeer(), status: 415 },
      { req: request('{bad'), peer: ownerPeer(), status: 400 },
      { req: request('{}'), peer: ownerPeer(), status: 400 },
    ]
    for (const testCase of cases) {
      const { response, result } = responseRecorder()
      await create.handler(testCase.req, response, testCase.peer)
      expect(result.status).toBe(testCase.status)
    }
    expect(registry.createConnected).not.toHaveBeenCalled()
  })

  it('maps creation failures and disposes both routes', async () => {
    const { create, registry, dispose, disposers } = setupProjectRoutes()
    for (const [message, status] of [['unknown host x', 404], ['host x is offline', 409], ['bad path', 400]] as const) {
      registry.createConnected.mockRejectedValueOnce(new Error(message))
      const { response, result } = responseRecorder()
      await create.handler(request('{"hostId":"host-1","remotePath":"/workspace/app"}'), response, ownerPeer())
      expect(result.status).toBe(status)
    }
    dispose()
    expect(disposers[0]).toHaveBeenCalledOnce()
    expect(disposers[1]).toHaveBeenCalledOnce()
  })
})
