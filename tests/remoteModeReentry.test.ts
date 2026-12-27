import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import type { RemoteProjectRegistry } from '../src/remoteProjects.ts'
import { mountRemoteAgentTools } from '../src/remoteAgentTools.ts'

const REMOTE = '/local/remote-workspaces/reentry'

// Real Cordis sibling contexts reproduce Alpha.2's cross-plugin selection
// notification. Its serialized selection queue must remain free to settle.
async function fixture(options: { local?: boolean; locked?: boolean; initialPtc?: boolean } = {}) {
  const root = new Context()
  let mode = options.initialPtc ? 'ptc' : 'standard'
  let selection = Promise.resolve('standard')
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let notify!: (id: string, preset: string) => void
  const guards: ((exec: { name: string; agent?: unknown }) => string | undefined)[] = []
  const session = { id: options.local ? 'local-session' : 'remote-session', header: { cwd: options.local ? '/local/project' : REMOTE } }
  const builtins = new Map(['read', 'write', 'edit', 'glob', 'grep', 'bash'].map(name => [name, { name, execute: vi.fn() }]))
  const agent = {
    session,
    ctx: {
      inject: (_deps: string[], install: (scope: unknown) => void) => {
        install({
          tools: {
            get: (name: string) => builtins.get(name),
            register: () => () => undefined,
            restrict: () => () => undefined,
            guard: (guard: (exec: { name: string; agent?: unknown }) => string | undefined) => { guards.push(guard); return () => undefined },
          },
          systemPrompt: { getSectionOrder: () => 50, section: () => undefined },
        })
        return Object.assign(Promise.resolve(), { dispose: vi.fn(async () => undefined) })
      },
    },
  }
  const select = vi.fn((_agent: unknown, preset: string) => {
    const next = selection.then(async () => {
      if (preset === 'standard') {
        await held
        if (options.locked) throw new Error('agent-preset/locked')
      }
      mode = preset
      notify(session.id, preset)
      return preset
    })
    selection = next.catch(() => mode)
    return next
  })
  await root.provide('agents', { get: (id: string) => id === session.id ? agent : undefined, list: () => [agent] } as never)
  await root.provide('agentPresets', {
    composedPreset: () => mode,
    serviceFor: () => mode === 'ptc' ? {} : undefined,
    select,
  } as never)
  const registry = {
    bindingForCwd: (cwd: string | undefined) => cwd === REMOTE ? {
      projectId: 'reentry', localPath: REMOTE, remotePath: '/workspace/app', hostId: 'host', title: 'Reentry',
    } : undefined,
    hub: { getHost: () => ({ label: 'Test host' }) },
  } as unknown as RemoteProjectRegistry
  const warn = vi.fn()
  let dispose!: () => Promise<void>
  await root.plugin({ name: 'remote-hub-test', inject: ['agents', 'agentPresets'], apply(ctx) {
    dispose = mountRemoteAgentTools(ctx, registry, { info: vi.fn(), warn })
  } })
  await root.plugin({ name: 'preset-notifier-test', apply(ctx) {
    notify = (id, preset) => { (ctx as unknown as { emit(event: string, ...args: unknown[]): void }).emit('agent-preset/selected', id, preset) }
  } })
  await vi.waitFor(() => { expect(guards.length).toBe(options.local ? 0 : 1) })
  return {
    agent, guards, select, release, warn, mode: () => mode,
    close: async () => { release(); await dispose(); await root.fiber.dispose() },
  }
}

describe('remote mode selection after blank Session reuse', () => {
  it('restores Standard after the native controller reapplies its PTC default, without deadlocking selection', async () => {
    const f = await fixture()
    try {
      await f.select(f.agent, 'ptc')
      expect(f.mode()).toBe('ptc')
      expect(f.guards[0]!({ name: 'run_code', agent: f.agent })).toMatch(/host-local PTC/)
      expect(f.guards[0]!({ name: 'read', agent: f.agent })).toMatch(/host-local PTC/)
      f.release()
      await vi.waitFor(() => { expect(f.mode()).toBe('standard') })
      expect(f.guards[0]!({ name: 'read', agent: f.agent })).toBeUndefined()
      expect(f.guards[0]!({ name: 'run_code', agent: f.agent })).toMatch(/host-local PTC/)
      await f.select(f.agent, 'ptc')
      await vi.waitFor(() => { expect(f.mode()).toBe('standard') })
      expect(f.select.mock.calls.filter(([, preset]) => preset === 'standard')).toHaveLength(2)
    } finally { await f.close() }
  })

  it('keeps PTC execution denied when a started Session refuses the correction', async () => {
    const f = await fixture({ locked: true })
    try {
      await f.select(f.agent, 'ptc')
      f.release()
      await vi.waitFor(() => { expect(f.warn).toHaveBeenCalledWith(expect.stringContaining('agent-preset/locked')) })
      expect(f.mode()).toBe('ptc')
      expect(f.guards[0]!({ name: 'run_code', agent: f.agent })).toMatch(/new Standard-mode session/)
    } finally { await f.close() }
  })

  it('leaves local PTC Sessions and tools unchanged', async () => {
    const f = await fixture({ local: true })
    try {
      await f.select(f.agent, 'ptc')
      expect(f.mode()).toBe('ptc')
      expect(f.select).toHaveBeenCalledOnce()
      expect(f.guards).toHaveLength(0)
    } finally { await f.close() }
  })

  it('guards an already-live locked PTC Session even when hot-load routing cannot recompose it', async () => {
    const f = await fixture({ locked: true, initialPtc: true })
    try {
      expect(f.guards[0]!({ name: 'run_code', agent: f.agent })).toMatch(/host-local PTC/)
      f.release()
      await vi.waitFor(() => { expect(f.warn).toHaveBeenCalledWith(expect.stringContaining('agent-preset/locked')) })
      expect(f.mode()).toBe('ptc')
      expect(f.guards[0]!({ name: 'run_code', agent: f.agent })).toMatch(/host-local PTC/)
    } finally { await f.close() }
  })
})
