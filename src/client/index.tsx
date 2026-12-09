/** Browser registration for the remote-host inventory. */
import type { Context } from '@deepseek-ai/cordis'
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-remote-connection/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type { WorkspacePickerInput } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { Config } from '../config.ts'
import { en, zh, type RemoteHostsLocaleKey } from './locales.ts'
import { RemoteHostsController } from './remoteHostsController.ts'
import { createRemoteProject, listRemoteProjects } from './remoteProjectsClient.ts'
import { RemoteHostsHome } from './RemoteHostsHome.tsx'
import { RemoteHostsSection, type RemoteHostsInjected } from './RemoteHostsSection.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Remote-host inventory copy. */
    remoteHosts: RemoteHostsLocaleKey
  }
}

/** Browser services consumed by the settings and home extensions. */
export const inject = ['slots', 'locale', 'uiWorkspace']

const MAX_TIMER_MS = 2_147_483_647

function timerMilliseconds(seconds: number | undefined, fallback: number): number {
  return Math.min((seconds ?? fallback) * 1_000, MAX_TIMER_MS)
}

/**
 * Register localized remote hosts below the built-in Remote connection content.
 * @param ctx - Browser context providing settings slots and locale dictionaries.
 */
export function apply(ctx: Context, config: SyncedConfig<Config>): void {
  ctx.effect(() => ctx.locale.register('remoteHosts', { en, zh }), 'remote-hub: browser dictionaries')
  const controller = new RemoteHostsController(undefined, undefined, {
    pollIntervalMs: () => timerMilliseconds(config.browserPollSeconds.get(), 15),
    requestTimeoutMs: () => timerMilliseconds(config.browserRequestTimeoutSeconds.get(), 10),
    reportListenerError: error => { console.error('remote-hub inventory listener failed', error) },
  })
  ctx.effect(() => () => { controller.dispose() }, 'remote-hub: browser inventory')
  const face: RemoteHostsInjected = {
    hooks: { remoteHosts: controller.source },
    refresh: controller.refresh,
  }
  ctx.slots.inject('settings.remoteConnection.extensions', () => ctx.slots.register({
    name: 'settings.remoteConnection.extensions',
    id: 'dsh-remote-hub-hosts',
    order: 100,
    locale: 'remoteHosts',
    inject: () => face,
  }, RemoteHostsSection))
  ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
    name: 'conversation.hero.frame',
    id: 'dsh-remote-hub-home',
    order: 100,
    locale: 'remoteHosts',
    inject: () => ({
      hooks: { remoteHosts: controller.source },
      listRemoteProjects,
      createRemoteProject,
      openWorkspace: async (workspaceId: string, agentPreset?: string) => {
        await ctx.uiWorkspace.openWorkspace(
          workspaceId as Parameters<WorkspacePickerInput['onPick']>[0],
          undefined,
          agentPreset === undefined ? undefined : { agentPreset },
        )
      },
    }),
  }, RemoteHostsHome))
}
