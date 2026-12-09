/** Browser client for owner-authenticated remote-project routes. */
import {
  REMOTE_PROJECTS_API_PATH,
  REMOTE_PROJECTS_CREATE_API_PATH,
  type CreateRemoteProjectRequest,
  type RemoteProjectBrowserView,
  type RemoteProjectsApiResponse,
} from '../projectsApi.ts'
import { pluginApiUrl } from './remoteHostsController.ts'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function requiredString(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`remote project field ${key} must be a string`)
  return value
}

function parseProject(value: unknown): RemoteProjectBrowserView {
  if (!isRecord(value)) throw new Error('remote project entry must be an object')
  const connectionState = value.connectionState
  if (connectionState !== 'online' && connectionState !== 'offline' && connectionState !== 'revoked') {
    throw new Error('remote project connection state is invalid')
  }
  return {
    id: requiredString(value, 'id'),
    title: requiredString(value, 'title'),
    hostId: requiredString(value, 'hostId'),
    remotePath: requiredString(value, 'remotePath'),
    createdAt: requiredString(value, 'createdAt'),
    workspaceId: requiredString(value, 'workspaceId'),
    connectionState,
  }
}

/** Validate a remote-project listing response. */
export function parseRemoteProjectsResponse(value: unknown): RemoteProjectsApiResponse {
  if (!isRecord(value) || !Array.isArray(value.projects) || !Array.isArray(value.remoteRoots)
    || !value.remoteRoots.every(root => typeof root === 'string')) {
    throw new Error('remote projects response is invalid')
  }
  return {
    projects: value.projects.map(parseProject),
    remoteRoots: [...value.remoteRoots],
  }
}

/** Load remote projects and the configured roots available to the owner. */
export async function listRemoteProjects(signal?: AbortSignal): Promise<RemoteProjectsApiResponse> {
  const response = await fetch(pluginApiUrl(REMOTE_PROJECTS_API_PATH), {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
    signal,
  })
  if (!response.ok) throw new Error(await responseError(response, 'Could not load remote projects'))
  return parseRemoteProjectsResponse(await response.json())
}

/** Validate and persist one remote project through the Host plugin. */
export async function createRemoteProject(input: CreateRemoteProjectRequest, signal?: AbortSignal): Promise<RemoteProjectBrowserView> {
  const response = await fetch(pluginApiUrl(REMOTE_PROJECTS_CREATE_API_PATH), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  })
  if (!response.ok) throw new Error(await responseError(response, 'Could not create the remote project'))
  const value: unknown = await response.json()
  if (!isRecord(value)) throw new Error('remote project creation response is invalid')
  return parseProject(value.project)
}

async function responseError(response: Response, fallback: string): Promise<string> {
  try {
    const value: unknown = await response.json()
    return isRecord(value) && typeof value.error === 'string' ? value.error : fallback
  } catch {
    return fallback
  }
}
