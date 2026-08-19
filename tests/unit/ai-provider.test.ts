import { describe, expect, it, vi } from 'vitest'
import { OneTurnGuard, type AIProvider } from '../../src/main/services/ai-provider'
import type { AIRequest } from '../../src/shared/contracts'

describe('one application action equals one AI turn', () => {
  it('calls a provider once and rejects reuse of the same request id', async () => {
    const sendTurn = vi.fn(async (request: AIRequest) => ({ requestId: request.requestId, providerId: request.providerId, workspaceRevision: request.workspaceRevision, outputType: request.outputType, content: 'done', stopped: true as const }))
    const provider: AIProvider = { id: 'fake', getStatus: async () => ({ id: 'fake', available: true, configured: true }), sendTurn }
    const request: AIRequest = { requestId: 'request-1', providerId: 'fake', skillId: 'explain', workspaceRevision: 7, prompt: 'Explain.', outputType: 'analysis' }
    const guard = new OneTurnGuard()
    await expect(guard.send(provider, request)).resolves.toMatchObject({ stopped: true })
    await expect(guard.send(provider, request)).rejects.toThrow('AI_TURN_ALREADY_STARTED')
    expect(sendTurn).toHaveBeenCalledTimes(1)
  })
})
