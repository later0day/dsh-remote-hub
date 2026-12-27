/**
 * dsh-remote-hub — plugin-only control plane for outbound remote daemons.
 * Registers an anonymous WebSocket upgrade route with its own Ed25519 device
 * authentication and contributes host-management tools to dsh-mcp-workspace.
 * No DSH core source is modified.
 * @module dsh-remote-hub
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-workspace'
import type { McpWorkspaceExtensionRegistry } from 'dsh-mcp-workspace'
import { Config, type ResolvedConfig } from './config.ts'
import { registerDistributionRoutes } from './distribution.ts'
import { RemoteHub, type HubLogger } from './hub.ts'
import { registerRemoteHostsRoute, registerRemoteProjectsRoutes } from './http.ts'
import { mountRemoteAgentTools } from './remoteAgentTools.ts'
import { mountRemoteWorkspaceGuards } from './remoteWorkspaceGuards.ts'
import { mountRemoteProjectLifecycle } from './remoteProjectLifecycle.ts'
import { RemoteProjectRegistry, defaultRemoteProjectStorePath } from './remoteProjects.ts'
import { RemoteHubStore, defaultHubStorePath } from './store.ts'
import { registerHubTools } from './tools.ts'

export { Config } from './config.ts'
export { RemoteHub } from './hub.ts'
export { RemoteProjectRegistry } from './remoteProjects.ts'
export type { HostView, EnrollmentView } from './types.ts'

export const name = 'dsh-remote-hub'
export const inject = [
  'agents',
  'agentPresets',
  'webServer',
  'workspaceRegistry',
  'mcpWorkspaceExtensions',
  'typert',
  'workspaceFiles',
  'terminalController',
  'workingDirectory',
]

interface PluginContext extends Context {
  mcpWorkspaceExtensions: McpWorkspaceExtensionRegistry
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    remoteHub: RemoteHub
  }
}

function resolveConfig(config: Config): ResolvedConfig {
  const resolved = config as ResolvedConfig
  if (!resolved.routePath.startsWith('/') || resolved.routePath.endsWith('/')) {
    throw new Error('remote-hub routePath must be an absolute path without a trailing slash')
  }
  if (resolved.publicWsUrl !== undefined) {
    let url: URL
    try {
      url = new URL(resolved.publicWsUrl)
    } catch {
      throw new Error('remote-hub publicWsUrl must be a valid ws:// or wss:// URL')
    }
    if ((url.protocol !== 'ws:' && url.protocol !== 'wss:') || url.username !== '' || url.password !== '') {
      throw new Error('remote-hub publicWsUrl must be a valid ws:// or wss:// URL without credentials')
    }
  }
  const distributionUrl = new URL(resolved.distributionPath, 'http://localhost')
  if (
    !resolved.distributionPath.startsWith('/')
    || resolved.distributionPath.endsWith('/')
    || distributionUrl.pathname !== resolved.distributionPath
    || distributionUrl.search !== ''
    || distributionUrl.hash !== ''
    || /[\\\s]/u.test(resolved.distributionPath)
  ) {
    throw new Error('remote-hub distributionPath must be an absolute URL path without a trailing slash')
  }
  if (resolved.distributionDir !== undefined && !resolved.publicWsUrl?.startsWith('wss://')) {
    throw new Error('remote-hub distribution requires a publicWsUrl using wss://')
  }
  if (resolved.leaseSeconds <= resolved.heartbeatIntervalSeconds) {
    throw new Error('remote-hub leaseSeconds must exceed heartbeatIntervalSeconds')
  }
  return resolved
}

export function apply(ctx: PluginContext, config: Config): void {
  const resolved = resolveConfig(config)
  const rawLogger = ctx.logger('remote-hub')
  const logger: HubLogger = {
    info: message => { rawLogger.info(message) },
    warn: message => { rawLogger.warn(message) },
  }
  const store = new RemoteHubStore(resolved.storePath ?? defaultHubStorePath())
  const hub = new RemoteHub(store, resolved, logger)

  ctx.effect(() => ctx.provide('remoteHub', hub), 'remote-hub: service')
  ctx.effect(() => () => { hub.close() }, 'remote-hub: lifecycle')
  const registry = new RemoteProjectRegistry(
    hub,
    resolved,
    ctx.workspaceRegistry,
    resolved.remoteProjectStorePath ?? defaultRemoteProjectStorePath(),
    message => rawLogger.info(message),
  )
  ctx.effect(() => mountRemoteProjectLifecycle(ctx, registry), 'remote-hub: native Workspace removal')
  ctx.effect(() => ctx.provide('mcpRemoteProjects', registry.service()), 'remote-hub: remote projects service')
  ctx.effect(
    () => mountRemoteWorkspaceGuards(ctx, registry, logger),
    'remote-hub: remote workspace Files and Terminal guards',
  )
  ctx.effect(
    () => mountRemoteAgentTools(ctx, registry, logger),
    'remote-hub: native remote workspace tools',
  )
  ctx.effect(() => registerRemoteHostsRoute(ctx.webServer, hub), 'remote-hub: host list route')
  ctx.effect(
    () => registerRemoteProjectsRoutes(ctx.webServer, registry, resolved.remoteRoots),
    'remote-hub: browser project routes',
  )
  const distributionDir = resolved.distributionDir
  const publicWsUrl = resolved.publicWsUrl
  if (distributionDir !== undefined && publicWsUrl !== undefined) {
    ctx.effect(
      () => registerDistributionRoutes(
        ctx.webServer,
        distributionDir,
        resolved.distributionPath,
        publicWsUrl,
      ),
      'remote-hub: daemon distribution routes',
    )
  }
  ctx.effect(() => ctx.webServer.registerUpgrade({
    path: resolved.routePath,
    auth: 'anonymous',
    handler: (req, socket, head) => { hub.handleUpgrade(req, socket, head) },
  }), `remote-hub: ${resolved.routePath}`)
  ctx.effect(
    () => registerHubTools(ctx.mcpWorkspaceExtensions, hub, resolved, registry),
    'remote-hub: MCP platform tools',
  )
  rawLogger.info(`remote-hub listening at ${resolved.routePath}`)
}
