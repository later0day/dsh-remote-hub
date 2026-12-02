// Phase-2 exec e2e
import { readFileSync } from 'node:fs'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const [base, tokenFile, stateFile] = process.argv.slice(2)
const token = readFileSync(tokenFile, 'utf8').trim()
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
const results = []
function check(name, ok, detail) { results.push({name,ok}); console.log((ok?'PASS':'FAIL')+"  "+name+(detail?' — '+detail:'')) }

async function run() {
 const client = new Client({ name: 'e2e-exec', version: '1' })
 await client.connect(new StreamableHTTPClientTransport(new URL(base+'/_admin'), { requestInit: { headers: { Authorization: 'Bearer '+token } } }))
 async function call(name, args={}) {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 })
  return { ok: !r.isError, value: r.structuredContent ?? {}, text: r.content?.map(p => p.text).join('\n') ?? '' }
 }
 try {
  let r = await call('get_host', { hostId: state.deviceId })
  check('daemon online', r.ok && r.value.host?.state === 'online', 'state='+(r.value.host?.state??'?'))
  if (!r.ok || r.value.host?.state !== 'online') throw new Error('offline')

  r = await call('remote_exec', { hostId: state.deviceId, command: 'echo hello world' })
  check('exec echo', r.ok && (r.value.stdout??'').trim()==='hello world', 'stdout='+JSON.stringify(r.value?.stdout))

  r = await call('remote_exec', { hostId: state.deviceId, command: 'echo error >&2; echo ok on stdout' })
  check('exec stderr separation', r.ok && (r.value.stdout??'').includes('ok') && (r.value.stderr??'').includes('error'))

  r = await call('remote_exec', { hostId: state.deviceId, command: 'exit 3' })
  check('exec exit code', r.ok && r.value.exitCode===3, 'exitCode='+r.value.exitCode)

  r = await call('remote_exec', { hostId: state.deviceId, command: 'cat /etc/hostname', deadlineMs: 5000 })
  check('exec with deadline', r.ok && r.value.exitCode===0)

  r = await call('remote_exec', { hostId: '00000000-0000-0000-0000-000000000000', command: 'echo' })
  check('unknown host rejected', !r.ok)

  const tools = (await client.listTools()).tools.map(t => t.name)
  check('remote_exec in tools', tools.includes('remote_exec'), tools.length+' total')
 } finally { await client.close() }
 const failed = results.filter(c => !c.ok)
 console.log('\n'+(results.length-failed.length)+'/'+results.length+' passed')
 process.exitCode = failed.length ? 1 : 0
}
run().catch(e => { console.error(e); process.exit(1) })
