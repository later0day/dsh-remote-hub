/** Join native Workspace identities to remote metadata without changing native selection semantics. */
import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { RemoteProjectBrowserView } from '../projectsApi.ts'
import type { RemoteHostView } from './remoteHostsController.ts'

export interface ProjectChoice {
  readonly workspaceId: WorkspaceView['workspaceId']
  readonly title: string
  readonly path: string
  readonly remote?: RemoteProjectBrowserView
  readonly hostLabel?: string
  readonly state?: RemoteProjectBrowserView['connectionState']
}

/** Use Workspace identity to join locations, and offer only online remote projects for selection. */
export function projectChoices(
  workspaces: readonly WorkspaceView[],
  projects: readonly RemoteProjectBrowserView[],
  hosts: readonly RemoteHostView[],
  query: string,
): ProjectChoice[] {
  const remoteByWorkspace = new Map(projects.map(project => [project.workspaceId, project]))
  const hostById = new Map(hosts.map(host => [host.id, host]))
  const terms = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  return workspaces.map(workspace => {
    const remote = remoteByWorkspace.get(workspace.workspaceId)
    const host = remote === undefined ? undefined : hostById.get(remote.hostId)
    return {
      workspaceId: workspace.workspaceId,
      title: workspace.title || remote?.title || workspace.path.split(/[\\/]/u).filter(Boolean).at(-1) || workspace.path,
      // A remote Workspace's local binding directory is an implementation detail, not its project path.
      path: remote?.remotePath ?? workspace.path,
      ...(remote === undefined ? {} : {
        remote,
        hostLabel: host?.label || remote.hostId,
        state: host?.state ?? remote.connectionState,
      }),
    }
  }).filter(choice => {
    if (choice.remote !== undefined && choice.state !== 'online') return false
    const text = [choice.title, choice.path, choice.hostLabel].join(' ').toLocaleLowerCase()
    return terms.every(term => text.includes(term))
  })
}

/** Preserve the hero owner's draft transfer, pending selection and native navigation. */
export function pickProject(choice: ProjectChoice, onPick: (id: WorkspaceView['workspaceId']) => void): boolean {
  if (choice.remote !== undefined && choice.state !== 'online') return false
  onPick(choice.workspaceId)
  return true
}
