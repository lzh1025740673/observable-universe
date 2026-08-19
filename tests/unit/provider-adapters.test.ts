import { describe, expect, it } from 'vitest'
import type { ProviderConfig, ProviderProtocol } from '../../src/shared/contracts'
import { buildProviderRequest, parseProviderResponse } from '../../src/main/services/provider-service'

const config = (protocol: ProviderProtocol, baseUrl: string, model = 'test-model'): ProviderConfig => ({ id: protocol, name: protocol, protocol, baseUrl, model, enabled: true, hasCredential: true, builtIn: false })

describe('universal AI provider adapters', () => {
  it('builds OpenAI Responses and compatible chat requests without putting the key in the body', () => {
    const responses = buildProviderRequest(config('openai-responses', 'https://api.openai.com/v1/responses'), 'secret-key', 'prove it')
    expect(responses.headers.Authorization).toBe('Bearer secret-key')
    expect(responses.body).toEqual({ model: 'test-model', input: 'prove it' })
    expect(JSON.stringify(responses.body)).not.toContain('secret-key')
    const chat = buildProviderRequest(config('openai-chat', 'https://api.deepseek.com/chat/completions'), 'deep-key', 'check')
    expect(chat.body).toMatchObject({ model: 'test-model', messages: [{ role: 'user', content: 'check' }], stream: false })
  })

  it('builds Anthropic and Gemini requests with their native authentication headers', () => {
    const claude = buildProviderRequest(config('anthropic-messages', 'https://api.anthropic.com/v1/messages'), 'anthropic-key', 'explain')
    expect(claude.headers).toMatchObject({ 'x-api-key': 'anthropic-key', 'anthropic-version': '2023-06-01' })
    const gemini = buildProviderRequest(config('gemini-generate-content', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-3.5-flash'), 'google-key', 'derive')
    expect(gemini.url).toContain('/models/gemini-3.5-flash:generateContent')
    expect(gemini.headers['x-goog-api-key']).toBe('google-key')
  })

  it('normalizes text from all four response shapes', () => {
    expect(parseProviderResponse('openai-responses', { output_text: 'A' })).toBe('A')
    expect(parseProviderResponse('openai-chat', { choices: [{ message: { content: 'B' } }] })).toBe('B')
    expect(parseProviderResponse('anthropic-messages', { content: [{ type: 'text', text: 'C' }] })).toBe('C')
    expect(parseProviderResponse('gemini-generate-content', { candidates: [{ content: { parts: [{ text: 'D' }] } }] })).toBe('D')
  })

  it('rejects non-HTTPS remote endpoints but allows loopback custom providers', () => {
    expect(() => buildProviderRequest(config('openai-chat', 'http://example.com/v1/chat/completions'), 'x', 'x')).toThrow('PROVIDER_URL_MUST_USE_HTTPS')
    expect(() => buildProviderRequest(config('openai-chat', 'http://127.0.0.1:11434/v1/chat/completions'), 'x', 'x')).not.toThrow()
  })
})
