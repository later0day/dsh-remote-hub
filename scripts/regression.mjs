// Full-stack regression runner: enrolls one daemon, runs every phase suite
// against a live staging profile, revokes the test host, exits 0 only when
// all suites pass. Phase-1 suite is self-contained (enrolls its own throwaway
// identities); the remaining suites share the daemon this script enrolls.
//
// Usage:
//   node scripts/regression.mjs <mcp-base> <admin-token-file> [--keep]
//
// <mcp-base> is like http://172.28.164.160:3081/mcp — the suites append _admin.
// --keep leaves the enrolled daemon running and prints its state path.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const argv = process.argv.slice(2)
const [base, tokenFile] = argv
const keep = argv.includes('--keep')
if (base === undefined || tokenFile === undefined) {
  console.error('usage: regression.mjs <mcp-base> <admin-token-file> [--keep]')
  process.exit(2)
}
const daemonCli = process.env.DAEMON_CLI ?? '/var/tmp/dsh-remote-daemon/lib/cli.js'
const adminToken = readFileSync(tokenFile, 'utf8').trim()
const stageDir = mkdtempSync(join(tmpdir(), 'dsh-regression-'))
const statePath = join(stageDir, 'state.json')
const wsServer = `${base.replace(/^http/u, 'ws').replace(/\/mcp$/u, '')}/remote/v1`

const client = new Client({ name: 'regression', version: '1' })
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/_admin`), {
  requestInit: { headers: { Authorization: `Bearer ${adminToken}` } },
}))
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 })
  return { isError: r.isError === true, value: r.structuredContent ?? {}, text: r.content?.map(p => p.text).join('\n') ?? '' }
}

function run(cmd, args) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [cmd, ...args], { stdio: ['ignore', 'inherit', 'inherit'] })
    child.on('exit', code => resolve(code ?? 1))
  })
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

let daemon
const results = []
try {
  // ── enroll one shared daemon ────────────────────────────────────────────
  console.log('\n== enrolling shared regression daemon')
  const issued = await call('create_host_enrollment', { label: 'regression', ttlSeconds: 60 })
  if (issued.isError) throw new Error(issued.text)
  const enrollExit = await run(daemonCli, ['enroll', '--server', wsServer, '--token', issued.value.token, '--state', statePath])
  if (enrollExit !== 0) throw new Error('shared daemon enrollment failed')
  daemon = spawn(process.execPath, [daemonCli, 'run', '--state', statePath], { stdio: ['ignore', 'ignore', 'inherit'] })
  const state = JSON.parse(readFileSync(statePath, 'utf8'))
  for (let i = 0; i < 30; i++) {
    const host = await call('get_host', { hostId: state.deviceId })
    if (host.value.host?.state === 'online') break
    await sleep(500)
  }
  console.log(`shared daemon online: ${state.deviceId}`)

  // ── suites ──────────────────────────────────────────────────────────────
  const suites = [
    { name: 'phase1-identity (self-contained)', script: 'e2e-check.mjs', args: [base, tokenFile, daemonCli] },
    { name: 'phase2-exec', script: 'e2e-exec.mjs', args: [base, tokenFile, statePath] },
    { name: 'phase2-files', script: 'e2e-files.mjs', args: [base, tokenFile, statePath] },
    { name: 'phase3-pty', script: 'e2e-pty.mjs', args: [base, tokenFile, statePath] },
    { name: 'remote-projects', script: 'e2e-remote-projects.mjs', args: [base, tokenFile, statePath] },
  ]
  for (const suite of suites) {
    console.log(`\n== ${suite.name}`)
    const code = await run(join(import.meta.dirname, suite.script), suite.args)
    results.push({ name: suite.name, ok: code === 0 })
  }
} finally {
  // ── cleanup ─────────────────────────────────────────────────────────────
  if (daemon !== undefined && !keep) daemon.kill('SIGTERM')
  try {
    const state = JSON.parse(readFileSync(statePath, 'utf8'))
    await call('revoke_host', { hostId: state.deviceId, reason: 'regression complete' })
  } catch { /* enrollment may have failed */ }
  await client.close()
  if (!keep) rmSync(stageDir, { recursive: true, force: true })
  else console.log(`daemon kept: state=${statePath}`)
}

const failed = results.filter(r => !r.ok)
console.log(`\n${'='.repeat(60)}`)
console.log(`REGRESSION: ${results.length - failed.length}/${results.length} suites passed`)
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`)
if (failed.length > 0) {
  console.log(`failed: ${failed.map(f => f.name).join(' | ')}`)
  process.exitCode = 1
}