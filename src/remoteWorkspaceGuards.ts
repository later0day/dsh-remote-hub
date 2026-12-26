/** Fail-closed guards for DSH's generic Files and Terminal surfaces in remote workspaces. */
import { Context } from '@deepseek-ai/cordis'
import type { Context as ContextType } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-terminal-controller'
import type { WorkspaceFileScope } from '@deepseek-ai/dsh-api-workspace-files'
import type {} from '@deepseek-ai/dsh-subprocess'
import type { SubprocessSpawnSpec, SubprocessTerminalSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-typert-registry'
import type {} from '@deepseek-ai/dsh-working-directory'
import type { RemoteProjectRegistry } from './remoteProjects.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    'remote-hub/files-unavailable': Record<string, never>
    'remote-hub/terminal-unavailable': Record<string, never>
  }
}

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

interface GuardContext {
  readonly typert: {
    readonly lookups: {
      configure(
        key: 'workspaceFileScope',
        resolver: (sessionId: string) => Promise<WorkspaceFileScope | undefined>,
      ): () => Promise<void>
    }
  }
  readonly workspaceFiles: {
    scopeOf(sessionId: string): Promise<WorkspaceFileScope | undefined>
  }
  readonly terminalController: {
    list(sessionId: string): readonly { readonly id: string }[]
    close(agent: unknown, id: string): Promise<void>
  }
  on(
    event: string,
    listener: (...args: never[]) => unknown,
    options?: { readonly global?: boolean },
  ): () => void
  get(name: string): unknown
}

function unavailable(kind: 'files' | 'terminal'): RemoteError {
  return kind === 'files'
    ? new RemoteError('remote-hub/files-unavailable', 'Files is unavailable for Remote Hub workspaces', {})
    : new RemoteError('remote-hub/terminal-unavailable', 'Terminal is unavailable for Remote Hub workspaces', {})
}

