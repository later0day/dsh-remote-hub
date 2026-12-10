import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WebResourceRoute } from '@deepseek-ai/dsh-host-webserver'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerDistributionRoutes, type DistributionHttpServer } from '../src/distribution.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function setup(overrides: { installer?: string; sha256?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-remote-distribution-'))
  roots.push(root)
  const packageBytes = Buffer.from('daemon-package')
  const sha256 = overrides.sha256 ?? createHash('sha256').update(packageBytes).digest('hex')
  writeFileSync(join(root, 'install.sh'), overrides.installer ?? [
    "SERVER='__DSH_REMOTE_SERVER__'",
    "PACKAGE='__DSH_REMOTE_PACKAGE_URL__'",
    "SHA='__DSH_REMOTE_PACKAGE_SHA256__'",
    '',
  ].join('\n'))
  writeFileSync(join(root, 'daemon.tgz'), packageBytes)
  writeFileSync(join(root, 'manifest.json'), JSON.stringify({
    kind: 'dsh-remote-daemon/distribution', version: '0.1.0', packageFile: 'daemon.tgz', sha256,
  }))

  const routes: WebResourceRoute[] = []
  const disposers = [vi.fn(), vi.fn(), vi.fn(), vi.fn()]
  const webServer = {
    register(route: WebResourceRoute) {
      routes.push(route)
      return disposers[routes.length - 1] ?? vi.fn()
    },
  } as DistributionHttpServer
  const dispose = registerDistributionRoutes(webServer, root, '/remote', 'wss://dsh.example/remote/v1')
  const route = (path: string): WebResourceRoute => {
    const found = routes.find(value => value.path === path)
    if (found === undefined) throw new Error(`missing route ${path}`)
    return found
  }
  return { root, route, dispose, disposers, sha256, packageBytes }
}

describe('daemon distribution routes', () => {
  it('renders request-specific installer defaults without exposing enrollment data', async () => {
    const { route, sha256 } = setup()
    const response = await route('/remote/install.sh').resource(new Request('http://x/remote/install.sh'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/x-shellscript')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.text()).toBe([
      "SERVER='wss://dsh.example/remote/v1'",
      "PACKAGE='https://dsh.example/remote/package.tgz'",
      `SHA='${sha256}'`,
      '',
    ].join('\n'))
  })

  it('serves a verified package, checksum and manifest', async () => {
    const { route, sha256, packageBytes } = setup()
    const packageResponse = await route('/remote/package.tgz').resource(new Request('https://dsh.example/remote/package.tgz'))
    expect(Buffer.from(await packageResponse.arrayBuffer())).toEqual(packageBytes)
    expect(packageResponse.headers.get('content-disposition')).toContain('daemon.tgz')

    const checksum = await route('/remote/package.tgz.sha256').resource(new Request('https://dsh.example/remote/package.tgz.sha256'))
    expect(await checksum.text()).toBe(`${sha256}  package.tgz\n`)

    const manifest = await route('/remote/manifest.json').resource(new Request('https://dsh.example/remote/manifest.json'))
    expect(await manifest.json()).toEqual({
      kind: 'dsh-remote-daemon/distribution',
      version: '0.1.0',
      packageFile: 'package.tgz',
      packageUrl: 'https://dsh.example/remote/package.tgz',
      sha256,
    })
  })

  it('disposes every route', () => {
    const { dispose, disposers } = setup()
    dispose()
    for (const disposer of disposers) expect(disposer).toHaveBeenCalledOnce()
  })

  it('fails closed with a service error for package tampering or incomplete templates', async () => {
    const badSha = setup({ sha256: '0'.repeat(64) })
    const packageResponse = await badSha.route('/remote/package.tgz')
      .resource(new Request('https://dsh.example/remote/package.tgz'))
    expect(packageResponse.status).toBe(503)

    const badTemplate = setup({ installer: "SERVER='__DSH_REMOTE_SERVER__'\n" })
    const installerResponse = await badTemplate.route('/remote/install.sh')
      .resource(new Request('https://dsh.example/remote/install.sh'))
    expect(installerResponse.status).toBe(503)
  })

  it('reloads an atomically replaced distribution instead of pinning stale assets', async () => {
    const { root, route } = setup()
    const first = await route('/remote/package.tgz').resource(new Request('https://dsh.example/remote/package.tgz'))
    expect(Buffer.from(await first.arrayBuffer())).toEqual(Buffer.from('daemon-package'))

    const nextPackage = Buffer.from('updated-daemon-package')
    const nextSha = createHash('sha256').update(nextPackage).digest('hex')
    writeFileSync(join(root, 'next.tgz'), nextPackage)
    writeFileSync(join(root, 'manifest.json'), JSON.stringify({
      kind: 'dsh-remote-daemon/distribution', version: '0.1.1+test', packageFile: 'next.tgz', sha256: nextSha,
    }))

    const second = await route('/remote/package.tgz').resource(new Request('https://dsh.example/remote/package.tgz'))
    expect(Buffer.from(await second.arrayBuffer())).toEqual(nextPackage)
  })

  it('rolls back earlier routes when registration fails partway through', () => {
    const root = setup().root
    const firstDisposer = vi.fn()
    const webServer = {
      register(route: WebResourceRoute) {
        if (route.path === '/remote/manifest.json') throw new Error('route collision')
        return firstDisposer
      },
    } as DistributionHttpServer
    expect(() => registerDistributionRoutes(webServer, root, '/remote', 'wss://dsh.example/remote/v1'))
      .toThrow(/route collision/u)
    expect(firstDisposer).toHaveBeenCalledOnce()
  })
})
