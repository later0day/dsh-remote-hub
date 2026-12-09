/** Authenticated browser API for remote-project creation. */

/** Same-origin endpoint that lists remote projects and allowed remote roots. */
export const REMOTE_PROJECTS_API_PATH = '/plugins/dsh-remote-hub/projects'

/** Same-origin endpoint that creates one remote project. */
export const REMOTE_PROJECTS_CREATE_API_PATH = '/plugins/dsh-remote-hub/projects/create'

/** Remote project fields shown in the browser. */
export interface RemoteProjectBrowserView {
  readonly id: string
  readonly title: string
  readonly hostId: string
  readonly remotePath: string
  readonly createdAt: string
  /** Native DSH Workspace registered for this remote directory. */
  readonly workspaceId: string
  readonly connectionState: 'online' | 'offline' | 'revoked'
}

/** JSON returned by {@link REMOTE_PROJECTS_API_PATH}. */
export interface RemoteProjectsApiResponse {
  readonly projects: readonly RemoteProjectBrowserView[]
  readonly remoteRoots: readonly string[]
}

/** JSON accepted by {@link REMOTE_PROJECTS_CREATE_API_PATH}. */
export interface CreateRemoteProjectRequest {
  readonly hostId: string
  readonly remotePath: string
  readonly title?: string
}

/** JSON returned after creating a remote project. */
export interface CreateRemoteProjectResponse {
  readonly project: RemoteProjectBrowserView
}
