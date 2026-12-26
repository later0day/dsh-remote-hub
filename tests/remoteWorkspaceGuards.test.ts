import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { WorkspaceFileScope } from '@deepseek-ai/dsh-api-workspace-files'
import type { RemoteProjectRegistry } from '../src/remoteProjects.ts'
import { denyingSubprocessRuntime, mountRemoteWorkspaceGuards } from '../src/remoteWorkspaceGuards.ts'

interface AgentLike {
  readonly id?: string
  readonly session: {
    readonly id?: string
    readonly header: { readonly cwd?: string }
  }
  readonly ctx: {
    provide(name: string, value: unknown): (() => Promise<void>) & PromiseLike<() => Promise<void>>
    fiber: { ctx: unknown }
  }
}

const REMOTE_ROOT = '/local/remote-workspaces'
const REMOTE_CWD = `${REMOTE_ROOT}/project-1`

function registry(): RemoteProjectRegistry {
  return {
    ownsLocalWorkspacePath: (path: string | undefined) => path === REMOTE_ROOT || path?.startsWith(`${REMOTE_ROOT}/`) === true,
  } as unknown as RemoteProjectRegistry
}

function guardFixture(scopeRoot = REMOTE_CWD, roots: WorkspaceFileScope['roots'] = [{ host: { kind: 'local' }, rootDir: scopeRoot }]) {
  const listeners = new Map<string, (...args: unknown[]) => unknown>()
  const listenerOptions = new Map<string, unknown>()
  let lookup: ((sessionId: string) => Promise<unknown>) | undefined
  const lookupDispose = vi.fn(async () => undefined)
  const close = vi.fn(async () => undefined)
  const ctx = {
    typert: {
      lookups: {
        configure: vi.fn((_key: string, resolver: (sessionId: string) => Promise<unknown>) => {
          lookup = resolver
          return lookupDispose
        }),
      },
    },
    workspaceFiles: {
      scopeOf: vi.fn(async (sessionId: string) => ({ sessionId, roots })),
    },
    terminalController: {
      list: vi.fn(() => [{ id: 'terminal-1' }]),
      close,
    },
    on: (event: string, listener: (...args: unknown[]) => unknown, options?: unknown) => {
      listeners.set(event, listener)
      listenerOptions.set(event, options)
      return () => { listeners.delete(event); listenerOptions.delete(event) }
    },
    get: () => ({ list: () => [] }),
  } as unknown as Context
  const dispose = mountRemoteWorkspaceGuards(ctx, registry(), { warn: vi.fn() })
  return { listeners, listenerOptions, lookup: () => lookup, lookupDispose, close, dispose }
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined
}

