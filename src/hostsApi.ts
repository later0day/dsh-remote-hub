/** Authenticated browser API shared by the Host and Client bundle. */
import type { HostView } from './types.ts'

/** Same-origin endpoint that lists enrolled remote hosts. */
export const REMOTE_HOSTS_API_PATH = '/plugins/dsh-remote-hub/hosts'

/** Host fields exposed to the authenticated settings inventory. */
export type RemoteHostView = Pick<HostView,
  | 'id'
  | 'label'
  | 'state'
  | 'generation'
  | 'lastHeartbeatAt'
  | 'remoteAddress'
  | 'os'
  | 'arch'
  | 'hostname'
  | 'capabilities'
>

/** JSON returned by {@link REMOTE_HOSTS_API_PATH}. */
export interface RemoteHostsApiResponse {
  readonly hosts: readonly RemoteHostView[]
}
