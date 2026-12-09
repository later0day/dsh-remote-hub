// Native remote-workspace E2E: register a project, create a DSH Session,
// drive its built-in Agent tools, and prove all file/shell effects stayed remote.
// Usage: node scripts/e2e-native-workspace.mjs <mcp-base> <admin-token-file> <daemon-state-file>
import { existsSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const [base, tokenFile, stateFile] = process.argv.slice(2)
if (!base || !tokenFile || !stateFile) {
  throw new Error('usage: e2e-native-workspace.mjs <mcp-base> <admin-token-file> <daemon-state-file>')
}
const token = readFileSync(tokenFile, 'utf8').trim()
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
const hostId = state.deviceId
const projectPath = posix.join(process.env.E2E_REMOTE_ROOT ?? '/root/remote-projects', 'dsh-native-workspace-e2e/app')
const checks = []
const check = (name, ok, detail = '') => {
  checks.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

const client = new Client({ name: 'e2e-native-workspace', version: '1' })
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/_admin`), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
}))
const call = async (name, args = {}, timeout = 180_000) => {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout })
  return {
    isError: result.isError === true,
    value: result.structuredContent ?? {},
    text: result.content?.map(part => part.text).join('\n') ?? '',
  }
}
const remoteText = async path => {
  const result = await call('remote_read_file', { hostId, path, maxBytes: 1024 * 1024 })
  return result.isError ? undefined : Buffer.from(result.value.content ?? '', 'base64').toString('utf8')
}

try {
  let result = await call('get_host', { hostId })
  check('retained Docker daemon is online on target deployment', !result.isError && result.value.host?.state === 'online')
  if (result.isError || result.value.host?.state !== 'online') throw new Error(`daemon unavailable: ${result.text}`)

  result = await call('list_projects')
  let projects = result.value.projects ?? []
  let project = projects.find(row => row.kind === 'remote' && row.hostId === hostId && row.remotePath === projectPath)
  if (project === undefined) {
    result = await call('create_remote_project', {
      hostId,
      remotePath: projectPath,
      createDirectory: true,
      title: 'Docker Remote App',
    })
    if (result.isError) throw new Error(result.text)
    const createdProjectId = result.value.projectId
    result = await call('list_projects')
    projects = result.value.projects ?? []
    project = projects.find(row => row.kind === 'remote' && row.id === createdProjectId)
      ?? projects.find(row => row.kind === 'remote' && row.hostId === hostId && row.remotePath === projectPath)
  }
  check('remote project has a native Workspace identity', typeof project?.workspaceId === 'string' && project.workspaceId.length > 0, JSON.stringify(project))
  if (project?.id === undefined || project.workspaceId === undefined) throw new Error('native remote project projection missing')
  const inventoryRows = projects.filter(row => row.id === project.id || row.workspaceId === project.workspaceId)
  check('MCP inventory does not duplicate the remote placeholder as a local project',
    inventoryRows.length === 1 && inventoryRows[0]?.kind === 'remote', JSON.stringify(inventoryRows))
  result = await call('read_file', { projectId: project.id, path: 'MISSING_E2E_FILE.txt' })
  check('remote MCP file failures are reported as MCP errors', result.isError, result.text)

  const inputPath = posix.join(projectPath, 'REMOTE_INPUT.txt')
  result = await call('remote_write_file', {
    hostId,
    path: inputPath,
    content: Buffer.from('remote-input-ok\n').toString('base64'),
  })
  check('seeded a file on the remote host', !result.isError && result.value.committed === true)

  result = await call('send_message', {
    projectId: project.id,
    message: 'This request must be rejected before an Agent starts.',
    mode: 'ptc',
    wait: false,
  })
  check('unsafe local PTC execution is blocked for remote projects',
    result.isError && result.text.includes('do not support PTC mode'))

  const prompt = [
    'This is an execution-routing acceptance test. Use each named tool exactly as instructed:',
    '1. Use the read tool to read REMOTE_INPUT.txt and confirm it says remote-input-ok.',
    '2. Use the write tool to create WRITE_OUTPUT.txt containing exactly: created remotely',
    '3. Use the edit tool to replace that text with exactly: edited remotely',
    "4. Use the bash tool to run: pwd > BASH_PWD.txt && printf 'bash remotely\\n' > BASH_OUTPUT.txt",
    '5. Use the glob tool with pattern *.txt and confirm REMOTE_INPUT.txt is listed.',
    '6. Use the grep tool to search for remote-input-ok in REMOTE_INPUT.txt.',
    'Then answer with the read value and the pwd you expect, without doing anything else.',
  ].join('\n')
  result = await call('send_message', {
    projectId: project.id,
    message: prompt,
    mode: 'standard',
    permission: 'danger-full-access',
    wait: false,
    title: 'Remote workspace routing E2E',
  })
  const sessionId = result.value.sessionId
  let cursor = result.value.cursor
  for (let attempt = 0; !result.isError && result.value.status !== 'completed' && attempt < 6; attempt += 1) {
    result = await call('wait_for_result', {
      projectId: project.id,
      sessionId,
      waitSeconds: 40,
      ...(cursor === undefined ? {} : { afterSeq: cursor }),
    })
    cursor = result.value.cursor ?? cursor
    if (result.value.status === 'input-required') break
  }
  check('native remote Session completed', !result.isError && result.value.status === 'completed', result.text.slice(-240))

  const transcript = await call('get_transcript', {
    projectId: project.id,
    sessionId,
    maxMessages: 120,
    includeTools: true,
  })
  const toolCalls = (transcript.value.messages ?? [])
    .filter(message => message.role === 'tool')
    .map(message => String(message.text).split(':', 1)[0])
  check('glob and grep executed through the remote Agent tools',
    toolCalls.includes('glob') && toolCalls.includes('grep'), JSON.stringify(toolCalls))

  const writeOutput = await remoteText(posix.join(projectPath, 'WRITE_OUTPUT.txt'))
  const bashOutput = await remoteText(posix.join(projectPath, 'BASH_OUTPUT.txt'))
  const bashPwd = await remoteText(posix.join(projectPath, 'BASH_PWD.txt'))
  const fileToolsPassed = writeOutput?.trim() === 'edited remotely'
  check('read/write/edit tools executed remotely', fileToolsPassed, JSON.stringify(writeOutput))
  check('bash executed remotely', bashOutput?.trim() === 'bash remotely' && bashPwd?.trim() === projectPath, JSON.stringify({ bashOutput, bashPwd }))
  if (!fileToolsPassed && typeof sessionId === 'string') {
    const transcript = await call('get_transcript', {
      projectId: project.id,
      sessionId,
      maxMessages: 120,
      includeTools: true,
    })
    console.log(`DIAGNOSTIC transcript: ${JSON.stringify(transcript.value, null, 2)}`)
  }

  const placeholder = posix.join(
    process.env.DSH_HOME ?? '/root/.dsh',
    'remote-hub/workspaces',
    project.id,
  )
  check('Agent effects were not written to the local placeholder',
    !existsSync(posix.join(placeholder, 'WRITE_OUTPUT.txt'))
      && !existsSync(posix.join(placeholder, 'BASH_OUTPUT.txt'))
      && !existsSync(posix.join(placeholder, 'BASH_PWD.txt')),
    placeholder)

  result = await call('project_info', { projectId: project.id })
  check('MCP project_info exposes native Workspace identity',
    !result.isError && result.value.workspaceId === project.workspaceId && result.value.path === projectPath)
  result = await call('get_status', { projectId: project.id, sessionId })
  check('MCP Session tools route through the native Workspace', !result.isError && result.value.sessionId === sessionId)
} finally {
  await client.close().catch(() => undefined)
}

const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} passed${failed.length ? `; failed: ${failed.map(item => item.name).join(' | ')}` : ''}`)
process.exitCode = failed.length === 0 ? 0 : 1
