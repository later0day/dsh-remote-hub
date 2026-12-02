/** Version-1 WSS control-plane frames and device-key proof helpers. */
import { createHash, createPublicKey, verify } from 'node:crypto'
import type { DaemonFacts } from './types.ts'
import { PROTOCOL_VERSION } from './types.ts'

export interface ChallengeFrame {
  readonly type: 'challenge'
  readonly protocol: 1
  readonly challenge: string
  readonly serverTime: string
}

export interface HelloFrame extends DaemonFacts {
  readonly type: 'hello'
  readonly protocol: 1
  readonly deviceId?: string
  readonly enrollmentToken?: string
  readonly publicKeyPem: string
  readonly signature: string
}

export interface HeartbeatFrame {
  readonly type: 'heartbeat'
  readonly generation: number
  readonly seq: number
  readonly bootId: string
  readonly sentAt: string
  readonly health: { readonly daemon: 'ok' }
}

export interface PongFrame {
  readonly type: 'pong'
  readonly nonce: string
}

export type ClientFrame = HelloFrame | HeartbeatFrame | PongFrame

export interface WelcomeFrame {
  readonly type: 'welcome'
  readonly protocol: 1
  readonly deviceId: string
  readonly generation: number
  readonly heartbeatIntervalMs: number
  readonly leaseMs: number
  readonly serverTime: string
}

export interface ErrorFrame {
  readonly type: 'error'
  readonly code: string
  readonly message: string
}

export interface HeartbeatAckFrame {
  readonly type: 'heartbeat-ack'
  readonly generation: number
  readonly seq: number
  readonly serverTime: string
}

export interface PingFrame {
  readonly type: 'ping'
  readonly nonce: string
}

export type ServerFrame = ChallengeFrame | WelcomeFrame | ErrorFrame | HeartbeatAckFrame | PingFrame

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function strings(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every(item => typeof item === 'string') ? [...value] : undefined
}

/** Parse one strict client frame; unknown fields are harmless, malformed required fields throw. */
export function parseClientFrame(text: string): ClientFrame {
  let value: unknown
  try { value = JSON.parse(text) }
  catch { throw new Error('frame is not valid JSON') }
  const row = record(value)
  if (row === undefined || typeof row.type !== 'string') throw new Error('frame must be an object with type')
  if (row.type === 'hello') {
    const capabilities = strings(row.capabilities)
    if (row.protocol !== PROTOCOL_VERSION || typeof row.publicKeyPem !== 'string' || typeof row.signature !== 'string'
      || typeof row.bootId !== 'string' || typeof row.daemonVersion !== 'string' || typeof row.os !== 'string'
      || typeof row.arch !== 'string' || typeof row.hostname !== 'string' || capabilities === undefined
      || (row.deviceId !== undefined && typeof row.deviceId !== 'string')
      || (row.enrollmentToken !== undefined && typeof row.enrollmentToken !== 'string')) {
      throw new Error('malformed hello frame')
    }
    if ((row.deviceId === undefined) === (row.enrollmentToken === undefined)) {
      throw new Error('hello must name exactly one of deviceId or enrollmentToken')
    }
    return {
      type: 'hello', protocol: 1,
      ...(row.deviceId === undefined ? {} : { deviceId: row.deviceId }),
      ...(row.enrollmentToken === undefined ? {} : { enrollmentToken: row.enrollmentToken }),
      publicKeyPem: row.publicKeyPem, signature: row.signature,
      bootId: row.bootId, daemonVersion: row.daemonVersion,
      os: row.os, arch: row.arch, hostname: row.hostname, capabilities,
    }
  }
  if (row.type === 'heartbeat') {
    const health = record(row.health)
    if (!Number.isSafeInteger(row.generation) || (row.generation as number) < 1
      || !Number.isSafeInteger(row.seq) || (row.seq as number) < 1
      || typeof row.bootId !== 'string' || typeof row.sentAt !== 'string' || health?.daemon !== 'ok') {
      throw new Error('malformed heartbeat frame')
    }
    return {
      type: 'heartbeat', generation: row.generation as number, seq: row.seq as number,
      bootId: row.bootId, sentAt: row.sentAt, health: { daemon: 'ok' },
    }
  }
  if (row.type === 'pong' && typeof row.nonce === 'string') return { type: 'pong', nonce: row.nonce }
  throw new Error(`unknown or malformed client frame ${JSON.stringify(row.type)}`)
}

/** DER/SPKI SHA-256 identity of an Ed25519 public key, base64url encoded. */
export function publicKeySha256(publicKeyPem: string): string {
  const key = createPublicKey(publicKeyPem)
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('device public key must be Ed25519')
  const der = key.export({ format: 'der', type: 'spki' })
  return createHash('sha256').update(der).digest('base64url')
}

/**
 * Deterministic challenge proof payload shared with the daemon. The enrollment
 * token is deliberately represented only by its presence and never copied into
 * logs, signatures or diagnostics.
 */
export function signaturePayload(challenge: string, hello: Omit<HelloFrame, 'signature' | 'type'>): Buffer {
  const fields = {
    protocol: hello.protocol,
    deviceId: hello.deviceId ?? null,
    enrollmentTokenPresent: hello.enrollmentToken !== undefined,
    publicKeySha256: publicKeySha256(hello.publicKeyPem),
    bootId: hello.bootId,
    daemonVersion: hello.daemonVersion,
    os: hello.os,
    arch: hello.arch,
    hostname: hello.hostname,
    capabilities: [...new Set(hello.capabilities)].sort(),
  }
  return Buffer.from(`dsh-remote-control.v1\n${challenge}\n${JSON.stringify(fields)}`, 'utf8')
}

/** Verify the Ed25519 challenge proof carried by a hello frame. */
export function verifyHello(challenge: string, hello: HelloFrame): boolean {
  try {
    return verify(
      null,
      signaturePayload(challenge, hello),
      createPublicKey(hello.publicKeyPem),
      Buffer.from(hello.signature, 'base64'),
    )
  } catch {
    return false
  }
}
