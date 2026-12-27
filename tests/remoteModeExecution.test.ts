import { Context } from '@deepseek-ai/cordis'
import { createScope } from '@deepseek-ai/dsh-scope'
import type { Agent } from '@deepseek-ai/dsh-agent'
import ToolsService, { type ToolExecution } from '@deepseek-ai/dsh-tools'
import { describe, expect, it, vi } from 'vitest'
import type { RemoteProjectRegistry } from '../src/remoteProjects.ts'
import { mountRemoteAgentTools } from '../src/remoteAgentTools.ts'

describe('Alpha.2 real scoped tool guard', () => {
  it('retains a remote-only PTC denial after an already-live Session refuses recomposition', async () => {
    const root = new Context()
    await root.provide('systemPrompt', { tools: () => () => undefined } as never)
    await root.plugin(ToolsService)
    const remote = { session: { id: 'remote-locked', header: { cwd: '/bindings/remote' } } } as unknown as Agent
    await root.plugin({ name: 'agent-scope-test', inject: ['tools', 'systemPrompt'], apply(ctx) {
      Object.assign(remote, { ctx: createScope(ctx, remote).ctx })
    } })
    await root.provide('agents', { list: () => [remote] } as never)
    await root.provide('agentPresets', {
      composedPreset: () => 'ptc', serviceFor: () => ({}),
      select: async () => { throw new Error('agent-preset/locked') },
    } as never)
    const registry = { bindingForCwd: (cwd: string) => cwd === '/bindings/remote' ? { projectId: 'remote' } : undefined } as unknown as RemoteProjectRegistry
    const warn = vi.fn()
    let dispose!: () => Promise<void>
    try {
      await root.plugin({ name: 'guard-plugin-test', inject: ['agents', 'agentPresets'], apply(ctx) {
        dispose = mountRemoteAgentTools(ctx, registry, { info: vi.fn(), warn })
      } })
      await vi.waitFor(() => { expect(warn).toHaveBeenCalledWith(expect.stringContaining('agent-preset/locked')) })
      const execution = { name: 'run_code', agent: remote } as ToolExecution
      expect(root.tools.checkGuards(execution)?.reason).toMatch(/host-local PTC/)
      const local = { session: { id: 'local', header: { cwd: '/local' } } } as unknown as Agent
      expect(root.tools.checkGuards({ ...execution, agent: local })).toBeUndefined()
      await dispose()
      expect(root.tools.checkGuards(execution)).toBeUndefined()
    } finally { await root.fiber.dispose() }
  })
})
