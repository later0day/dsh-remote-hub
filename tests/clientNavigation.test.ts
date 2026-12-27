import type { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/client/index.tsx'
import { WorkspaceProjectPicker, type WorkspaceProjectPickerInjected } from '../src/client/WorkspaceProjectPicker.tsx'

vi.mock('../src/client/WorkspaceProjectPicker.tsx', () => ({ WorkspaceProjectPicker: () => null }))
vi.mock('../src/client/RemoteHostsSection.tsx', () => ({ RemoteHostsSection: () => null }))

function setup() {
  let directoryAvailable = true
  const registrations: { options: Record<string, unknown>; component: unknown }[] = []
  const cleanup: (() => void)[] = []
  const createWorkspace = vi.fn(async ({ path }: { path: string }) => ({ workspaceId: 'native-workspace', path }))
  const directoryListener = vi.fn(() => () => {})
  const ctx = {
    effect: (effect: () => (() => void)) => { cleanup.push(effect()) },
    locale: { register: vi.fn(() => () => {}) },
    slots: {
      inject: vi.fn((_slot: string, register: () => unknown) => register()),
      register: (options: Record<string, unknown>, component: unknown) => {
        registrations.push({ options, component })
        return () => {}
      },
      entriesOfSlot: (name: string) => name === 'conversation.hero.workspace.directoryFlow' && directoryAvailable ? [{}] : [],
      subscribe: directoryListener,
    },
    workspaces: { create: createWorkspace },
  }
  apply(ctx as unknown as Context, {
    browserPollSeconds: { get: () => 15 },
    browserRequestTimeoutSeconds: { get: () => 10 },
  } as Parameters<typeof apply>[1])
  const picker = registrations.find(row => row.options.name === 'conversation.hero.workspace')!
  const injected = (picker.options.inject as () => WorkspaceProjectPickerInjected)()
  return { ctx, registrations, picker, injected, createWorkspace, directoryListener, cleanup,
    directory: (available: boolean) => { directoryAvailable = available } }
}

describe('unified native project selection', () => {
  it('replaces only the native workspace menu and preserves the detailed host settings', () => {
    const { ctx, registrations, picker, cleanup } = setup()
    expect(ctx.slots.inject.mock.calls.map(([slot]) => slot)).toEqual([
      'settings.remoteConnection.extensions', 'conversation.hero.workspace',
    ])
    expect(picker.component).toBe(WorkspaceProjectPicker)
    expect(picker.options.priority).toBe(-100)
    // The original slot owns its directory-flow declaration. A replacement must not redeclare it.
    expect(picker.options.children).toBeUndefined()
    expect(registrations.map(row => row.options.name)).not.toContain('main')
    expect(registrations.map(row => row.options.name)).not.toContain('sidebar.panellist')
    for (const dispose of cleanup) dispose()
  })

  it('adopts a local directory through the public native Workspace controller', async () => {
    const { injected, createWorkspace, cleanup } = setup()
    const workspace = await injected.createWorkspace('/workspace/local-project')
    expect(createWorkspace).toHaveBeenCalledExactlyOnceWith({ path: '/workspace/local-project' })
    expect(workspace.workspaceId).toBe('native-workspace')
    createWorkspace.mockRejectedValueOnce(new Error('directory unavailable'))
    await expect(injected.createWorkspace('/unavailable')).rejects.toThrow('directory unavailable')
    for (const dispose of cleanup) dispose()
  })

  it('tracks directory-picker availability without private registry or DOM access', () => {
    const { injected, directory, directoryListener, cleanup } = setup()
    const source = injected.hooks.directoryAvailable
    expect(source.getSnapshot()).toBe(true)
    directory(false)
    expect(source.getSnapshot()).toBe(false)
    const listener = () => {}
    source.subscribe(listener)()
    expect(directoryListener).toHaveBeenCalledWith('conversation.hero.workspace.directoryFlow', listener)
    for (const dispose of cleanup) dispose()
  })
})
