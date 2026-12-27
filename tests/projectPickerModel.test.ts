import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { describe, expect, it, vi } from 'vitest'
import { pickProject, projectChoices } from '../src/client/projectPickerModel.ts'
import type { RemoteProjectBrowserView } from '../src/projectsApi.ts'
import type { RemoteHostView } from '../src/client/remoteHostsController.ts'

const workspaces = [
  { workspaceId: 'local', title: 'Website', path: '/work/local-website' },
  { workspaceId: 'remote-a', title: 'Website', path: '/private/binding-a' },
  { workspaceId: 'remote-b', title: 'API', path: '/private/binding-b' },
] as WorkspaceView[]
const projects: RemoteProjectBrowserView[] = [
  { id: 'project-a', workspaceId: 'remote-a', title: 'Website', hostId: 'host-a', remotePath: '/srv/website', connectionState: 'online', createdAt: '2026-01-01T00:00:00Z' },
  { id: 'project-b', workspaceId: 'remote-b', title: 'API', hostId: 'host-b', remotePath: '/srv/api', connectionState: 'offline', createdAt: '2026-01-01T00:00:00Z' },
]
const hosts = [
  { id: 'host-a', label: 'Build machine', state: 'online' },
  { id: 'host-b', label: 'Test machine', state: 'offline' },
] as RemoteHostView[]

describe('local and remote project choices', () => {
  it('joins by native Workspace identity even when local and remote names match', () => {
    const choices = projectChoices(workspaces, projects, hosts, '')
    expect(choices.map(choice => [choice.workspaceId, choice.remote?.id])).toEqual([
      ['local', undefined], ['remote-a', 'project-a'],
    ])
    expect(choices[1]).toMatchObject({ path: '/srv/website', hostLabel: 'Build machine', state: 'online' })
    expect(JSON.stringify(choices)).not.toContain('/private/binding')
  })

  it('searches native titles, actual project paths and host labels together', () => {
    expect(projectChoices(workspaces, projects, hosts, 'WEBSITE').map(choice => choice.workspaceId)).toEqual(['local', 'remote-a'])
    expect(projectChoices(workspaces, projects, hosts, 'build /srv').map(choice => choice.workspaceId)).toEqual(['remote-a'])
    expect(projectChoices(workspaces, projects, hosts, 'test')).toEqual([])
    expect(projectChoices(workspaces, projects, hosts, '/srv/api')).toEqual([])
    expect(projectChoices(workspaces, projects, hosts, 'missing')).toEqual([])
  })

  it.each(['offline', 'revoked'] as const)('hides %s remote projects using current host state while retaining same-named local projects', state => {
    const choices = projectChoices(workspaces, projects, [{ ...hosts[0]!, state }], '')
    expect(choices.map(choice => choice.workspaceId)).toEqual(['local'])
  })

  it('shows a reconnected remote project again without changing its Workspace identity', () => {
    const choices = projectChoices(workspaces, projects, [{ ...hosts[1]!, state: 'online' }], 'API')
    expect(choices).toHaveLength(1)
    expect(choices[0]).toMatchObject({ workspaceId: 'remote-b', remote: { id: 'project-b' }, state: 'online' })
  })

  it('keeps known remote classification when host metadata is unavailable', () => {
    const choice = projectChoices(workspaces, projects, [], '')[1]!
    expect(choice.remote?.id).toBe('project-a')
    expect(choice.path).toBe('/srv/website')
    expect(choice.hostLabel).toBe('host-a')
    expect(projectChoices(workspaces, projects, [], '').some(item => item.workspaceId === 'remote-b')).toBe(false)
  })

  it('does not expose orphaned remote records as selectable native Workspaces', () => {
    expect(projectChoices([], projects, hosts, '')).toEqual([])
  })

  it('preserves the native owner callback for both locations, including its draft transfer', () => {
    const onPick = vi.fn()
    const choices = projectChoices(workspaces, projects, hosts, '')
    expect(pickProject(choices[0]!, onPick)).toBe(true)
    expect(onPick).toHaveBeenLastCalledWith('local')
    expect(pickProject(choices[1]!, onPick)).toBe(true)
    expect(onPick).toHaveBeenLastCalledWith('remote-a')
    // A click queued before a disconnect must still be refused by the selection guard.
    expect(pickProject({ ...choices[1]!, state: 'offline' }, onPick)).toBe(false)
    expect(pickProject({ ...choices[1]!, state: 'revoked' }, onPick)).toBe(false)
    expect(onPick).toHaveBeenCalledTimes(2)
  })
})
