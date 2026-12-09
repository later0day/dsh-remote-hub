import { describe, expect, it } from 'vitest'
import { decodeBase64 } from '../src/tools.ts'

describe('remote file tool encoding', () => {
  it('accepts canonical padded or unpadded base64 and rejects malformed input', () => {
    expect(decodeBase64('c2FmZQ==').toString()).toBe('safe')
    expect(decodeBase64('c2FmZQ').toString()).toBe('safe')
    expect(() => decodeBase64('c2F!mZQ==')).toThrow(/valid base64/u)
    expect(() => decodeBase64('a')).toThrow(/valid base64/u)
  })
})
