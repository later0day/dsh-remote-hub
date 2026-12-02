/** MCP platform tools contributed by the remote-hub plugin. */
import { z } from 'zod'
import type { McpWorkspaceExtensionRegistry } from 'dsh-mcp-workspace'
import type { ResolvedConfig } from './config.ts'
import type { RemoteHub } from './hub.ts'

export function registerHubTools(
  registry: McpWorkspaceExtensionRegistry,
  hub: RemoteHub,
  config: ResolvedConfig,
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
          command: `dsh-remote-daemon enroll --server ${JSON.stringify(server)} --token ${JSON.stringify(issued.token)}`,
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
        + 'The command runs with default shell; environment and cwd inherit from the daemon process. '
        + 'Output truncated at 16 MiB per stream. Max runtime 60s unless deadlineMs is set.',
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
        if (hub.getHost(hostId) === undefined) throw new Error(`unknown host ${hostId}`)
        try {
          return await hub.exec(hostId, String(args.command), { cwd, deadlineMs, timeout: 90 })
        } catch (error) {
          throw new Error(`host ${hostId} exec failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      },
    }),
  ]
  return () => { for (const dispose of disposers.reverse()) dispose() }
}