/** Provider selected by TerminalController before any local executable lookup or process allocation. */
export function denyingSubprocessRuntime(): {
  resolveExecutable(command: string, env?: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<string>
  terminalEnvironment(signal?: AbortSignal): Promise<never>
  spawn(spec: SubprocessSpawnSpec): never
  spawnTerminal(spec: SubprocessTerminalSpawnSpec): Promise<never>
} {
  return {
    resolveExecutable: async () => { throw unavailable('terminal') },
    terminalEnvironment: async () => { throw unavailable('terminal') },
    spawn: () => { throw unavailable('terminal') },
    spawnTerminal: async () => { throw unavailable('terminal') },
  }
}

/**
 * Install the denying `subprocess` provider for one Agent's scope.
 *
 * A bare `agent.ctx.provide('subprocess', …)` throws: by `agent/created` the
 * preset subtree below the agent scope already resolved the root-realm
 * LocalSubprocessRuntime, and one isolate label admits only one provider.
 * The scope fiber's context shares its isolate table with the plugin entry
 * above it, so instead we give that fiber its own table — the same relation
 * `ctx.isolate()` creates, applied to a fiber whose plugins already mounted —
 * and provide under a fresh per-Agent label. Reads through the Agent's chain
 * (TerminalController's `agent.ctx.get('subprocess')`, preset consumers under
 * the scope) then resolve the denying runtime, while every other fiber keeps
 * the root-realm implementation.
 * @param agentCtx - the Agent scope context (`agent.ctx`).
 * @returns the provider disposer; the label is dropped with it.
 */
function shadowSubprocess(agentCtx: AgentLike['ctx']): () => Promise<void> {
  const isolate = Context.isolate
  const fiberCtx = agentCtx.fiber.ctx as ContextType & { [isolate]?: Record<string, symbol | undefined> }
  const parentTable = fiberCtx[isolate]
  if (parentTable === undefined) throw new Error('remote workspace guard: Agent scope context has no isolate table')
  const table = Object.create(parentTable)
  Object.defineProperty(fiberCtx, isolate, { value: table, configurable: true })
  const label = Symbol('dsh-remote-hub/agent-subprocess')
  table['subprocess'] = label
  const dispose = agentCtx.provide('subprocess', denyingSubprocessRuntime())
  return async () => {
    try {
      // The disposer is also PromiseLike; invoking it settles the provider's teardown.
      await Promise.resolve(dispose instanceof Function ? dispose() : dispose)
    } finally {
      if (table['subprocess'] === label) delete table['subprocess']
      if (Object.getOwnPropertyNames(table).length === 0 && Object.getOwnPropertySymbols(table).length === 0) {
        delete (fiberCtx as Record<symbol, unknown>)[isolate]
      }
    }
  }
}

/**
 * Block generic host-local file/process APIs for native Sessions backed by a remote daemon.
 * Remote Agent tools keep using RemoteAgentBackend and are not affected by this subprocess shadow.
 */
export function mountRemoteWorkspaceGuards(
  rawContext: ContextType,
  registry: RemoteProjectRegistry,
  log: { warn(message: string): void },
): () => Promise<void> {
  const ctx = rawContext as unknown as GuardContext
  const guardedSessions = new Set<string>()
  const subprocessScopes = new Map<AgentLike, () => Promise<void>>()
  let stopping = false

  const isRemoteAgent = (agent: AgentLike): boolean => {
    const sessionId = agent.session.id ?? agent.id
    return (sessionId !== undefined && guardedSessions.has(sessionId))
      || registry.ownsLocalWorkspacePath(agent.session.header.cwd)
  }

  const install = (agent: AgentLike): void => {
    if (stopping || subprocessScopes.has(agent) || !isRemoteAgent(agent)) return
    const sessionId = agent.session.id ?? agent.id
    if (sessionId === undefined) throw new Error('remote workspace Agent has no Session identity')
    guardedSessions.add(sessionId)
    try {
      const dispose = shadowSubprocess(agent.ctx)
      subprocessScopes.set(agent, dispose)
    } catch (error) {
      // A guard failure must not abort Agent creation: agent/created dispatch is
      // serial, and announce would drop the whole Agent. Keep the Files guards
      // (guardedSessions); only the terminal shadow is lost. A provide() that
      // threw after the isolate table swap leaves the fresh Symbol label
      // unreachable, so resolution falls back to the parent table unchanged.
      log.warn(`remote Session ${sessionId}: could not shadow the subprocess provider: ${error instanceof Error ? error.message : String(error)}`)
    }
    void (async () => {
      for (const terminal of ctx.terminalController.list(sessionId)) {
        await ctx.terminalController.close(agent, terminal.id)
      }
    })().catch(error => {
      log.warn(`remote Session ${sessionId}: could not close an existing local terminal: ${error instanceof Error ? error.message : String(error)}`)
    })
  }

  const lookupDispose = ctx.typert.lookups.configure('workspaceFileScope', async sessionId => {
    const scope = await ctx.workspaceFiles.scopeOf(sessionId)
    if (scope !== undefined && (
      guardedSessions.has(sessionId)
      || scope.roots.some(binding => binding.host.kind === 'local' && registry.ownsLocalWorkspacePath(binding.rootDir))
    )) {
      guardedSessions.add(sessionId)
      throw unavailable('files')
    }
    return scope
  })

  const onSidebarAccess = ctx.on('dsh-better-sidebar/workspace-access', ((
    request: {
      readonly sessionId: string
      readonly cwd: string
      readonly workspaceRoot?: string
    },
    next: () => Promise<true>,
  ) => {
    if (
      !guardedSessions.has(request.sessionId)
      && !registry.ownsLocalWorkspacePath(request.workspaceRoot)
      && !registry.ownsLocalWorkspacePath(request.cwd)
    ) {
      return next()
    }
    guardedSessions.add(request.sessionId)
    return Promise.reject(unavailable('files'))
  }) as never, { global: true })

  const onCreated = ctx.on('agent/created', ((payload: { agent?: AgentLike } | undefined) => {
    if (payload?.agent !== undefined) install(payload.agent)
  }) as never)
  const onDisposed = ctx.on('agent/disposed', ((payload: { agent?: AgentLike } | undefined) => {
    const agent = payload?.agent
    if (agent === undefined) return
    const dispose = subprocessScopes.get(agent)
    if (dispose === undefined) return
    subprocessScopes.delete(agent)
    // The Session is gone; its id no longer needs guarding. The sidebar/files
    // guards key off live Session ids, so pruning keeps the set bounded.
    const sessionId = agent.session.id ?? agent.id
    if (sessionId !== undefined) guardedSessions.delete(sessionId)
    void dispose().catch(error => {
      log.warn(`remote terminal guard cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  }) as never)
  const onDirectoryAccess = ctx.on('working-directory/access', ((
    request: { agent: AgentLike; path: string | null },
    next: () => Promise<string>,
  ) => {
    // `ensure` (path null) validates and recovers the current directory on every turn's
    // system-prompt assembly, so it must pass. A non-null path is a `set`: a remote
    // Session's directory cannot be moved to another host-local directory, and no
    // Session at all may move into the reserved placeholder namespace — the denying
    // subprocess shadow is only installable at agent/created, so admitting a local
    // Session's move into a placeholder would leave its terminal ungoverned.
    if (request.path !== null && (isRemoteAgent(request.agent) || registry.ownsLocalWorkspacePath(request.path))) {
      return Promise.reject(unavailable('files'))
    }
    return next()
  }) as never)

  try {
    const agents = ctx.get('agents') as { list?(): unknown[] } | undefined
    for (const agent of agents?.list?.() ?? []) install(agent as AgentLike)
  } catch (error) {
    log.warn(`could not install remote workspace guards on live Agents: ${error instanceof Error ? error.message : String(error)}`)
  }

  return async () => {
    stopping = true
    onSidebarAccess()
    onCreated()
    onDisposed()
    onDirectoryAccess()
    await lookupDispose()
    const results = await Promise.allSettled([...subprocessScopes.values()].map(async dispose => { await dispose() }))
    subprocessScopes.clear()
    const errors = results.flatMap(result => result.status === 'rejected' ? [result.reason as unknown] : [])
    if (errors.length > 0) throw new AggregateError(errors, 'Remote workspace guard cleanup failed')
  }
}
