import type { AIRequest, AIResponse, ProviderStatus } from '../../shared/contracts'

export interface AIProvider {
  readonly id: string
  getStatus(): Promise<ProviderStatus>
  sendTurn(request: AIRequest): Promise<AIResponse>
  cancel?(): Promise<void>
}

export class OneTurnGuard {
  private readonly started = new Set<string>()

  async send(provider: AIProvider, request: AIRequest): Promise<AIResponse> {
    if (provider.id !== request.providerId) throw new Error('PROVIDER_MISMATCH')
    if (this.started.has(request.requestId)) throw new Error('AI_TURN_ALREADY_STARTED')
    this.started.add(request.requestId)
    const response = await provider.sendTurn(request)
    if (response.requestId !== request.requestId || response.workspaceRevision !== request.workspaceRevision || response.stopped !== true) throw new Error('INVALID_AI_RESPONSE')
    return response
  }
}
