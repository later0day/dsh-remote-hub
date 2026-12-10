/** Configuration for the remote-host WSS control plane. */
import { posix } from 'node:path'
import type { Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

export interface Config {
  routePath: string
  publicWsUrl?: string
  storePath?: string
  enrollmentTtlSeconds: number
  helloTimeoutSeconds: number
  heartbeatIntervalSeconds: number
  leaseSeconds: number
  maxPayloadBytes: number
  /**
   * Remote absolute directory roots the hub may dispatch into. An empty list
   * disables exec and file tools entirely; every cwd and file path must resolve
   * (lexically, before dispatch) under one of these roots. The daemon still
   * runs as its own OS user, so this is a routing constraint, not a sandbox.
   */
  remoteRoots: string[]
  /** Refuse exec/file operations when a host is not online. */
  execTimeoutSeconds: number
  /** Remote-project registry store; defaults to $DSH_HOME/remote-hub/remote-projects.json. */
  remoteProjectStorePath?: string
  /** Directory containing install.sh, manifest.json and the daemon package. */
  distributionDir?: string
  /** Public path prefix for installer distribution routes. */
  distributionPath: string
  /** Browser inventory refresh interval. */
  browserPollSeconds: Volatile<number>
  /** Browser inventory request deadline. */
  browserRequestTimeoutSeconds: Volatile<number>
}

export const Config = z.object({
  routePath: z.string().default('/remote/v1'),
  publicWsUrl: z.string(),
  storePath: z.string(),
  enrollmentTtlSeconds: z.natural().min(30).default(600),
  helloTimeoutSeconds: z.natural().min(1).default(10),
  heartbeatIntervalSeconds: z.natural().min(1).default(15),
  leaseSeconds: z.natural().min(3).default(60),
  maxPayloadBytes: z.natural().min(1024).default(1024 * 1024),
  remoteRoots: z.array(z.string()).default([]),
  execTimeoutSeconds: z.natural().min(5).default(90),
  remoteProjectStorePath: z.string(),
  distributionDir: z.string(),
  distributionPath: z.string().default('/remote'),
  browserPollSeconds: z.natural().min(5).default(15).volatile(),
  browserRequestTimeoutSeconds: z.natural().min(1).default(10).volatile(),
})

export interface ResolvedConfig extends Config {
  routePath: string
  enrollmentTtlSeconds: number
  helloTimeoutSeconds: number
  heartbeatIntervalSeconds: number
  leaseSeconds: number
  maxPayloadBytes: number
  remoteRoots: string[]
  execTimeoutSeconds: number
  remoteProjectStorePath?: string
}

/** Normalized lexical POSIX containment used before the daemon performs canonical checks. */
export function underRoot(roots: readonly string[], path: string): boolean {
  if (roots.length === 0 || !path.startsWith('/')) return false
  const target = posix.normalize(path)
  return roots.some(root => {
    if (!root.startsWith('/')) return false
    const base = posix.normalize(root)
    return base === '/' || target === base || target.startsWith(`${base}/`)
  })
}
