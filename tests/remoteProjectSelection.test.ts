import { describe, expect, it, vi } from 'vitest'
import { readSelectedRemoteProjectId, writeSelectedRemoteProjectId } from '../src/client/remoteProjectSelection.ts'

function memoryStorage(initial?: string) {
  let value = initial
  return {
    getItem: vi.fn(() => value ?? null),
    setItem: vi.fn((_key: string, next: string) => { value = next }),
    removeItem: vi.fn(() => { value = undefined }),
  }
}

describe('remote project browser selection', () => {
  it('persists and restores a remote project without treating it as a workspace ID', () => {
    const storage = memoryStorage()
    writeSelectedRemoteProjectId('remote-project-1', storage)
    expect(readSelectedRemoteProjectId(storage)).toBe('remote-project-1')
    expect(storage.setItem).toHaveBeenCalledWith('dsh-remote-hub:selected-project', 'remote-project-1')
  })

  it('clears stale selection and ignores blank stored values', () => {
    const storage = memoryStorage('   ')
    expect(readSelectedRemoteProjectId(storage)).toBeNull()
    writeSelectedRemoteProjectId(null, storage)
    expect(storage.removeItem).toHaveBeenCalledWith('dsh-remote-hub:selected-project')
  })

  it('keeps the picker usable when browser storage is blocked', () => {
    const blocked = {
      getItem: vi.fn(() => { throw new DOMException('blocked', 'SecurityError') }),
      setItem: vi.fn(() => { throw new DOMException('blocked', 'SecurityError') }),
      removeItem: vi.fn(() => { throw new DOMException('blocked', 'SecurityError') }),
    }
    expect(readSelectedRemoteProjectId(blocked)).toBeNull()
    expect(() => { writeSelectedRemoteProjectId('remote-project-1', blocked) }).not.toThrow()
    expect(() => { writeSelectedRemoteProjectId(null, blocked) }).not.toThrow()
  })
})
