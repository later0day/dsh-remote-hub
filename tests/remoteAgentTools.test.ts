import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { RemoteProjectRegistry } from '../src/remoteProjects.ts'
import { globToRegExp, mountRemoteAgentTools } from '../src/remoteAgentTools.ts'
import type { RemoteWorkspaceBinding } from '../src/workspaceBindings.ts'

const BINDING: RemoteWorkspaceBinding = {
  projectId: 'project-1',
  localPath: '/local/bindings/project-1',
  hostId: 'host-1',
  remotePath: '/workspace/app',
  title: 'App',
  createdAt: '2026-12-09T00:00:00.000Z',
}

function fiber(): PromiseLike<void> & { dispose(): Promise<void> } {
  return Object.assign(Promise.resolve(), { dispose: vi.fn(async () => undefined) })
}

function routingFixture(input: {
  builtins?: readonly string[]
  sandboxMode?: string
  exec?: (hostId: string, command: string, options: unknown) => Promise<unknown>
  readFile?: (hostId: string, path: string, options: unknown) => Promise<unknown>
  writeFile?: (hostId: string, path: string, content: Buffer, options: unknown) => Promise<unknown>
} = {}) {
  let created: ((payload: unknown) => unknown) | undefined
  const registered = new Map<string, { execute(args: unknown, exec: unknown): Promise<unknown> }>()
  const builtins = new Map<string, Record<string, unknown>>(
    (input.builtins ?? ['read', 'write', 'edit', 'glob', 'grep', 'bash'])
      .map(name => [name, { name, execute: vi.fn() }]),
  )
  const agentFiber = fiber()
  const agent = {
    session: { id: 'session-1', header: { cwd: BINDING.localPath } },
    ctx: {
      inject: (_deps: string[], callback: (scope: unknown) => void) => {
        callback({
          tools: {
            get: (name: string) => builtins.get(name),
            register: (definition: { name: string; execute(args: unknown, exec: unknown): Promise<unknown> }) => {
              registered.set(definition.name, definition)
              return () => undefined
            },
            restrict: () => () => undefined,
            guard: () => () => undefined,
          },
          systemPrompt: { getSectionOrder: () => 50, section: vi.fn() },
        })
        return agentFiber
      },
    },
  }
  const exec = vi.fn(input.exec ?? (async () => ({
    stdout: '', stderr: '', exitCode: 0, signal: null,
    stdoutTruncated: false, stderrTruncated: false,
  })))
  const readFile = vi.fn(input.readFile ?? (async () => ({
    content: Buffer.from('old\n').toString('base64'), bytes: 4, truncated: false,
  })))
  const writeFile = vi.fn(input.writeFile ?? (async () => ({ committed: true })))
  const registry = {
    bindingForCwd: (cwd: string | undefined) => cwd === BINDING.localPath ? BINDING : undefined,
    hub: { exec, readFile, writeFile, getHost: () => ({ label: 'Build host' }) },
  } as unknown as RemoteProjectRegistry
  const ctx = {
    on: (event: string, callback: (payload: unknown) => unknown) => {
      if (event === 'agent/created') created = callback
      return () => undefined
    },
    get: (name: string) => name === 'agents'
      ? { list: () => [] }
      : name === 'sandboxPolicy'
        ? { resolve: () => ({ mode: input.sandboxMode }) }
        : undefined,
    emit: vi.fn(),
    waterfall: vi.fn(async (_event, _target, _actor, next: () => unknown) => next()),
  } as unknown as Context
  const dispose = mountRemoteAgentTools(ctx, registry, { info: vi.fn(), warn: vi.fn() })
  return { agent, agentFiber, created: () => created, dispose, exec, readFile, writeFile, registered }
}

describe('remote glob compatibility', () => {
  it('supports brace alternatives and character classes from the native schema', () => {
    const sourceFiles = globToRegExp('**/*.{ts,tsx}')
    expect(sourceFiles.test('src/main.ts')).toBe(true)
    expect(sourceFiles.test('src/view.tsx')).toBe(true)
    expect(sourceFiles.test('src/view.js')).toBe(false)

    const numbered = globToRegExp('file[12].ts')
    expect(numbered.test('file1.ts')).toBe(true)
    expect(numbered.test('file2.ts')).toBe(true)
    expect(numbered.test('file3.ts')).toBe(false)
  })
})

