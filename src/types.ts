/** Public state views and persistent record shapes of the reverse hub. */

export const PROTOCOL_VERSION = 1 as const
export const WS_SUBPROTOCOL = 'dsh-remote-control.v1' as const

export interface DaemonFacts {
  readonly bootId: string
  readonly daemonVersion: string
  readonly os: string
  readonly arch: string
  readonly hostname: string
  readonly capabilities: readonly string[]
}

export interface HostRecord extends DaemonFacts {
  readonly id: string
  readonly label: string
  readonly publicKeyPem: string
  readonly publicKeySha256: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly connectionGeneration: number
  readonly lastHeartbeatAt?: string
  readonly remoteAddress?: string
  readonly revokedAt?: string
  readonly revokedReason?: string
}

export interface EnrollmentRecord {
  readonly id: string
  readonly label: string
  readonly tokenSha256: string
  readonly createdAt: string
  readonly expiresAt: string
}

export interface HubStoreData {
  readonly version: 1
  readonly hosts: readonly HostRecord[]
  readonly enrollments: readonly EnrollmentRecord[]
}

export type HostConnectionState = 'online' | 'offline' | 'revoked'

export interface HostView {
  readonly id: string
  readonly label: string
  readonly state: HostConnectionState
  readonly generation: number
  readonly createdAt: string
  readonly updatedAt: string
  readonly connectedAt?: string
  readonly lastHeartbeatAt?: string
  readonly remoteAddress?: string
  readonly bootId: string
  readonly daemonVersion: string
  readonly os: string
  readonly arch: string
  readonly hostname: string
  readonly capabilities: readonly string[]
  readonly revokedAt?: string
  readonly revokedReason?: string
}

export interface EnrollmentView {
  readonly id: string
  readonly label: string
  readonly createdAt: string
  readonly expiresAt: string
}
