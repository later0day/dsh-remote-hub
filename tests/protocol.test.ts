import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { parseClientFrame, publicKeySha256, signaturePayload, verifyHello, type HelloFrame } from '../src/protocol.ts'

function hello(capabilities: string[] = ['heartbeat-v1']): { frame: HelloFrame; privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'] } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const unsigned: Omit<HelloFrame, 'type' | 'signature'> = {
    protocol: 1,
    enrollmentToken: 'dshr_secret-never-in-proof',
    publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
    bootId: '00000000-0000-4000-8000-000000000001',
    daemonVersion: '0.1.0', os: 'linux', arch: 'x64', hostname: 'test', capabilities,
  }
  const signature = sign(null, signaturePayload('challenge', unsigned), privateKey).toString('base64')
  return { frame: { type: 'hello', ...unsigned, signature }, privateKey }
}

describe('remote protocol', () => {
  it('verifies deterministic Ed25519 proof without copying enrollment token into it', () => {
    const a = hello(['z', 'heartbeat-v1', 'a'])
    const b = { ...a.frame, capabilities: ['a', 'z', 'heartbeat-v1'] }
    const payload = signaturePayload('challenge', a.frame)
    expect(payload.toString()).not.toContain('secret-never-in-proof')
    expect(signaturePayload('challenge', b)).toEqual(payload)
    expect(verifyHello('challenge', a.frame)).toBe(true)
    expect(verifyHello('other', a.frame)).toBe(false)
    expect(publicKeySha256(a.frame.publicKeyPem)).toMatch(/^[A-Za-z0-9_-]{43}$/u)
  })

  it('parses strict hello/heartbeat frames and refuses malformed input', () => {
    const { frame } = hello()
    expect(parseClientFrame(JSON.stringify(frame))).toEqual(frame)
    expect(parseClientFrame(JSON.stringify({ type: 'heartbeat', generation: 2, seq: 1, bootId: frame.bootId, sentAt: new Date().toISOString(), health: { daemon: 'ok' } }))).toMatchObject({ type: 'heartbeat', generation: 2, seq: 1 })
    expect(() => parseClientFrame('{')).toThrow(/valid JSON/u)
    expect(() => parseClientFrame(JSON.stringify({ ...frame, deviceId: 'also-set' }))).toThrow(/exactly one/u)
    expect(() => parseClientFrame(JSON.stringify({ type: 'heartbeat', generation: 0 }))).toThrow(/malformed/u)
  })
})
