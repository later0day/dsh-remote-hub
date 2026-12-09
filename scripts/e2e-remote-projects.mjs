// Remote-project e2e: create, list, file routing, native Session, delete.
// Usage: node scripts/e2e-remote-projects.mjs <mcp-base> <admin-token-file> <state-file>
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const [base, tokenFile, stateFile] = process.argv.slice(2)
const token = readFileSync(tokenFile, 'utf8').trim()
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
const hostId = state.deviceId
const testRoot = posix.normalize(process.env.E2E_REMOTE_ROOT ?? '/root/remote-projects')
const projectPath = posix.join(testRoot, 'dsh-remote-e2e/app')
const readmePath = posix.join(projectPath, 'README.md')
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`) }

const client = new Client({ name: 'e2e-remote-projects', version: '1' })
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/_admin`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })
  return { isError: r.isError === true, value: r.structuredContent ?? {}, text: r.content?.map(p => p.text).join('\n') ?? '' }
}

try {
  let r = await call('get_host', { hostId })
  check('daemon online', !r.isError && r.value.host?.state === 'online')
  if (r.isError || r.value.host?.state !== 'online') throw new Error('daemon offline')

  r = await call('create_remote_project', { hostId, remotePath: projectPath, createDirectory: true, title: 'Remote App' })
  check('create_remote_project', !r.isError && r.value.kind === 'remote', JSON.stringify(r.value).slice(0, 100))
  const projectId = r.value.projectId

  r = await call('list_projects', {})
  const remote = (r.value.projects ?? []).filter(p => p.kind === 'remote')
  const local = (r.value.projects ?? []).filter(p => p.kind !== 'remote')
  check('list_projects merges remote + local', !r.isError && remote.some(p => p.id === projectId) && local.length >= 4, `local=${local.length} remote=${remote.length}`)

  // Seed a file on the remote host through the raw tool, then read via project routing.
  r = await call('remote_write_file', { hostId, path: readmePath, content: Buffer.from('# Remote App\nline-2\nline-3\n').toString('base64') })
  check('seed remote file', !r.isError && r.value.committed === true)

  r = await call('read_file', { projectId, path: 'README.md' })
  check('read_file routed to remote', !r.isError && (r.value.content ?? '').startsWith('# Remote App') && r.value.toLine === 4 && (r.value.content ?? '').trimEnd().endsWith('line-3'), `toLine=${r.value.toLine}`)

  r = await call('list_files', { projectId, path: '.', depth: 1 })
  check('list_files routed to remote', !r.isError && (r.value.entries ?? []).some(e => e.path === 'README.md'), JSON.stringify((r.value.entries ?? []).map(e => e.path)).slice(0, 120))

  r = await call('project_info', { projectId })
  check('project_info remote view', !r.isError && r.value.kind === 'remote' && r.value.hostId === hostId && r.value.path === projectPath)

  r = await call('list_files', { projectId, path: 'sub', depth: 1 })
  check('nested path join', !r.isError || /no such|not found/iu.test(r.text), r.text.slice(0, 60))

  r = await call('list_files', { projectId: projectId, path: '../../etc', depth: 1 })
  check('escape attempt refused by remote confinement', r.isError || (r.value.entries ?? []).length === 0, r.text.slice(0, 70))

  r = await call('send_message', { projectId, message: 'Reply with hello.', mode: 'standard', wait: false })
  const sessionId = r.value.sessionId
  check('session tool uses the native remote Workspace', !r.isError && typeof sessionId === 'string', r.text.slice(0, 70))

  r = await call('archive_session', { projectId, sessionId, stopActivity: true })
  check('remote project Session can be archived', !r.isError && r.value.sessionId === sessionId)

  r = await call('create_remote_project', { hostId, remotePath: projectPath })
  check('duplicate remote project refused', r.isError && /already exists/u.test(r.text))

  r = await call('create_remote_project', { hostId, remotePath: '/etc/evil' })
  check('remote project outside roots refused', r.isError && /must resolve under/u.test(r.text))

  r = await call('delete_project', { projectId, stopRunning: true, archiveSessions: true })
  check('delete_project routes remote lifecycle cleanup', !r.isError && r.value.deleted === true)

  r = await call('list_projects', {})
  check('deleted project gone', !(r.value.projects ?? []).some(p => p.id === projectId))
} finally {
  await client.close()
}

const failed = results.filter(c => !c.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; failed: ${failed.map(c => c.name).join(' | ')}` : ''}`)
process.exitCode = failed.length === 0 ? 0 : 1