describe('remote workspace Files guard', () => {
  it('denies every scope in the reserved placeholder namespace without consulting metadata', async () => {
    const fixture = guardFixture()

    await expect(fixture.lookup()?.('session-1')).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === 'remote-hub/files-unavailable',
    )
    await fixture.dispose()
    expect(fixture.lookupDispose).toHaveBeenCalledOnce()
  })

  it('passes local workspace scopes through unchanged', async () => {
    const fixture = guardFixture('/srv/local-project')

    await expect(fixture.lookup()?.('session-local')).resolves.toEqual({
      sessionId: 'session-local',
      roots: [{ host: { kind: 'local' }, rootDir: '/srv/local-project' }],
    })
    await fixture.dispose()
  })

  it('denies a cold Session when any local root belongs to the reserved namespace', async () => {
    const fixture = guardFixture('/srv/local-project', [
      { host: { kind: 'exec-host', id: 'remote-host' }, rootDir: '/srv/remote-project' },
      { host: { kind: 'local' }, rootDir: '/srv/local-project' },
      { host: { kind: 'local' }, rootDir: REMOTE_CWD },
    ])
    await expect(fixture.lookup()?.('session-cold')).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === 'remote-hub/files-unavailable',
    )
    await fixture.dispose()
  })

  it('keeps a verified execution host distinct from a matching local placeholder path', async () => {
    const roots: WorkspaceFileScope['roots'] = [{ host: { kind: 'exec-host', id: 'ssh-project' }, rootDir: REMOTE_CWD }]
    const fixture = guardFixture(REMOTE_CWD, roots)
    await expect(fixture.lookup()?.('session-ssh')).resolves.toEqual({ sessionId: 'session-ssh', roots })
    await fixture.dispose()
  })

  it('globally denies Better Sidebar before local I/O and retains the remote Session identity', async () => {
    const fixture = guardFixture()
    const access = fixture.listeners.get('dsh-better-sidebar/workspace-access')
    const next = vi.fn(async () => true as const)

    expect(fixture.listenerOptions.get('dsh-better-sidebar/workspace-access')).toEqual({ global: true })
    await expect(access?.(
      { sessionId: 'session-remote', cwd: '/workspace/app', workspaceRoot: REMOTE_CWD },
      next,
    )).rejects.toSatisfy((error: unknown) => errorCode(error) === 'remote-hub/files-unavailable')
    expect(next).not.toHaveBeenCalled()

    await expect(access?.(
      { sessionId: 'session-remote', cwd: '/srv/looks-local-now' },
      next,
    )).rejects.toSatisfy((error: unknown) => errorCode(error) === 'remote-hub/files-unavailable')
    expect(next).not.toHaveBeenCalled()

    await expect(access?.(
      { sessionId: 'session-local', cwd: '/srv/local-project' },
      next,
    )).resolves.toBe(true)
    expect(next).toHaveBeenCalledOnce()
    await fixture.dispose()
  })
})

