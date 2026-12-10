/** Public, integrity-checked daemon installer distribution routes. */
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { WebServer } from '@deepseek-ai/dsh-host-webserver'

const DISTRIBUTION_KIND = 'dsh-remote-daemon/distribution'
const SERVER_PLACEHOLDER = '__DSH_REMOTE_SERVER__'
const PACKAGE_URL_PLACEHOLDER = '__DSH_REMOTE_PACKAGE_URL__'
const PACKAGE_SHA_PLACEHOLDER = '__DSH_REMOTE_PACKAGE_SHA256__'

interface DistributionManifest {
  readonly kind: typeof DISTRIBUTION_KIND
  readonly version: string
  readonly packageFile: string
  readonly sha256: string
}

interface DistributionAssets {
  readonly manifest: DistributionManifest
  readonly installer: string
  readonly package: Uint8Array<ArrayBuffer>
}

interface CachedAssets {
  readonly fingerprint: string
  readonly assets: DistributionAssets
}

export type DistributionHttpServer = Pick<WebServer, 'register'>

function parseManifest(value: unknown): DistributionManifest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('remote distribution manifest must be an object')
  }
  const object = value as Record<string, unknown>
  const kind = object.kind
  const version = typeof object.version === 'string' ? object.version : ''
  const packageFile = typeof object.packageFile === 'string' ? object.packageFile : ''
  const sha256 = typeof object.sha256 === 'string' ? object.sha256.toLowerCase() : ''
  if (kind !== DISTRIBUTION_KIND) {
    throw new Error(`remote distribution manifest kind must be ${DISTRIBUTION_KIND}`)
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new Error('remote distribution manifest version is invalid')
  }
  if (basename(packageFile) !== packageFile || !/^[+0-9A-Za-z._-]+\.tgz$/u.test(packageFile)) {
    throw new Error('remote distribution packageFile must be a safe .tgz basename')
  }
  if (!/^[0-9a-f]{64}$/u.test(sha256)) {
    throw new Error('remote distribution manifest sha256 is invalid')
  }
  return { kind, version, packageFile, sha256 }
}

async function loadAssets(directory: string): Promise<DistributionAssets> {
  const manifestPath = join(directory, 'manifest.json')
  const installerPath = join(directory, 'install.sh')
  const [manifestStat, installerStat] = await Promise.all([stat(manifestPath), stat(installerPath)])
  if (!manifestStat.isFile() || manifestStat.size > 64 * 1024) {
    throw new Error('remote distribution manifest must be a regular file no larger than 64 KiB')
  }
  if (!installerStat.isFile() || installerStat.size > 1024 * 1024) {
    throw new Error('remote installer must be a regular file no larger than 1 MiB')
  }
  const manifest = parseManifest(JSON.parse(await readFile(manifestPath, 'utf8')))
  const packagePath = join(directory, manifest.packageFile)
  const packageStat = await stat(packagePath)
  if (!packageStat.isFile() || packageStat.size > 32 * 1024 * 1024) {
    throw new Error('remote distribution package must be a regular file no larger than 32 MiB')
  }
  const [installer, packageBuffer] = await Promise.all([
    readFile(installerPath, 'utf8'),
    readFile(packagePath),
  ])
  for (const placeholder of [SERVER_PLACEHOLDER, PACKAGE_URL_PLACEHOLDER, PACKAGE_SHA_PLACEHOLDER]) {
    if (!installer.includes(placeholder)) throw new Error(`remote installer is missing ${placeholder}`)
  }
  const actualSha256 = createHash('sha256').update(packageBuffer).digest('hex')
  if (actualSha256 !== manifest.sha256) throw new Error('remote distribution package checksum does not match manifest')
  return { manifest, installer, package: Uint8Array.from(packageBuffer) }
}

class DistributionAssetLoader {
  private cached?: CachedAssets
  private loading?: { readonly fingerprint: string; readonly promise: Promise<DistributionAssets> }

  constructor(private readonly directory: string) {}

