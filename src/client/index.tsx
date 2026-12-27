/** Browser registration for the remote-host inventory. */
import type { Context } from '@deepseek-ai/cordis'
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-remote-connection/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { Config } from '../config.ts'
import { en, zh, type RemoteHostsLocaleKey } from './locales.ts'
import { RemoteHostsController } from './remoteHostsController.ts'
import { createRemoteProject, listRemoteProjects } from './remoteProjectsClient.ts'
import { WorkspaceProjectPicker, type WorkspaceProjectPickerInjected } from './WorkspaceProjectPicker.tsx'
import { RemoteHostsSection, type RemoteHostsInjected } from './RemoteHostsSection.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Remote-host inventory copy. */
    remoteHosts: RemoteHostsLocaleKey
  }
}

/** Browser services consumed by settings and project navigation. */
export const inject = ['slots', 'locale', 'workspaces']

const MAX_TIMER_MS = 2_147_483_647

function timerMilliseconds(seconds: number | undefined, fallback: number): number {
  return Math.min((seconds ?? fallback) * 1_000, MAX_TIMER_MS)
}

/**
 * Register localized host settings and native remote-project navigation.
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
  const directoryAvailable = {
    getSnapshot: () => ctx.slots.entriesOfSlot('conversation.hero.workspace.directoryFlow').length > 0,
    subscribe: (listener: () => void) => ctx.slots.subscribe('conversation.hero.workspace.directoryFlow', listener),
  }
  ctx.slots.inject('conversation.hero.workspace', () => ctx.slots.register({
    name: 'conversation.hero.workspace',
    priority: -100,
    locale: 'remoteHosts',
    inject: (): WorkspaceProjectPickerInjected => ({
      hooks: { remoteHosts: controller.source, directoryAvailable },
      listRemoteProjects,
      createRemoteProject,
      createWorkspace: path => ctx.workspaces.create({ path }),
    }),
  }, WorkspaceProjectPicker))
}
