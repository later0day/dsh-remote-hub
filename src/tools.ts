/** MCP platform tools contributed by the remote-hub plugin. */
import { z } from 'zod'
import type { McpWorkspaceExtensionRegistry } from 'dsh-mcp-workspace'
import type { ResolvedConfig } from './config.ts'
import { underRoot } from './config.ts'
import type { RemoteHub } from './hub.ts'
import type { RemoteProjectRegistry } from './remoteProjects.ts'
import { shellQuote } from './shell.ts'

export const CREATE_DIRECTORY_SCRIPT = "require('node:fs').mkdirSync(process.argv[1], { recursive: true, mode: 0o755 })"

export function decodeBase64(value: string): Buffer {
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(value) || value.length % 4 === 1) {
    throw new Error('content must be valid base64')
  }
  const content = Buffer.from(value, 'base64')
  const canonical = content.toString('base64').replace(/=+$/u, '')
  if (canonical !== value.replace(/=+$/u, '')) throw new Error('content must be valid base64')
  return content
}

/** Shared dispatch guard: the host must exist, be online, and the path rooted. */
function guard(hub: RemoteHub, config: ResolvedConfig, hostId: string, ...paths: string[]): void {
  if (hub.getHost(hostId) === undefined) throw new Error(`unknown host ${hostId}`)
  if (config.remoteRoots.length === 0) {
    throw new Error('remote file/exec tools are disabled: configure remoteRoots on the remote-hub plugin')
  }
  for (const path of paths) {
    if (!path.startsWith('/')) throw new Error(`path must be absolute: ${path}`)
    if (!underRoot(config.remoteRoots, path)) {
      throw new Error(`path must resolve under one of: ${config.remoteRoots.join(', ')}`)
    }
  }
}

