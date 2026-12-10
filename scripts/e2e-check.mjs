// Live Phase-1 acceptance against a running DSH staging profile.
// Usage: node scripts/e2e-check.mjs <mcp-base> <admin-token-file> <daemon-cli>
import { spawn } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import WebSocket from 'ws'

const [mcpBase, tokenFile, daemonCli] = process.argv.slice(2)
if (!mcpBase || !tokenFile || !daemonCli) throw new Error('usage: e2e-check.mjs <mcp-base> <admin-token-file> <daemon-cli>')
const token = readFileSync(tokenFile, 'utf8').trim()
const root = mkdtempSync(join(tmpdir(), 'dsh-remote-e2e-'))
const children = new Set()
const checks = []
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`) }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const client = new Client({ name: 'remote-hub-e2e', version: '1' })
await client.connect(new StreamableHTTPClientTransport(new URL(`${mcpBase}/_admin`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 })
  return { ok: !result.isError, value: result.structuredContent ?? {}, text: result.content?.map(part => part.text).join('\n') ?? '' }
}

function child(args) {
  const childProcess = spawn(process.execPath, [daemonCli, ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  childProcess.stderr.on('data', chunk => { if (stderr.length < 16_384) stderr += chunk.toString() })
  children.add(childProcess)
  childProcess.once('exit', () => children.delete(childProcess))
  return { process: childProcess, stderr: () => stderr }
}

const exited = (process, timeout = 15_000) => new Promise((resolve, reject) => {
  if (process.exitCode !== null) { resolve(process.exitCode); return }
  const timer = setTimeout(() => reject(new Error(`child ${process.pid} did not exit`)), timeout)
  process.once('exit', code => { clearTimeout(timer); resolve(code) })
})

async function host(hostId) {
  const result = await call('get_host', { hostId })
  if (!result.ok) throw new Error(result.text)
  return result.value.host
}

async function waitHost(hostId, predicate, timeout = 30_000) {
  const until = Date.now() + timeout
  let current
  while (Date.now() < until) {
    current = await host(hostId)
    if (predicate(current)) return current
    await sleep(250)
  }
  throw new Error(`host condition timed out: ${JSON.stringify(current)}`)
}

async function issue(label, ttlSeconds = 30) {
  const result = await call('create_host_enrollment', { label, ttlSeconds })
  if (!result.ok) throw new Error(result.text)
  return result.value
}

try {
  const tools = (await client.listTools()).tools.map(tool => tool.name)
  check('platform extension tools present', ['create_host_enrollment', 'list_host_enrollments', 'cancel_host_enrollment', 'list_hosts', 'get_host', 'revoke_host'].every(name => tools.includes(name)), `${tools.length} total`)

  const derived = `${mcpBase.replace(/^http/u, 'ws').replace(/\/mcp(\/_admin)?$/u, '')}/remote/v1`
  const first = await issue(`e2e-${Date.now()}`)
  // Prefer the staging network over the configured public origin: the issued
  // server carries publicWsUrl, which our test client cannot always reach
  // (self-signed TLS). Overriding keeps the suite local to <base>.
  first.server = derived
  check('one-time enrollment returned without persisting clear token in listing', typeof first.token === 'string' && !(JSON.stringify((await call('list_host_enrollments')).value).includes(first.token)))

  const noProtocol = await new Promise(resolve => {
    const ws = new WebSocket(first.server)
    let settled = false
    const finish = value => { if (!settled) { settled = true; resolve(value) } }
    ws.once('unexpected-response', (_req, res) => { console.log('probe: unexpected-response', res.statusCode); finish(res.statusCode === 426); res.resume() })
    ws.once('open', () => { ws.terminate(); finish(false) })
    ws.once('error', e => { console.log('probe: error', e.message); finish(false) })
    ws.once('close', () => { console.log('probe: close'); finish(false) })
    setTimeout(() => { try { ws.terminate() } catch {} }, 5000).unref?.()
  })
  check('WSS rejects missing subprotocol', noProtocol)

  const state = join(root, 'device.json')
  const enrolled = child(['enroll', '--server', first.server, '--token', first.token, '--state', state])
  check('enroll exits after saving identity', await exited(enrolled.process) === 0, enrolled.stderr().slice(-160))
  const saved = JSON.parse(readFileSync(state, 'utf8'))
  check('private state excludes enrollment token and is mode 0600', !JSON.stringify(saved).includes(first.token) && (statSync(state).mode & 0o077) === 0)
  let current = await host(saved.deviceId)
  check('newly enrolled host is offline generation 1', current.state === 'offline' && current.generation === 1)

  const replay = child(['enroll', '--server', first.server, '--token', first.token, '--state', join(root, 'replay.json')])
  check('consumed enrollment token cannot be replayed', await exited(replay.process) !== 0 && /invalid or expired/u.test(replay.stderr()))

  const daemon1 = child(['run', '--state', state])
  current = await waitHost(saved.deviceId, row => row.state === 'online' && row.generation >= 2)
  check('run authenticates and heartbeat is visible', current.lastHeartbeatAt !== undefined && current.capabilities.includes('heartbeat-v1'), `generation ${current.generation}`)

  daemon1.process.kill('SIGSTOP')
  current = await waitHost(saved.deviceId, row => row.state === 'offline', 80_000)
  check('missed heartbeat expires the central lease', current.state === 'offline')
  daemon1.process.kill('SIGCONT')
  current = await waitHost(saved.deviceId, row => row.state === 'online' && row.generation >= 3, 120_000)
  check('daemon reconnects with a higher fencing generation', current.generation >= 3, `generation ${current.generation}`)

  daemon1.process.kill('SIGSTOP')
  const priorGeneration = current.generation
  const daemon2 = child(['run', '--state', state])
  current = await waitHost(saved.deviceId, row => row.state === 'online' && row.generation > priorGeneration)
  daemon1.process.kill('SIGKILL')
  await exited(daemon1.process)
  check('new connection fences the stopped old generation', daemon2.process.exitCode === null, `generation ${current.generation}`)

  const revoked = await call('revoke_host', { hostId: saved.deviceId, reason: 'e2e complete' })
  check('revoke reports revoked state', revoked.ok && revoked.value.host.state === 'revoked')
  check('revocation stops the supervised daemon cleanly', await exited(daemon2.process) === 0 && /revoked/u.test(daemon2.stderr()))
  const reconnect = child(['run', '--state', state])
  check('revoked identity cannot reconnect or trigger a restart loop', await exited(reconnect.process) === 0 && /revoked/u.test(reconnect.stderr()))

  const cancelled = await issue(`cancel-${Date.now()}`)
  cancelled.server = derived
  const cancelledResult = await call('cancel_host_enrollment', { enrollmentId: cancelled.enrollmentId })
  const cancelledClient = child(['enroll', '--server', cancelled.server, '--token', cancelled.token, '--state', join(root, 'cancelled.json')])
  check('cancelled enrollment is refused', cancelledResult.ok && await exited(cancelledClient.process) !== 0)

  const expiring = await issue(`expire-${Date.now()}`, 30)
  expiring.server = derived
  await sleep(31_000)
  const expiredClient = child(['enroll', '--server', expiring.server, '--token', expiring.token, '--state', join(root, 'expired.json')])
  check('expired enrollment is refused', await exited(expiredClient.process) !== 0 && /expired/u.test(expiredClient.stderr()))
} finally {
  for (const childProcess of children) childProcess.kill('SIGKILL')
  await client.close().catch(() => undefined)
  rmSync(root, { recursive: true, force: true })
}

const failed = checks.filter(check => !check.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} passed${failed.length ? `; failed: ${failed.map(check => check.name).join(' | ')}` : ''}`)
process.exitCode = failed.length === 0 ? 0 : 1
