import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ResolvedConfig } from '../src/config.ts'
import { RemoteHub } from '../src/hub.ts'
import { RemoteHubStore } from '../src/store.ts'

const HUB_CONFIG: ResolvedConfig = {
  routePath: '/remote/v1', enrollmentTtlSeconds: 600, helloTimeoutSeconds: 10,
  heartbeatIntervalSeconds: 15, leaseSeconds: 60, maxPayloadBytes: 1024 * 1024,
  remoteRoots: [], execTimeoutSeconds: 90, distributionPath: '/remote',
  browserPollSeconds: { get: () => 15 },
  browserRequestTimeoutSeconds: { get: () => 10 },
}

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

    const active = f.store.activateHost(host.id, id.publicKeyPem, { ...id.facts, bootId: 'boot-2' }, {
      lastHeartbeatAt: '2027-01-15T07:59:00.000Z',
      remoteAddress: '198.51.100.6',
    })
    expect(active).toMatchObject({
      connectionGeneration: 2,
      lastHeartbeatAt: '2027-01-15T07:59:00.000Z',
      remoteAddress: '198.51.100.6',
    })
    f.store.recordHostSeen(host.id, '2027-01-15T08:00:00.000Z', '198.51.100.7')
    expect(new RemoteHubStore(f.path).getHost(host.id)).toMatchObject({
      bootId: 'boot-2',
      lastHeartbeatAt: '2027-01-15T08:00:00.000Z',
      remoteAddress: '198.51.100.7',
    })
    const hub = new RemoteHub(f.store, HUB_CONFIG, { info: () => undefined, warn: () => undefined })
    expect(hub.getHost(host.id)).toMatchObject({
      state: 'offline',
      lastHeartbeatAt: '2027-01-15T08:00:00.000Z',
      remoteAddress: '198.51.100.7',
    })
    hub.close()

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
