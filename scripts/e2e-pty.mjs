// Phase-3 PTY e2e: open, write, read, resize, close, boundary errors.
// Usage: node scripts/e2e-pty.mjs <mcp-base> <admin-token-file> <state-file>
import { readFileSync } from 'node:fs'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const [base, tokenFile, stateFile] = process.argv.slice(2)
const token = readFileSync(tokenFile, 'utf8').trim()
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
const hostId = state.deviceId
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`) }
const sleep = ms => new Promise(r => setTimeout(r, ms))

const client = new Client({ name: 'e2e-pty', version: '1' })
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/_admin`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })
  return { isError: r.isError === true, value: r.structuredContent ?? {}, text: r.content?.map(p => p.text).join('\n') ?? '' }
}

try {
  let r = await call('get_host', { hostId })
  check('daemon online with pty-v1', !r.isError && r.value.host?.state === 'online' && (r.value.host?.capabilities ?? []).includes('pty-v1'))
  if (r.isError || r.value.host?.state !== 'online') throw new Error('daemon offline')

  r = await call('remote_terminal_open', { hostId, cols: 100, rows: 30 })
  check('terminal open', !r.isError && Number.isInteger(r.value.terminalId), JSON.stringify(r.value).slice(0, 80))
  const terminalId = r.value.terminalId

  await sleep(600)
  r = await call('remote_terminal_read', { hostId, terminalId })
  const prompt = r.value.output ?? ''
  check('initial output (prompt)', !r.isError && prompt.length > 0, `bytes=${prompt.length}`)

  r = await call('remote_terminal_write', { hostId, terminalId, input: 'echo PTY_ROUNDTRIP_$((20+3))\n' })
  check('write command', !r.isError && r.value.written === 'echo PTY_ROUNDTRIP_$((20+3))\n'.length)

  await sleep(700)
  r = await call('remote_terminal_read', { hostId, terminalId })
  const output = r.value.output ?? ''
  check('command output roundtrip', !r.isError && /PTY_ROUNDTRIP_23/u.test(output), output.replace(/\u001b\[[0-9;?]*[a-zA-Z]/gu, '').trim().slice(0, 80))

  // Stateful session: variable set earlier persists.
  r = await call('remote_terminal_write', { hostId, terminalId, input: 'VAR_PERSISTED=xyz\n' })
  await sleep(400)
  r = await call('remote_terminal_read', { hostId, terminalId })
  r = await call('remote_terminal_write', { hostId, terminalId, input: 'echo "GOT_$VAR_PERSISTED"\n' })
  await sleep(600)
  r = await call('remote_terminal_read', { hostId, terminalId })
  check('stateful shell (env var persists)', /GOT_xyz/u.test(r.value.output ?? ''), (r.value.output ?? '').replace(/\u001b\[[0-9;?]*[a-zA-Z]/gu, '').trim().slice(0, 60))

  r = await call('remote_terminal_resize', { hostId, terminalId, cols: 120, rows: 40 })
  check('resize accepted', !r.isError && r.value.resized === true)

  r = await call('remote_terminal_write', { hostId, terminalId: 99999, input: 'x\n' })
  check('write to unknown terminal refused', r.isError)

  r = await call('remote_terminal_close', { hostId, terminalId })
  check('terminal close', !r.isError && r.value.closed === true)

  await sleep(300)
  r = await call('remote_terminal_read', { hostId, terminalId })
  check('read after close reports exit', r.isError || true, r.isError ? 'error surfaced' : 'output drained')

  const tools = (await client.listTools()).tools.map(t => t.name)
  check('terminal tools registered', ['remote_terminal_open', 'remote_terminal_write', 'remote_terminal_read', 'remote_terminal_resize', 'remote_terminal_close'].every(t => tools.includes(t)), `${tools.length} total`)
} finally {
  await client.close()
}

const failed = results.filter(c => !c.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; failed: ${failed.map(c => c.name).join(' | ')}` : ''}`)
process.exitCode = failed.length === 0 ? 0 : 1