export function registerHubTools(
  registry: McpWorkspaceExtensionRegistry,
  hub: RemoteHub,
  config: ResolvedConfig,
  remoteProjects?: RemoteProjectRegistry,
): () => void {
  const disposers = [
    registry.registerPlatformTool({
      name: 'create_host_enrollment',
      description: 'Create a one-time, short-lived enrollment token for a remote daemon. The token is shown once; '
        + 'run the returned command on the remote host. This does not expose the MCP admin token.',
      inputSchema: z.object({
        label: z.string().min(1).max(80),
        ttlSeconds: z.number().int().min(30).max(86_400).optional(),
      }),
      handler: async args => {
        const label = String(args.label)
        const ttl = args.ttlSeconds === undefined ? config.enrollmentTtlSeconds : Number(args.ttlSeconds)
        const issued = hub.store.issueEnrollment(label, ttl)
        const server = config.publicWsUrl ?? config.routePath
        return {
          enrollmentId: issued.enrollment.id,
          label,
          token: issued.token,
          expiresAt: issued.enrollment.expiresAt,
          server,
          command: `dsh-remote-daemon enroll --server ${shellQuote(server)} --token ${shellQuote(issued.token)}`,
          note: 'The enrollment token is one-time and is not stored in clear text. Do not paste it into task instructions or logs.',
        }
      },
    }),
    registry.registerPlatformTool({
      name: 'list_host_enrollments',
      description: 'List pending, unexpired remote-host enrollments. Clear tokens are never returned.',
      inputSchema: z.object({}),
      handler: async () => ({ enrollments: hub.store.listEnrollments() }),
    }),
    registry.registerPlatformTool({
      name: 'cancel_host_enrollment',
      description: 'Cancel a pending remote-host enrollment token.',
      inputSchema: z.object({ enrollmentId: z.string() }),
      handler: async args => {
        const enrollmentId = String(args.enrollmentId)
        if (!hub.store.cancelEnrollment(enrollmentId)) throw new Error(`unknown enrollment ${enrollmentId}`)
        return { enrollmentId, cancelled: true }
      },
    }),
    registry.registerPlatformTool({
      name: 'list_hosts',
      description: 'List enrolled remote hosts and their live WSS state, connection generation, runtime facts and capabilities.',
      inputSchema: z.object({}),
      handler: async () => ({ hosts: hub.listHosts() }),
    }),
    registry.registerPlatformTool({
      name: 'get_host',
      description: 'Read one enrolled remote host and its current WSS heartbeat state.',
      inputSchema: z.object({ hostId: z.string() }),
      handler: async args => {
        const hostId = String(args.hostId)
        const host = hub.getHost(hostId)
        if (host === undefined) throw new Error(`unknown host ${hostId}`)
        return { host }
      },
    }),
    registry.registerPlatformTool({
      name: 'revoke_host',
      description: 'Revoke a remote host. Its live WSS connection is closed immediately and future authentication is refused.',
      inputSchema: z.object({ hostId: z.string(), reason: z.string().max(300).optional() }),
      handler: async args => ({ host: hub.revokeHost(String(args.hostId), args.reason === undefined ? undefined : String(args.reason)) }),
    }),
    registry.registerPlatformTool({
      name: 'remote_exec',
      description: 'Execute a shell command on an enrolled, online remote host and return stdout/stderr/exitCode. '
        + 'cwd (when given) must be absolute and under the configured remoteRoots. '
        + 'Output truncated at 16 MiB per stream. Max runtime bounded by execTimeoutSeconds.',
      inputSchema: z.object({
        hostId: z.string(),
        command: z.string().min(1),
        cwd: z.string().optional(),
        deadlineMs: z.number().int().min(1000).max(300_000).optional(),
      }),
      handler: async (args: Record<string, unknown>) => {
        const hostId = String(args.hostId)
        const cwd = args.cwd === undefined ? undefined : String(args.cwd)
        const deadlineMs = args.deadlineMs === undefined ? undefined : Number(args.deadlineMs)
        guard(hub, config, hostId, ...(cwd === undefined ? [] : [cwd]))
        try {
          return await hub.exec(hostId, String(args.command), { cwd, deadlineMs })
        } catch (error) {
          throw new Error(`host ${hostId} exec failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      },
    }),
    registry.registerPlatformTool({
      name: 'remote_read_file',
      description: 'Read a remote file as base64 content. The path must be absolute and under the configured '
        + 'remoteRoots. Use offset/maxBytes for paging; size returns the bytes delivered.',
      inputSchema: z.object({
        hostId: z.string(),
        path: z.string().min(1),
        offset: z.number().int().min(0).optional(),
        maxBytes: z.number().int().min(1).max(16 * 1024 * 1024).optional(),
      }),
      handler: async (args: Record<string, unknown>) => {
        const hostId = String(args.hostId)
        const path = String(args.path)
        const offset = args.offset === undefined ? undefined : Number(args.offset)
        const maxBytes = args.maxBytes === undefined ? undefined : Number(args.maxBytes)
        guard(hub, config, hostId, path)
        try {
          return await hub.readFile(hostId, path, { offset, maxBytes })
        } catch (error) {
          throw new Error(`host ${hostId} file read failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      },
    }),
    registry.registerPlatformTool({
      name: 'remote_write_file',
      description: 'Write a remote file atomically (temp + rename) with a returned sha256. The path must be absolute '
        + 'and under the configured remoteRoots. content is base64-encoded bytes.',
      inputSchema: z.object({
        hostId: z.string(),
        path: z.string().min(1),
        content: z.string().min(1).describe('base64-encoded file content'),
        mode: z.number().int().min(0o400).max(0o777).optional(),
      }),
      handler: async (args: Record<string, unknown>) => {
        const hostId = String(args.hostId)
        const path = String(args.path)
        const mode = args.mode === undefined ? undefined : Number(args.mode)
        const content = decodeBase64(String(args.content))
        if (content.byteLength === 0) throw new Error('content decodes to zero bytes; refusing an empty write')
        if (content.byteLength > 16 * 1024 * 1024) throw new Error('content exceeds the 16 MiB limit')
        guard(hub, config, hostId, path)
        try {
          return await hub.writeFile(hostId, path, content, { mode })
        } catch (error) {
          throw new Error(`host ${hostId} file write failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      },
    }),
  ]
  const projectTools: { name: string; description: string; inputSchema: z.ZodObject<z.ZodRawShape>; handler: (args: Record<string, unknown>) => Promise<unknown> }[] = []
  if (remoteProjects !== undefined) {
    projectTools.push(
      {
        name: 'create_remote_project',
        description: 'Register a remote directory as a first-class platform project. It appears in list_projects '
          + '(kind "remote"), and list_files / read_file / project_info route through the host daemon. '
          + 'remotePath must be absolute and under the configured remoteRoots; createDirectory makes it on the host.',
        inputSchema: z.object({
          hostId: z.string(),
          remotePath: z.string().min(1),
          title: z.string().min(1).max(80).optional(),
          createDirectory: z.boolean().optional(),
        }),
        handler: async (args: Record<string, unknown>) => {
          const hostId = String(args.hostId)
          const remotePath = String(args.remotePath)
          const title = args.title === undefined ? undefined : String(args.title)
          guard(hub, config, hostId, remotePath)
          if (args.createDirectory === true) {
            const created = await hub.exec(hostId, `node -e ${shellQuote(CREATE_DIRECTORY_SCRIPT)} -- ${shellQuote(remotePath)}`, {}) as { exitCode?: number | null; stderr?: string }
            if (created.exitCode !== 0) throw new Error(created.stderr?.trim() || `could not create remote directory ${remotePath}`)
          }
          const record = await remoteProjects.createConnected(hostId, remotePath, title)
          return { projectId: record.id, title: record.title, hostId, remotePath: record.remotePath, workspaceId: record.workspaceId, kind: 'remote' }
        },
      },
      {
        name: 'list_remote_projects',
        description: 'List registered remote projects with host, path and connection state.',
        inputSchema: z.object({}),
        handler: async () => ({ projects: await remoteProjects.browserViews() }),
      },
    )
  }
  // PTY tools (Phase 3): open/write/drain/resize/close interactive shells.
  const ptyTools: { name: string; description: string; inputSchema: z.ZodObject<z.ZodRawShape>; handler: (args: Record<string, unknown>) => Promise<unknown> }[] = [
    {
      name: 'remote_terminal_open',
      description: 'Open an interactive PTY shell on an online remote host and return a terminalId. '
        + 'Write input with remote_terminal_write, read output with remote_terminal_read, close with remote_terminal_close.',
      inputSchema: z.object({
        hostId: z.string(),
        command: z.string().optional().describe('shell to run; default bash'),
        cols: z.number().int().min(10).max(500).optional(),
        rows: z.number().int().min(4).max(200).optional(),
        cwd: z.string().optional().describe('must be absolute and under the configured remoteRoots'),
      }),
      handler: async (args: Record<string, unknown>) => {
        const hostId = String(args.hostId)
        const command = args.command === undefined ? undefined : String(args.command)
        const cols = args.cols === undefined ? undefined : Number(args.cols)
        const rows = args.rows === undefined ? undefined : Number(args.rows)
        const cwd = args.cwd === undefined ? undefined : String(args.cwd)
        if (cwd !== undefined) guard(hub, config, hostId, cwd)
        else if (hub.getHost(hostId) === undefined) throw new Error(`unknown host ${hostId}`)
        try {
          const { streamId } = await hub.openPty(hostId, { ...(command === undefined ? {} : { command }), ...(cols === undefined ? {} : { cols }), ...(rows === undefined ? {} : { rows }), ...(cwd === undefined ? {} : { cwd }) })
          return { hostId, terminalId: streamId }
        } catch (error) {
          throw new Error(`host ${hostId} pty open failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      },
    },
    {
      name: 'remote_terminal_write',
      description: 'Send input (keystrokes, commands) to an open remote terminal. End commands with \n (Enter).',
      inputSchema: z.object({ hostId: z.string(), terminalId: z.number().int().min(1), input: z.string().min(1) }),
      handler: async (args: Record<string, unknown>) => {
        const hostId = String(args.hostId)
        const terminalId = Number(args.terminalId)
        const input = String(args.input)
        if (hub.getHost(hostId) === undefined) throw new Error(`unknown host ${hostId}`)
        if (!hub.pty(hostId).write(terminalId, input)) throw new Error(`no open terminal ${terminalId} on host ${hostId}`)
        return { hostId, terminalId, written: input.length }
      },
    },
    {
      name: 'remote_terminal_read',
      description: 'Read output accumulated since the last read on an open remote terminal (ANSI escapes included).',
      inputSchema: z.object({ hostId: z.string(), terminalId: z.number().int().min(1) }),
      handler: async (args: Record<string, unknown>) => {
        const hostId = String(args.hostId)
        const terminalId = Number(args.terminalId)
        if (hub.getHost(hostId) === undefined) throw new Error(`unknown host ${hostId}`)
        try {
          return { hostId, terminalId, output: hub.pty(hostId).drain(terminalId) }
        } catch (error) {
          throw new Error(`${error instanceof Error ? error.message : String(error)} (terminal may have exited)`)
        }
      },
    },
    {
      name: 'remote_terminal_resize',
      description: 'Resize an open remote terminal.',
      inputSchema: z.object({ hostId: z.string(), terminalId: z.number().int().min(1), cols: z.number().int().min(10).max(500), rows: z.number().int().min(4).max(200) }),
      handler: async (args: Record<string, unknown>) => {
        const hostId = String(args.hostId)
        const terminalId = Number(args.terminalId)
        if (hub.getHost(hostId) === undefined) throw new Error(`unknown host ${hostId}`)
        hub.pty(hostId).resize(terminalId, Number(args.cols), Number(args.rows))
        return { hostId, terminalId, resized: true }
      },
    },
    {
      name: 'remote_terminal_close',
      description: 'Close an open remote terminal.',
      inputSchema: z.object({ hostId: z.string(), terminalId: z.number().int().min(1) }),
      handler: async (args: Record<string, unknown>) => {
        const hostId = String(args.hostId)
        const terminalId = Number(args.terminalId)
        if (hub.getHost(hostId) === undefined) throw new Error(`unknown host ${hostId}`)
        hub.pty(hostId).close(terminalId)
        return { hostId, terminalId, closed: true }
      },
    },
  ]
  for (const tool of ptyTools) disposers.push(registry.registerPlatformTool(tool))

  for (const tool of projectTools) disposers.push(registry.registerPlatformTool(tool))
  return () => { for (const dispose of disposers.reverse()) dispose() }
}
