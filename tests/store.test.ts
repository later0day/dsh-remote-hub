import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RemoteHubStore } from '../src/store.ts'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function fixture(now = 1_800_000_000_000) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-remote-hub-')); roots.push(root)
  const path = join(root, 'state.json')
  let time = now
  return { path, store: new RemoteHubStore(path, () => time), advance: (ms: number) => { time += ms } }
}

function identity() {
  const { publicKey } = generateKeyPairSync('ed25519')
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    facts: { bootId: 'boot-1', daemonVersion: '0.1.0', os: 'linux', arch: 'x64', hostname: 'host', capabilities: ['z', 'a'] },
  }
}

describe('RemoteHubStore', () => {
  it('consumes enrollment once, advances generation, persists, and revokes', () => {
    const f = fixture()
    const issued = f.store.issueEnrollment('worker-a', 60)
    expect(f.store.listEnrollments()).toHaveLength(1)
    const id = identity()
    const host = f.store.registerHost(issued.token, id.publicKeyPem, id.facts)
    expect(host).toMatchObject({ label: 'worker-a', connectionGeneration: 1, capabilities: ['a', 'z'] })
    expect(f.store.listEnrollments()).toHaveLength(0)
    expect(() => f.store.registerHost(issued.token, id.publicKeyPem, id.facts)).toThrow(/invalid or expired/u)

    const active = f.store.activateHost(host.id, id.publicKeyPem, { ...id.facts, bootId: 'boot-2' })
    expect(active.connectionGeneration).toBe(2)
    expect(new RemoteHubStore(f.path).getHost(host.id)?.bootId).toBe('boot-2')

    f.store.revokeHost(host.id, 'test')
    expect(() => f.store.activateHost(host.id, id.publicKeyPem, id.facts)).toThrow(/revoked/u)
    expect(new RemoteHubStore(f.path).getHost(host.id)?.revokedReason).toBe('test')
  })

  it('expires one-time enrollments and fails loudly on store corruption', () => {
    const f = fixture()
    const issued = f.store.issueEnrollment('short', 30)
    f.advance(31_000)
    expect(f.store.listEnrollments()).toEqual([])
    const id = identity()
    expect(() => f.store.registerHost(issued.token, id.publicKeyPem, id.facts)).toThrow(/expired/u)

    writeFileSync(f.path, '{broken')
    expect(() => new RemoteHubStore(f.path)).toThrow(/cannot read store/u)
    expect(readFileSync(f.path, 'utf8')).toBe('{broken')
  })
})
