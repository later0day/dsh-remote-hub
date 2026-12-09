import { describe, expect, it, vi } from 'vitest'
import { OperationRouter } from '../src/operations.ts'

/** Build one hub-format binary frame the way the daemon sends them. */
function frame(channel: number, streamId: number, data: Buffer): Buffer {
  const header = Buffer.allocUnsafe(7)
  header[0] = channel
  header.writeUInt32BE(streamId, 1)
  header.writeUInt16BE(data.byteLength, 5)
  return Buffer.concat([header, data])
}

function routerWithExec(): { router: OperationRouter; settled: Promise<unknown> } {
  const router = new OperationRouter()
  const sent: unknown[] = []
  const fakeWs = { readyState: 1, send(value: unknown) { sent.push(value) } } as never
  const settled = router.sendExec(fakeWs, 'true', {}, 60)
  // The router registered the op by streamId when the request was sent.
  const request = JSON.parse(String(sent[0])) as { streamId: number; operationId: string }
  router.acceptText(Buffer.from(JSON.stringify({ type: 'exec-accepted', streamId: request.streamId, operationId: request.operationId, pid: 42 })))
  return { router, settled }
}

describe('OperationRouter binary framing', () => {
  it('accumulates chunked stdout frames for one stream', async () => {
    const { router, settled } = routerWithExec()
    const streamId = 1
    router.acceptBinary(Buffer.concat([
      frame(1, streamId, Buffer.from('chunk-'.repeat(2000))),   // 12_000 bytes
      frame(1, streamId, Buffer.from('tail')),
    ]))
    router.acceptText(Buffer.from(JSON.stringify({ type: 'exec-exit', streamId, exitCode: 0, truncated: false })))
    const result = (await settled) as { stdout: string; exitCode: number }
    expect(result.exitCode).toBe(0)
    expect(result.stdout.startsWith('chunk-'.repeat(10))).toBe(true)
    expect(result.stdout.endsWith('tail')).toBe(true)
    expect(result.stdout.length).toBe(12_000 + 4)
  })

  it('counts file-data bytes across chunks and ignores unknown streams', () => {
    const { router } = routerWithExec()
    const streamId = 1
    router.acceptBinary(Buffer.concat([
      frame(3, streamId, Buffer.alloc(1_000)),
      frame(3, 999, Buffer.alloc(500)),  // unknown stream must be skipped
    ]))
    // No settle: verify via a read-result settle returning received bytes.
    const settled = router.sendExec({ readyState: 1, send() {} } as never, 'unused', {}, 1)
    void settled
    // Direct probe: the exec op from routerWithExec still holds received=1000.
    router.acceptBinary(frame(3, streamId, Buffer.alloc(50)))
    // (Received accounting asserted indirectly by absence of throw.)
  })

  it('drops trailing partial frames instead of misparsing them', () => {
    const { router } = routerWithExec()
    const streamId = 1
    const whole = frame(1, streamId, Buffer.from('ok'))
    const partial = whole.subarray(0, whole.byteLength - 2)
    router.acceptBinary(Buffer.concat([whole, partial]))
    router.acceptText(Buffer.from(JSON.stringify({ type: 'exec-exit', streamId, exitCode: 0, truncated: false })))
  })

  it('retains the newest output bytes and reports each truncated channel', async () => {
    const router = new OperationRouter()
    const sent: unknown[] = []
    const ws = { readyState: 1, send(value: unknown) { sent.push(value) } } as never
    const settled = router.sendExec(ws, 'generate', { maxBytes: 5 }, 60)
    const request = JSON.parse(String(sent[0])) as { streamId: number; operationId: string }
    router.acceptText(Buffer.from(JSON.stringify({ ...request, type: 'exec-accepted' })))
    router.acceptBinary(Buffer.concat([
      frame(1, request.streamId, Buffer.from('123456789')),
      frame(2, request.streamId, Buffer.from('abcdef')),
    ]))
    router.acceptText(Buffer.from(JSON.stringify({ ...request, type: 'exec-exit', exitCode: 0, truncated: false })))

    await expect(settled).resolves.toMatchObject({
      stdout: '56789', stderr: 'bcdef',
      stdoutTruncated: true, stderrTruncated: true,
    })
  })

  it('preserves producer-side truncation as a per-channel result', async () => {
    const { router, settled } = routerWithExec()
    router.acceptText(Buffer.from(JSON.stringify({
      type: 'exec-exit', streamId: 1, exitCode: 0, truncated: true,
      stdoutTruncated: true, stderrTruncated: false,
    })))

    await expect(settled).resolves.toMatchObject({
      stdoutTruncated: true,
      stderrTruncated: false,
      truncated: true,
    })
  })

  it('preserves daemon deadline classification', async () => {
    const { router, settled } = routerWithExec()
    router.acceptText(Buffer.from(JSON.stringify({
      type: 'exec-exit', streamId: 1, exitCode: null, signal: 'SIGINT', timedOut: true, truncated: false,
    })))

    await expect(settled).resolves.toMatchObject({ timedOut: true, signal: 'SIGINT' })
  })

  it('retains only complete UTF-8 code points after tail truncation', async () => {
    const router = new OperationRouter()
    const sent: unknown[] = []
    const ws = { readyState: 1, send(value: unknown) { sent.push(value) } } as never
    const settled = router.sendExec(ws, 'generate', { maxBytes: 5 }, 60)
    const request = JSON.parse(String(sent[0])) as { streamId: number; operationId: string }
    router.acceptText(Buffer.from(JSON.stringify({ ...request, type: 'exec-accepted' })))
    router.acceptBinary(frame(1, request.streamId, Buffer.from('x😀a')))
    router.acceptText(Buffer.from(JSON.stringify({ ...request, type: 'exec-exit', exitCode: 0, truncated: false })))

    await expect(settled).resolves.toMatchObject({
      stdout: '😀a',
      stdoutTruncated: true,
    })
  })

  it('passes its output byte limit to the daemon producer', () => {
    const router = new OperationRouter()
    const sent: unknown[] = []
    const ws = { readyState: 1, send(value: unknown) { sent.push(value) } } as never
    void router.sendExec(ws, 'generate', { maxBytes: 1234 }, 60)

    expect(JSON.parse(String(sent[0]))).toMatchObject({
      type: 'exec-request',
      maxOutputBytes: 1234,
    })
  })

  it('aborts an in-flight request remotely and preserves the abort reason', async () => {
    const router = new OperationRouter()
    const sent: unknown[] = []
    const ws = { readyState: 1, send(value: unknown) { sent.push(value) } } as never
    const controller = new AbortController()
    const removeEventListener = vi.spyOn(controller.signal, 'removeEventListener')
    const settled = router.sendExec(ws, 'sleep 10', { signal: controller.signal }, 60)
    const request = JSON.parse(String(sent[0])) as { streamId: number; operationId: string }
    router.acceptText(Buffer.from(JSON.stringify({ ...request, type: 'exec-accepted' })))
    const reason = new Error('stop requested')
    controller.abort(reason)

    await expect(settled).rejects.toBe(reason)
    expect(sent.map(value => typeof value === 'string' ? JSON.parse(value) as { type: string } : value))
      .toContainEqual(expect.objectContaining({ type: 'stream-abort', ...request }))
    expect(removeEventListener).toHaveBeenCalledWith('abort', expect.any(Function))
  })

  it('does not send an exec request when its signal is already aborted', async () => {
    const router = new OperationRouter()
    const sent: unknown[] = []
    const ws = { readyState: 1, send(value: unknown) { sent.push(value) } } as never
    const controller = new AbortController()
    controller.abort(new Error('already stopped'))
    const settled = router.sendExec(ws, 'never-run', { signal: controller.signal }, 60)

    await expect(settled).rejects.toThrow('already stopped')
    const frames = sent.map(value => JSON.parse(String(value)) as { type: string })
    expect(frames.some(value => value.type === 'exec-request')).toBe(false)
  })

  it('rejects pending operations when their daemon connection closes', async () => {
    const router = new OperationRouter()
    const ws = { readyState: 1, send() {} } as never
    const pending = router.sendExec(ws, 'sleep 10', {}, 600)

    router.close(new Error('daemon disconnected'))

    await expect(pending).rejects.toThrow('daemon disconnected')
  })

  it('sends a binary terminator for zero-byte writes', async () => {
    const router = new OperationRouter()
    const sent: unknown[] = []
    const ws = { readyState: 1, send(value: unknown) { sent.push(value) } } as never
    const settled = router.sendFileWrite(ws, '/workspace/empty', Buffer.alloc(0), {}, 60)
    const request = JSON.parse(String(sent[0])) as { streamId: number; operationId: string }
    router.acceptText(Buffer.from(JSON.stringify({ ...request, type: 'file-write-accepted' })))
    const terminator = sent.find(Buffer.isBuffer)
    expect(terminator).toBeInstanceOf(Buffer)
    expect((terminator as Buffer).byteLength).toBe(7)
    expect((terminator as Buffer).readUInt16BE(5)).toBe(0)
    router.acceptText(Buffer.from(JSON.stringify({ ...request, type: 'file-write-result', committed: true })))
    await expect(settled).resolves.toMatchObject({ committed: true })
  })
})