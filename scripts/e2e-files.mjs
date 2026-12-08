// Phase-2 file-channel e2e: write, read back, hash, page, and root-guard refusals.
// Usage: node scripts/e2e-files.mjs <mcp-base> <admin-token-file> <state-file>
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const [base, tokenFile, stateFile] = process.argv.slice(2)
const token = readFileSync(tokenFile, 'utf8').trim()
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
const hostId = state.deviceId
const testRoot = posix.normalize(process.env.E2E_REMOTE_ROOT ?? '/root/remote-projects')
const writePath = posix.join(testRoot, 'write-test.txt')
const bigPath = posix.join(testRoot, 'write-big.bin')
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`) }

const client = new Client({ name: 'e2e-files', version: '1' })
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/_admin`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })
  return { ok: !r.isError, value: r.structuredContent ?? {}, text: r.content?.map(p => p.text).join('\n') ?? '' }
}

try {
  let r = await call('get_host', { hostId })
  check('daemon online', r.ok && r.value.host?.state === 'online')
  if (!r.ok || r.value.host?.state !== 'online') throw new Error('daemon offline')

  const payload = Buffer.from('dsh remote file write test\n'.repeat(200))  // 5.2KB
  const sha = createHash('sha256').update(payload).digest('hex')
  r = await call('remote_write_file', { hostId, path: writePath, content: payload.toString('base64') })
  check('write 5.2KB file', r.ok && r.value.committed === true && r.value.sha256 === sha, `committed=${r.value.committed} sha-ok=${r.value.sha256 === sha}`)

  r = await call('remote_read_file', { hostId, path: writePath })
  const roundTrip = r.ok && Buffer.from(r.value.content ?? '', 'base64').equals(payload)
  check('read back and verify bytes', roundTrip, `bytes=${r.value.bytes}`)

  r = await call('remote_read_file', { hostId, path: writePath, offset: 0, maxBytes: 26 })
  check('paged read (26 bytes)', r.ok && r.value.bytes === 26 && Buffer.from(r.value.content ?? '', 'base64').toString() === 'dsh remote file write test')

  // 200KB binary payload: exercises multi-frame write and read paths.
  const big = Buffer.alloc(200_000)
  for (let i = 0; i < big.byteLength; i += 8) big.writeUInt32BE(i, i < big.byteLength - 4 ? i : big.byteLength - 4)
  const bigSha = createHash('sha256').update(big).digest('hex')
  r = await call('remote_write_file', { hostId, path: bigPath, content: big.toString('base64') })
  check('write 200KB binary', r.ok && r.value.committed === true && r.value.sha256 === bigSha)
  r = await call('remote_read_file', { hostId, path: bigPath, maxBytes: 16 * 1024 * 1024 })
  check('read 200KB binary intact', r.ok && Buffer.from(r.value.content ?? '', 'base64').equals(big), `bytes=${r.value.bytes}`)

  // Root guard refusals: these surface as thrown errors from the MCP client.
  const expectRefusal = async (name, tool, args) => {
    const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 30_000 })
    const text = r.content?.map(p => p.text).join('\n') ?? ''
    check(name, r.isError === true && /must resolve under one of/u.test(text), text.slice(0, 90))
  }
  await expectRefusal('write outside roots refused', 'remote_write_file', { hostId, path: '/etc/evil-test', content: Buffer.from('x').toString('base64') })
  await expectRefusal('read outside roots refused', 'remote_read_file', { hostId, path: '/etc/passwd' })
  await expectRefusal('exec cwd outside roots refused', 'remote_exec', { hostId, command: 'id', cwd: '/etc' })

  // Exec with a legal cwd still works after the guard.
  r = await call('remote_exec', { hostId, command: 'pwd', cwd: testRoot })
  check('exec inside roots works', r.ok && (r.value.stdout ?? '').trim() === testRoot)

  const tools = (await client.listTools()).tools.map(t => t.name)
  check('file tools registered', tools.includes('remote_read_file') && tools.includes('remote_write_file'), `${tools.length} total`)
} finally {
  await client.close()
}

const failed = results.filter(c => !c.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; failed: ${failed.map(c => c.name).join(' | ')}` : ''}`)
process.exitCode = failed.length === 0 ? 0 : 1