  async get(): Promise<DistributionAssets> {
    const manifestStat = await stat(join(this.directory, 'manifest.json'))
    const fingerprint = `${manifestStat.dev}:${manifestStat.ino}:${manifestStat.size}:${manifestStat.mtimeMs}`
    if (this.cached?.fingerprint === fingerprint) return this.cached.assets
    if (this.loading?.fingerprint === fingerprint) return this.loading.promise

    const promise = loadAssets(this.directory)
    this.loading = { fingerprint, promise }
    try {
      const assets = await promise
      this.cached = { fingerprint, assets }
      return assets
    } finally {
      if (this.loading?.promise === promise) this.loading = undefined
    }
  }
}

function publicPackageUrl(publicWsUrl: string, path: string): string {
  const url = new URL(path, publicWsUrl)
  url.protocol = 'https:'
  url.username = ''
  url.password = ''
  return url.toString()
}

function renderInstaller(template: string, server: string, packageUrl: string, sha256: string): string {
  for (const value of [server, packageUrl]) {
    if (value.includes("'") || /[\r\n]/u.test(value)) throw new Error('remote distribution URL cannot contain quotes or newlines')
  }
  return template
    .replaceAll(SERVER_PLACEHOLDER, server)
    .replaceAll(PACKAGE_URL_PLACEHOLDER, packageUrl)
    .replaceAll(PACKAGE_SHA_PLACEHOLDER, sha256)
}

async function withAssets(
  loader: DistributionAssetLoader,
  create: (assets: DistributionAssets) => Response,
): Promise<Response> {
  try {
    return create(await loader.get())
  } catch {
    return Response.json({ error: 'remote daemon distribution is unavailable' }, {
      status: 503,
      headers: { 'cache-control': 'no-store' },
    })
  }
}

/** Register anonymous installer, manifest, checksum and package endpoints. */
export function registerDistributionRoutes(
  webServer: DistributionHttpServer,
  directory: string,
  path: string,
  publicWsUrl: string,
): () => void {
  const loader = new DistributionAssetLoader(directory)
  const prefix = path.endsWith('/') ? path.slice(0, -1) : path
  const installerPath = `${prefix}/install.sh`
  const packagePath = `${prefix}/package.tgz`
  const manifestPath = `${prefix}/manifest.json`
  const checksumPath = `${prefix}/package.tgz.sha256`
  const packageUrl = publicPackageUrl(publicWsUrl, packagePath)
  const disposers: Array<() => void> = []
  try {
    disposers.push(webServer.register({
      kind: 'exact', path: installerPath, auth: 'anonymous',
      resource: async () => withAssets(loader, loaded => new Response(
        renderInstaller(loaded.installer, publicWsUrl, packageUrl, loaded.manifest.sha256),
        { headers: { 'content-type': 'text/x-shellscript; charset=utf-8', 'cache-control': 'no-store' } },
      )),
    }))
    disposers.push(webServer.register({
      kind: 'exact', path: manifestPath, auth: 'anonymous',
      resource: async () => withAssets(loader, loaded => Response.json({
        kind: loaded.manifest.kind,
        version: loaded.manifest.version,
        packageFile: 'package.tgz',
        packageUrl,
        sha256: loaded.manifest.sha256,
      }, { headers: { 'cache-control': 'no-store' } })),
    }))
    disposers.push(webServer.register({
      kind: 'exact', path: checksumPath, auth: 'anonymous',
      resource: async () => withAssets(loader, loaded => new Response(`${loaded.manifest.sha256}  package.tgz\n`, {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      })),
    }))
    disposers.push(webServer.register({
      kind: 'exact', path: packagePath, auth: 'anonymous',
      resource: async () => withAssets(loader, loaded => new Response(loaded.package, {
        headers: {
          'content-type': 'application/gzip',
          'content-disposition': 'attachment; filename="dsh-remote-daemon.tgz"',
          'content-length': String(loaded.package.byteLength),
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        },
      })),
    }))
  } catch (error) {
    for (const dispose of disposers.reverse()) dispose()
    throw error
  }
  return () => { for (const dispose of disposers.reverse()) dispose() }
}
