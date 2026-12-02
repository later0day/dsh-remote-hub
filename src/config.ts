/** Configuration for the remote-host WSS control plane. */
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
})

export interface ResolvedConfig extends Config {
  routePath: string
  enrollmentTtlSeconds: number
  helloTimeoutSeconds: number
  heartbeatIntervalSeconds: number
  leaseSeconds: number
  maxPayloadBytes: number
}
