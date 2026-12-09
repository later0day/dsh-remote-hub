import { describe, expect, it } from 'vitest'
import { parseRemoteProjectsResponse } from '../src/client/remoteProjectsClient.ts'

const PROJECT = {
  id: 'project-1',
  title: 'App',
  hostId: 'host-1',
  remotePath: '/workspace/app',
  createdAt: '2026-12-05T00:00:00.000Z',
  workspaceId: 'workspace-1',
  connectionState: 'online',
}

describe('remote projects browser response parser', () => {
  it('accepts and copies a valid listing', () => {
    const response = parseRemoteProjectsResponse({ projects: [PROJECT], remoteRoots: ['/workspace'] })
    expect(response).toEqual({ projects: [PROJECT], remoteRoots: ['/workspace'] })
  })

  it('rejects malformed project fields, states, and roots', () => {
    expect(() => parseRemoteProjectsResponse({ projects: [{ ...PROJECT, id: 1 }], remoteRoots: [] })).toThrow(/field id/u)
    expect(() => parseRemoteProjectsResponse({ projects: [{ ...PROJECT, connectionState: 'connecting' }], remoteRoots: [] })).toThrow(/state/u)
    expect(() => parseRemoteProjectsResponse({ projects: [], remoteRoots: [1] })).toThrow(/response is invalid/u)
  })
})
