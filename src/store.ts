/** Durable host identities and one-time enrollment records. */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { publicKeySha256 } from './protocol.ts'
import type { DaemonFacts, EnrollmentRecord, EnrollmentView, HostRecord, HubStoreData } from './types.ts'

const EMPTY: HubStoreData = { version: 1, hosts: [], enrollments: [] }

interface HostSeen {
  readonly lastHeartbeatAt: string
  readonly remoteAddress?: string
}

function seenFields(seen: HostSeen | undefined) {
  if (seen === undefined) return {}
  return {
    lastHeartbeatAt: seen.lastHeartbeatAt,
    ...(seen.remoteAddress === undefined ? {} : { remoteAddress: seen.remoteAddress }),
  }
}

export function defaultHubStorePath(): string {
  return join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'remote-hub', 'state.json')
}

function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token).digest()
}

function equalHash(hex: string, token: string): boolean {
  const expected = Buffer.from(hex, 'hex')
  const actual = tokenHash(token)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function parseStore(raw: string): HubStoreData {
  const value: unknown = JSON.parse(raw)
  if (value === null || typeof value !== 'object') throw new Error('remote-hub store must be an object')
  const row = value as Partial<HubStoreData>
  if (row.version !== 1 || !Array.isArray(row.hosts) || !Array.isArray(row.enrollments)) {
    throw new Error('remote-hub store has an unsupported or malformed schema')
  }
  return { version: 1, hosts: row.hosts, enrollments: row.enrollments }
}

export class RemoteHubStore {
  private data: HubStoreData

  constructor(
    private readonly path: string = defaultHubStorePath(),
    private readonly now: () => number = Date.now,
  ) {
    try { this.data = parseStore(readFileSync(path, 'utf8')) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new Error(`remote-hub: cannot read store ${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
      this.data = EMPTY
    }
  }

  listHosts(): readonly HostRecord[] {
    return this.data.hosts
  }

  getHost(id: string): HostRecord | undefined {
    return this.data.hosts.find(host => host.id === id)
  }

  listEnrollments(): readonly EnrollmentView[] {
    this.pruneExpired(false)
    return this.data.enrollments.map(({ id, label, createdAt, expiresAt }) => ({ id, label, createdAt, expiresAt }))
  }

  issueEnrollment(label: string, ttlSeconds: number): { token: string; enrollment: EnrollmentView } {
    this.pruneExpired(false)
    const token = `dshr_${randomBytes(32).toString('base64url')}`
    const createdAt = new Date(this.now()).toISOString()
    const record: EnrollmentRecord = {
      id: randomUUID(), label,
      tokenSha256: tokenHash(token).toString('hex'),
      createdAt,
      expiresAt: new Date(this.now() + ttlSeconds * 1000).toISOString(),
    }
    this.data = { ...this.data, enrollments: [...this.data.enrollments, record] }
    this.save()
    return { token, enrollment: { id: record.id, label, createdAt, expiresAt: record.expiresAt } }
  }

  cancelEnrollment(id: string): boolean {
    const before = this.data.enrollments.length
    this.data = { ...this.data, enrollments: this.data.enrollments.filter(row => row.id !== id) }
    if (before === this.data.enrollments.length) return false
    this.save()
    return true
  }

  /** Consume an enrollment and create a device identity in one durable write. */
  registerHost(token: string, publicKeyPem: string, facts: DaemonFacts, seen?: HostSeen): HostRecord {
    const now = this.now()
    const enrollment = this.data.enrollments.find(row => new Date(row.expiresAt).getTime() > now && equalHash(row.tokenSha256, token))
    if (enrollment === undefined) throw new Error('invalid or expired enrollment token')
    const keyHash = publicKeySha256(publicKeyPem)
    if (this.data.hosts.some(host => host.publicKeySha256 === keyHash && host.revokedAt === undefined)) {
      throw new Error('device key is already enrolled')
    }
    const at = new Date(now).toISOString()
    const host: HostRecord = {
      id: randomUUID(), label: enrollment.label,
      publicKeyPem, publicKeySha256: keyHash,
      ...facts,
      ...seenFields(seen),
      capabilities: [...new Set(facts.capabilities)].sort(),
      createdAt: at, updatedAt: at, connectionGeneration: 1,
    }
    this.data = {
      version: 1,
      hosts: [...this.data.hosts, host],
      enrollments: this.data.enrollments.filter(row => row.id !== enrollment.id && new Date(row.expiresAt).getTime() > now),
    }
    this.save()
    return host
  }

  /** Authenticate and advance the fencing generation for an existing host. */
  activateHost(id: string, publicKeyPem: string, facts: DaemonFacts, seen?: HostSeen): HostRecord {
    const current = this.getHost(id)
    if (current === undefined) throw new Error('unknown device')
    if (current.revokedAt !== undefined) throw new Error('device is revoked')
    if (current.publicKeySha256 !== publicKeySha256(publicKeyPem)) throw new Error('device public key does not match enrollment')
    const updated: HostRecord = {
      ...current, ...facts,
      ...seenFields(seen),
      capabilities: [...new Set(facts.capabilities)].sort(),
      connectionGeneration: current.connectionGeneration + 1,
      updatedAt: new Date(this.now()).toISOString(),
    }
    this.replaceHost(updated)
    return updated
  }

  /** Persist the most recent connection facts for offline inventory. */
  recordHostSeen(id: string, lastHeartbeatAt: string, remoteAddress?: string): HostRecord {
    const current = this.getHost(id)
    if (current === undefined) throw new Error(`unknown host ${id}`)
    const updated: HostRecord = {
      ...current,
      lastHeartbeatAt,
      ...(remoteAddress === undefined ? {} : { remoteAddress }),
      updatedAt: new Date(this.now()).toISOString(),
    }
    this.replaceHost(updated)
    return updated
  }

  revokeHost(id: string, reason?: string): HostRecord {
    const current = this.getHost(id)
    if (current === undefined) throw new Error(`unknown host ${id}`)
    if (current.revokedAt !== undefined) return current
    const at = new Date(this.now()).toISOString()
    const updated: HostRecord = {
      ...current, revokedAt: at,
      ...(reason === undefined || reason.trim() === '' ? {} : { revokedReason: reason.trim() }),
      updatedAt: at,
    }
    this.replaceHost(updated)
    return updated
  }

  private replaceHost(host: HostRecord): void {
    this.data = { ...this.data, hosts: this.data.hosts.map(row => row.id === host.id ? host : row) }
    this.save()
  }

  private pruneExpired(save: boolean): void {
    const now = this.now()
    const enrollments = this.data.enrollments.filter(row => new Date(row.expiresAt).getTime() > now)
    if (enrollments.length === this.data.enrollments.length) return
    this.data = { ...this.data, enrollments }
    if (save) this.save()
  }

  private save(): void {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    const temp = `${this.path}.${process.pid}.${randomUUID()}.tmp`
    writeFileSync(temp, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 0o600 })
    renameSync(temp, this.path)
  }
}
