/** Authenticated browser routes for remote-host administration views. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebServer } from '@deepseek-ai/dsh-host-webserver'
import { REMOTE_HOSTS_API_PATH, type RemoteHostsApiResponse, type RemoteHostView } from './hostsApi.ts'
import type { RemoteHub } from './hub.ts'
import {
  REMOTE_PROJECTS_API_PATH,
  REMOTE_PROJECTS_CREATE_API_PATH,
  type CreateRemoteProjectRequest,
  type CreateRemoteProjectResponse,
  type RemoteProjectsApiResponse,
} from './projectsApi.ts'
import type { RemoteProjectRegistry } from './remoteProjects.ts'
import type { HostView } from './types.ts'

/** Web server surface needed by the remote-host browser API. */
export type RemoteHubHttpServer = Pick<WebServer, 'register'>

function browserHost(host: HostView): RemoteHostView {
  return {
    id: host.id,
    label: host.label,
    state: host.state,
    generation: host.generation,
    lastHeartbeatAt: host.lastHeartbeatAt,
    remoteAddress: host.remoteAddress,
    os: host.os,
    arch: host.arch,
    hostname: host.hostname,
    capabilities: host.capabilities,
  }
}

/**
 * Register the authenticated remote-host list endpoint.
 * @param webServer - DSH Host Web server.
 * @param hub - Live remote-host registry.
 * @returns Route disposer.
 */
export function registerRemoteHostsRoute(webServer: RemoteHubHttpServer, hub: Pick<RemoteHub, 'listHosts'>): () => void {
  return webServer.register({
    kind: 'exact',
    path: REMOTE_HOSTS_API_PATH,
    auth: 'required',
    resource: async (_request, peer) => {
      if (peer?.principal.kind !== 'owner') return Response.json({ error: 'owner access required' }, { status: 403 })
      const body: RemoteHostsApiResponse = {
        hosts: hub.listHosts().map(browserHost),
      }
      return Response.json(body, { headers: { 'cache-control': 'no-store' } })
    },
  })
}

/** Register owner-only project listing and creation endpoints. */
export function registerRemoteProjectsRoutes(
  webServer: RemoteHubHttpServer,
  registry: Pick<RemoteProjectRegistry, 'browserViews' | 'createConnected'>,
  remoteRoots: readonly string[],
): () => void {
  const disposeList = webServer.register({
    kind: 'exact',
    path: REMOTE_PROJECTS_API_PATH,
    auth: 'required',
    resource: async (_request, peer) => {
      if (peer?.principal.kind !== 'owner') return Response.json({ error: 'owner access required' }, { status: 403 })
      const body: RemoteProjectsApiResponse = {
        projects: await registry.browserViews(),
        remoteRoots,
      }
      return Response.json(body, { headers: { 'cache-control': 'no-store' } })
    },
  })
  const disposeCreate = webServer.register({
    kind: 'exact',
    path: REMOTE_PROJECTS_CREATE_API_PATH,
    auth: 'required',
    handler: async (req, res, peer) => {
      if (peer?.principal.kind !== 'owner') {
        sendJson(res, 403, { error: 'owner access required' })
        return
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST', 'cache-control': 'no-store' })
        res.end()
        return
      }
      if (String(req.headers['content-type']).split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
        sendJson(res, 415, { error: 'content-type must be application/json' })
        return
      }
      let input: CreateRemoteProjectRequest
      try {
        input = parseCreateRemoteProject(await readBody(req))
      } catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : 'invalid request body' })
        return
      }
      try {
        const project = await registry.createConnected(input.hostId, input.remotePath, input.title)
        const body: CreateRemoteProjectResponse = { project }
        sendJson(res, 201, body)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'remote project creation failed'
        const status = /unknown host/u.test(message) ? 404
          : /already exists|disconnected| is offline| is revoked/u.test(message) ? 409
            : 400
        sendJson(res, status, { error: message })
      }
    },
  })
  return () => {
    disposeCreate()
    disposeList()
  }
}

function parseCreateRemoteProject(value: unknown): CreateRemoteProjectRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('body must be an object')
  const input = value as Record<string, unknown>
  const hostId = typeof input.hostId === 'string' ? input.hostId.trim() : ''
  const remotePath = typeof input.remotePath === 'string' ? input.remotePath.trim() : ''
  const title = typeof input.title === 'string' ? input.title.trim() : undefined
  if (hostId === '') throw new Error('hostId is required')
  if (remotePath === '') throw new Error('remotePath is required')
  if (title !== undefined && title.length > 200) throw new Error('title must be 200 characters or fewer')
  return { hostId, remotePath, ...(title === undefined || title === '' ? {} : { title }) }
}

async function readBody(req: IncomingMessage, maxBytes = 32 * 1024): Promise<unknown> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.byteLength
    if (size > maxBytes) throw new Error('request body is too large')
    chunks.push(bytes)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('invalid JSON')
  }
}

function sendJson(res: ServerResponse, status: number, body: object): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}
