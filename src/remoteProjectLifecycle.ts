/** Link committed native Workspace removals to the owning remote registration. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-workspace'
import type { RemoteProjectRegistry } from './remoteProjects.ts'

/** Synchronous post-durability observation; no method replacement or nested Workspace mutation. */
export function mountRemoteProjectLifecycle(
  ctx: Pick<Context, 'on'>,
  registry: Pick<RemoteProjectRegistry, 'workspaceDeleted'>,
): () => void {
  return ctx.on('domain/changed', change => {
    if (change.domain === 'workspace' && change.table === 'workspaces' && change.operation === 'deleted') {
      registry.workspaceDeleted(change.key)
    }
  }, { global: true })
}