describe('remote Agent tool routing', () => {
  it('installs Agent-scoped replacements before agent/created resolves', async () => {
    const listeners = new Map<string, (payload: unknown) => unknown>()
    const registered = new Map<string, { execute(args: unknown, exec: unknown): Promise<unknown> }>()
    const hidden: string[] = []
    const prompt = vi.fn()
    const builtins = new Map<string, Record<string, unknown>>(
      ['read', 'write', 'edit', 'glob', 'grep', 'bash', 'apply_patch', 'read_image']
        .map(name => [name, { name, execute: vi.fn() }]),
    )
    const tools = {
      get: (name: string) => builtins.get(name),
      register: (definition: { name: string; execute(args: unknown, exec: unknown): Promise<unknown> }) => {
        registered.set(definition.name, definition)
        return () => undefined
      },
      restrict: ({ deny }: { deny?: string[] }) => {
        hidden.push(...(deny ?? []))
        return () => undefined
      },
      guard: () => () => undefined,
    }
    const agentFiber = fiber()
    const agent = {
      session: { id: 'session-1', header: { cwd: BINDING.localPath } },
      ctx: {
        inject: (_deps: string[], callback: (scope: unknown) => void) => {
          callback({
            tools,
            systemPrompt: { getSectionOrder: () => 50, section: prompt },
          })
          return agentFiber
        },
      },
    }
    const exec = vi.fn(async () => ({
      stdout: '/workspace/app\n', stderr: '', exitCode: 0, signal: null,
      stdoutTruncated: false, stderrTruncated: false,
    }))
    const registry = {
      bindingForCwd: (cwd: string | undefined) => cwd === BINDING.localPath ? BINDING : undefined,
      hub: { exec, getHost: () => ({ label: 'Build host' }) },
    } as unknown as RemoteProjectRegistry
    const ctx = {
      on: (event: string, listener: (payload: unknown) => unknown) => {
        listeners.set(event, listener)
        return () => { listeners.delete(event) }
      },
      get: (name: string) => name === 'agents' ? { list: () => [] } : undefined,
      emit: vi.fn(),
      waterfall: vi.fn(async (_event, _target, _actor, next: () => unknown) => next()),
    } as unknown as Context
    const dispose = mountRemoteAgentTools(ctx, registry, { info: vi.fn(), warn: vi.fn() })

    await listeners.get('agent/created')?.({ agent, source: 'startup' })

    expect([...registered.keys()]).toEqual(['read', 'write', 'edit', 'glob', 'grep', 'bash'])
    expect(hidden).toEqual(['apply_patch', 'read_image'])
    expect(prompt).toHaveBeenCalledWith(expect.objectContaining({
      name: 'remote-hub:workspace',
      text: expect.stringContaining('/workspace/app'),
    }))
    await expect(registered.get('bash')?.execute(
      { command: 'pwd', description: 'Show directory' },
      { agent, signal: new AbortController().signal },
    )).resolves.toMatchObject({ kind: 'foreground', cwd: '/workspace/app', exitCode: 0 })
    expect(exec).toHaveBeenCalledWith('host-1', 'pwd', expect.objectContaining({
      cwd: '/workspace/app', scope: '/workspace/app', maxBytes: 64 * 1024,
      deadlineMs: 120_000,
    }))

    await dispose()
    expect(agentFiber.dispose).toHaveBeenCalledTimes(2)
  })

  it('guards a blank PTC Agent, then recomposes it to Standard before installing remote tools', async () => {
    let created: ((payload: unknown) => unknown) | undefined
    const select = vi.fn(async () => 'standard')
    const agentFiber = fiber()
    const builtins = new Map(
      ['read', 'write', 'edit', 'glob', 'grep', 'bash']
        .map(name => [name, { name, execute: vi.fn() }]),
    )
    const inject = vi.fn((_deps: string[], callback: (scope: unknown) => void) => {
      callback({
        tools: {
          get: (name: string) => builtins.get(name),
          register: () => () => undefined,
          restrict: () => () => undefined,
          guard: () => () => undefined,
        },
        systemPrompt: { getSectionOrder: () => 50, section: vi.fn() },
      })
      return agentFiber
    })
    const ctx = {
      on: (event: string, callback: (payload: unknown) => unknown) => {
        if (event === 'agent/created') created = callback
        return () => undefined
      },
      get: (name: string) => name === 'agents'
        ? { list: () => [] }
        : name === 'agentPresets'
          ? {
              composedPreset: () => undefined,
              serviceFor: (_agent: unknown, service: string) => service === 'ptcRuntime' ? {} : undefined,
              select,
            }
          : undefined,
      emit: vi.fn(),
    } as unknown as Context
    const registry = {
      bindingForCwd: (cwd: string | undefined) => cwd === BINDING.localPath ? BINDING : undefined,
      hub: { getHost: () => ({ label: 'Build host' }) },
    } as unknown as RemoteProjectRegistry
    const dispose = mountRemoteAgentTools(ctx, registry, { info: vi.fn(), warn: vi.fn() })
    const agent = {
      session: { id: 'session-ptc', header: { cwd: BINDING.localPath, agentPreset: 'ptc' } },
      ctx: { inject },
    }

    await created?.({ agent, source: 'startup' })

    expect(select).toHaveBeenCalledWith(agent, 'standard')
    expect(inject).toHaveBeenCalledTimes(2)
    await dispose()
  })

  it('fails closed when a required built-in tool is unavailable', async () => {
    const fixture = routingFixture({ builtins: ['read', 'write', 'edit', 'glob', 'grep'] })

    await expect(fixture.created()?.({ agent: fixture.agent, source: 'startup' }))
      .rejects.toThrow(/required tool bash is unavailable/u)

    await fixture.dispose()
  })

  it('requires Full access before running a remote shell', async () => {
    const fixture = routingFixture({ sandboxMode: 'workspace-write' })
    await fixture.created()?.({ agent: fixture.agent, source: 'startup' })

    await expect(fixture.registered.get('bash')?.execute(
      { command: 'pwd', description: 'Show directory' },
      { agent: fixture.agent, signal: new AbortController().signal },
    )).rejects.toThrow(/remote shells cannot enforce workspace-only filesystem access/u)
    expect(fixture.exec).not.toHaveBeenCalled()

    await fixture.dispose()
  })

  it.each([0, -1, Number.NaN])('rejects invalid remote Bash timeout %s', async timeoutMs => {
    const fixture = routingFixture()
    await fixture.created()?.({ agent: fixture.agent, source: 'startup' })

    await expect(fixture.registered.get('bash')?.execute(
      { command: 'pwd', description: 'Show directory', timeoutMs },
      { agent: fixture.agent, signal: new AbortController().signal },
    )).rejects.toThrow(/timeoutMs must be a positive integer/u)
    expect(fixture.exec).not.toHaveBeenCalled()

    await fixture.dispose()
  })

  it.each([
    ['write', { file_path: 'note.txt', content: 'new\n' }],
    ['edit', { file_path: 'note.txt', old_string: 'old', new_string: 'new' }],
  ])('refuses %s when the remote file changes during preparation', async (tool, args) => {
    let statCalls = 0
    const fixture = routingFixture({
      exec: async (_hostId, command) => {
        if (!command.includes('__DSH_STAT__')) {
          return { stdout: '', stderr: '', exitCode: 0 }
        }
        statCalls += 1
        return {
          stdout: `__DSH_STAT__regular file\t4\t1765238400\t2026-12-09 00:00:00.${statCalls === 1 ? '000000000' : '100000000'} +0000\n`,
          stderr: '', exitCode: 0,
        }
      },
    })
    await fixture.created()?.({ agent: fixture.agent, source: 'startup' })

    await expect(fixture.registered.get(tool)?.execute(
      args,
      { agent: fixture.agent, signal: new AbortController().signal },
    )).rejects.toThrow(/changed while it was/u)
    expect(fixture.writeFile).not.toHaveBeenCalled()

    await fixture.dispose()
  })

  it('stages edits and conditionally commits them against the content that was read', async () => {
    const fixture = routingFixture({
      exec: async (_hostId, command) => command.includes('__DSH_STAT__')
        ? {
            stdout: '__DSH_STAT__regular file\t4\t1765238400\t2026-12-09 00:00:00.000000000 +0000\n',
            stderr: '', exitCode: 0,
          }
        : { stdout: '', stderr: '', exitCode: 0 },
    })
    await fixture.created()?.({ agent: fixture.agent, source: 'startup' })

    await expect(fixture.registered.get('edit')?.execute(
      { file_path: 'note.txt', old_string: 'old', new_string: 'new' },
      { agent: fixture.agent, signal: new AbortController().signal },
    )).resolves.toMatchObject({ before: 'old\n', after: 'new\n' })

    expect(fixture.writeFile).toHaveBeenCalledWith(
      'host-1',
      expect.stringMatching(/\.dsh-write-.*\.tmp$/u),
      Buffer.from('new\n'),
      expect.objectContaining({ scope: '/workspace/app' }),
    )
    expect(fixture.exec.mock.calls.some(([, command]) =>
      typeof command === 'string' && command.includes('target changed since it was read') && command.includes('sha256'),
    )).toBe(true)
    expect(fixture.exec.mock.calls
      .filter(([, command]) => typeof command === 'string' && command.includes('__DSH_STAT__'))
      .every(([, command]) => String(command).startsWith('node -e '))).toBe(true)

    await fixture.dispose()
  })

  it('rejects truncated glob and grep results instead of returning incomplete matches', async () => {
    const fixture = routingFixture({
      exec: async (_hostId, command) => command.includes('__DSH_STAT__')
        ? {
            stdout: '__DSH_STAT__directory\t0\t1765238400\t2026-12-09 00:00:00.000000000 +0000\n',
            stderr: '', exitCode: 0,
          }
        : {
            stdout: 'partial', stderr: '', exitCode: 0,
            stdoutTruncated: true,
          },
    })
    await fixture.created()?.({ agent: fixture.agent, source: 'startup' })
    const execution = { agent: fixture.agent, signal: new AbortController().signal }

    await expect(fixture.registered.get('glob')?.execute(
      { pattern: '**/*.ts' }, execution,
    )).rejects.toThrow(/glob output exceeded/u)
    await expect(fixture.registered.get('grep')?.execute(
      { pattern: 'needle' }, execution,
    )).rejects.toThrow(/grep output exceeded/u)

    await fixture.dispose()
  })

  it('uses a Node regex and native-compatible include matcher in the grep fallback', async () => {
    const fixture = routingFixture({
      exec: async (_hostId, command) => command.includes('__DSH_STAT__')
        ? {
            stdout: '__DSH_STAT__directory\t0\t1765238400\t2026-12-09 00:00:00.000000000 +0000\n',
            stderr: '', exitCode: 0,
          }
        : {
            stdout: '/workspace/app/main.ts\0' + '4:needle\n',
            stderr: '', exitCode: 0,
          },
    })
    await fixture.created()?.({ agent: fixture.agent, source: 'startup' })

    await expect(fixture.registered.get('grep')?.execute(
      { pattern: '\\d+needle', include: '*.{ts,tsx}' },
      { agent: fixture.agent, signal: new AbortController().signal },
    )).resolves.toEqual({ matches: [{ path: 'main.ts', lineNumber: 4, line: 'needle' }] })
    expect(fixture.exec).toHaveBeenCalledWith(
      'host-1',
      expect.stringMatching(/else find .*node -e/u),
      expect.any(Object),
    )
    expect(fixture.exec.mock.calls.at(-1)?.[1]).not.toContain('grep -nIHZ -E')

    await fixture.dispose()
  })

  it('preserves newlines in remote grep filenames', async () => {
    const fixture = routingFixture({
      exec: async (_hostId, command) => command.includes('__DSH_STAT__')
        ? {
            stdout: '__DSH_STAT__directory\t0\t1765238400\t1765238400000000000\n',
            stderr: '', exitCode: 0,
          }
        : {
            stdout: '/workspace/app/odd\nname.ts\0' + '4:needle\n',
            stderr: '', exitCode: 0,
          },
    })
    await fixture.created()?.({ agent: fixture.agent, source: 'startup' })

    await expect(fixture.registered.get('grep')?.execute(
      { pattern: 'needle' },
      { agent: fixture.agent, signal: new AbortController().signal },
    )).resolves.toEqual({ matches: [{ path: 'odd\nname.ts', lineNumber: 4, line: 'needle' }] })

    await fixture.dispose()
  })

  it('leaves ordinary local Agents unchanged', async () => {
    const listener = vi.fn()
    let created: ((payload: unknown) => unknown) | undefined
    const ctx = {
      on: (event: string, callback: (payload: unknown) => unknown) => {
        if (event === 'agent/created') created = callback
        return () => undefined
      },
      get: () => ({ list: () => [] }),
      emit: vi.fn(),
    } as unknown as Context
    const registry = {
      bindingForCwd: () => undefined,
      hub: {},
    } as unknown as RemoteProjectRegistry
    const dispose = mountRemoteAgentTools(ctx, registry, { info: vi.fn(), warn: vi.fn() })

    await created?.({
      agent: { session: { header: { cwd: '/workspace/local' } }, ctx: { inject: listener } },
      source: 'startup',
    })

    expect(listener).not.toHaveBeenCalled()
    await dispose()
  })
})