describe('remote workspace Terminal guard', () => {
  it('shadows subprocess synchronously and closes retained local terminals', async () => {
    const fixture = guardFixture()
    const providerDispose = vi.fn(async () => undefined)
    const provide = vi.fn((_name: string, _value: unknown) => providerDispose)
    const isolateTable = Object.create(null)
    const agent = {
      id: 'session-1',
      session: { id: 'session-1', header: { cwd: REMOTE_CWD } },
      ctx: { provide, fiber: { ctx: { [Context.isolate]: isolateTable } } },
    }

    fixture.listeners.get('agent/created')?.({ agent })

    expect(provide).toHaveBeenCalledOnce()
    const provider = provide.mock.calls[0]?.[1] as ReturnType<typeof denyingSubprocessRuntime>
    expect(() => provider.spawn({} as never)).toThrow(expect.objectContaining({ code: 'remote-hub/terminal-unavailable' }))
    await expect(provider.terminalEnvironment()).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === 'remote-hub/terminal-unavailable',
    )
    await vi.waitFor(() => { expect(fixture.close).toHaveBeenCalledWith(agent, 'terminal-1') })

    fixture.listeners.get('agent/disposed')?.({ agent })
    await vi.waitFor(() => { expect(providerDispose).toHaveBeenCalledOnce() })
    await fixture.dispose()
  })

  it('installs even when the root realm already provides subprocess (real cordis)', async () => {
    // Regression for the live failure: by agent/created the preset subtree has
    // already resolved the root-realm LocalSubprocessRuntime, so a bare
    // agent.ctx.provide('subprocess') throws "service already registered".
    // The guard must instead give the Agent scope fiber a shadow isolate table.
    const fixture = guardFixture()
    const root = new Context()
    await root.provide('subprocess', { tag: 'local' })

    const loopEntry = root.plugin({ name: 'agent-loop', apply() {} })
    await loopEntry
    Object.defineProperty(loopEntry.ctx, Context.isolate, {
      value: Object.create(loopEntry.ctx[Context.isolate]),
      configurable: true,
    })
    const scopeFiber = loopEntry.ctx.plugin({ name: 'scope', apply() {} })
    const agentCtx = scopeFiber.ctx.extend({})

    let presetSeen: string | undefined
    const preset = agentCtx.plugin({ name: 'preset-consumer', inject: ['subprocess'], apply(consumer) {
      presetSeen = (consumer.get('subprocess') as { tag?: string } | undefined)?.tag
      consumer.on('internal/service', (name: string, value: { tag?: string } | undefined) => {
        if (name === 'subprocess') presetSeen = value?.tag
      })
    } })
    await preset
    expect(presetSeen).toBe('local')

    const agent = {
      id: 'session-1',
      session: { id: 'session-1', header: { cwd: REMOTE_CWD } },
      ctx: agentCtx as unknown as AgentLike['ctx'],
    }
    expect(() => fixture.listeners.get('agent/created')?.({ agent })).not.toThrow()
    await vi.waitFor(() => { expect(presetSeen).toBe(undefined) }) // the denying runtime carries no `tag`
    expect(agentCtx.get('subprocess')?.spawn).toBeTypeOf('function')
    expect(() => agentCtx.get('subprocess')?.spawn({} as never)).toThrow(
      expect.objectContaining({ code: 'remote-hub/terminal-unavailable' }),
    )
    // Root realm untouched.
    expect((root.get('subprocess') as { tag?: string } | undefined)?.tag).toBe('local')
    // A sibling scope (a local Agent) still resolves the root implementation.
    const siblingFiber = loopEntry.ctx.plugin({ name: 'scope-local', apply() {} })
    let siblingSeen: string | undefined
    const sibling = siblingFiber.ctx.extend({}).plugin({ name: 'sibling-consumer', inject: ['subprocess'], apply(consumer) {
      siblingSeen = (consumer.get('subprocess') as { tag?: string } | undefined)?.tag
    } })
    await sibling
    expect(siblingSeen).toBe('local')

    // Disposal restores resolution.
    fixture.listeners.get('agent/disposed')?.({ agent })
    await vi.waitFor(() => { expect((agentCtx.get('subprocess') as { tag?: string } | undefined)?.tag).toBe('local') })
    await fixture.dispose()
  })

  it('rejects working-directory moves for remote Agents; ensure passes for every turn', async () => {
    const fixture = guardFixture()
    const access = fixture.listeners.get('working-directory/access')
    const next = vi.fn(async () => '/srv/local-project')

    // A `set` (path non-null): a remote Session's directory cannot move onto this host.
    await expect(access?.(
      { agent: { session: { id: 'remote', header: { cwd: REMOTE_CWD } }, ctx: {} }, path: '/srv/elsewhere' },
      next,
    )).rejects.toSatisfy((error: unknown) => errorCode(error) === 'remote-hub/files-unavailable')
    expect(next).not.toHaveBeenCalled()

    // A local Session cannot move INTO the reserved placeholder namespace either:
    // the subprocess shadow is only installable at agent/created, so admitting
    // the move would leave that Session's terminal ungoverned.
    await expect(access?.(
      { agent: { session: { id: 'local', header: { cwd: '/srv/local-project' } }, ctx: {} }, path: REMOTE_ROOT },
      next,
    )).rejects.toSatisfy((error: unknown) => errorCode(error) === 'remote-hub/files-unavailable')
    expect(next).not.toHaveBeenCalled()

    // A local Session may still move between ordinary local directories.
    await expect(access?.(
      { agent: { session: { id: 'local', header: { cwd: '/srv/local-project' } }, ctx: {} }, path: '/srv/other-local' },
      next,
    )).resolves.toBe('/srv/local-project')

    // An `ensure` (path null) runs during every turn's system-prompt assembly and must pass.
    await expect(access?.(
      { agent: { session: { id: 'remote', header: { cwd: REMOTE_CWD } }, ctx: {} }, path: null },
      next,
    )).resolves.toBe('/srv/local-project')

    await expect(access?.(
      { agent: { session: { id: 'local', header: { cwd: '/srv/local-project' } }, ctx: {} }, path: null },
      next,
    )).resolves.toBe('/srv/local-project')
    await fixture.dispose()
  })
})
