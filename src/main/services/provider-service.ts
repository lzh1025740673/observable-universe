import { safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import type { AIRequest, AIResponse, ProviderConfig, ProviderProtocol, ProviderTestResult } from '../../shared/contracts'
import { OneTurnGuard, type AIProvider } from './ai-provider'
import { PaperStore } from './storage'

type FetchLike = typeof fetch
type ProviderRequest = { url: string; headers: Record<string, string>; body: unknown }

const PRESETS: Array<Omit<ProviderConfig, 'hasCredential' | 'updatedAt'>> = [
  { id: 'openai', name: 'OpenAI', protocol: 'openai-responses', baseUrl: 'https://api.openai.com/v1/responses', model: 'gpt-5.6-terra', enabled: true, builtIn: true },
  { id: 'deepseek', name: 'DeepSeek', protocol: 'openai-chat', baseUrl: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', enabled: true, builtIn: true },
  { id: 'kimi', name: 'Kimi', protocol: 'openai-chat', baseUrl: 'https://api.moonshot.cn/v1/chat/completions', model: 'kimi-k2.5', enabled: true, builtIn: true },
  { id: 'glm', name: 'GLM', protocol: 'openai-chat', baseUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-5.2', enabled: true, builtIn: true },
  { id: 'claude', name: 'Claude', protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1/messages', model: 'claude-sonnet-4-6', enabled: true, builtIn: true },
  { id: 'gemini', name: 'Gemini', protocol: 'gemini-generate-content', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3.5-flash', enabled: true, builtIn: true },
  { id: 'custom', name: 'Custom / Local', protocol: 'openai-chat', baseUrl: 'http://127.0.0.1:11434/v1/chat/completions', model: 'local-model', enabled: true, builtIn: true }
]
const BUILT_IN_IDS = new Set(PRESETS.map((preset) => preset.id))

export class ProviderService {
  private readonly guard = new OneTurnGuard()
  constructor(private readonly store: PaperStore, private readonly fetcher: FetchLike = fetch) {}

  list(): ProviderConfig[] {
    const saved = new Map(this.store.listProviderConfigs().map((config) => [config.id, config]))
    const builtIns = PRESETS.map((preset) => ({ ...preset, ...(saved.get(preset.id) ?? {}), builtIn: true, hasCredential: saved.get(preset.id)?.hasCredential ?? false }))
    return [...builtIns, ...[...saved.values()].filter((config) => !BUILT_IN_IDS.has(config.id))]
  }

  async save(input: Omit<ProviderConfig, 'hasCredential' | 'builtIn' | 'updatedAt'> & { apiKey?: string }): Promise<ProviderConfig> {
    validateProviderUrl(input.baseUrl)
    const apiKey = input.apiKey?.trim()
    let encryptedKey: string | undefined
    if (apiKey) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('SECURE_STORAGE_UNAVAILABLE: Windows credential encryption is unavailable')
      encryptedKey = safeStorage.encryptString(apiKey).toString('base64')
    }
    const saved = await this.store.saveProviderConfig({ id: input.id, name: input.name.trim(), protocol: input.protocol, baseUrl: input.baseUrl.trim().replace(/\/$/, ''), model: input.model.trim(), enabled: input.enabled }, encryptedKey)
    return { ...saved, builtIn: BUILT_IN_IDS.has(saved.id) }
  }

  async remove(id: string): Promise<{ removed: boolean }> { return { removed: await this.store.removeProviderConfig(id) } }

  async test(id: string): Promise<ProviderTestResult> {
    const started = Date.now()
    try {
      const provider = this.createProvider(id)
      await provider.sendTurn({ requestId: `test-${randomUUID()}`, providerId: id, skillId: 'connection-test', workspaceRevision: 0, prompt: 'Reply with exactly OK.', outputType: 'analysis' })
      return { ok: true, detail: 'Connection and model response succeeded.', latencyMs: Date.now() - started }
    } catch (error) {
      return { ok: false, detail: sanitizeError(error), latencyMs: Date.now() - started }
    }
  }

  async send(request: AIRequest): Promise<AIResponse> { return this.guard.send(this.createProvider(request.providerId), request) }

  private createProvider(id: string): AIProvider {
    const config = this.list().find((candidate) => candidate.id === id)
    if (!config || !config.enabled) throw new Error('PROVIDER_NOT_AVAILABLE')
    const record = this.store.getProviderRecord(id)
    if (!record?.encryptedKey) throw new Error('PROVIDER_API_KEY_MISSING')
    if (!safeStorage.isEncryptionAvailable()) throw new Error('SECURE_STORAGE_UNAVAILABLE')
    const key = safeStorage.decryptString(Buffer.from(record.encryptedKey, 'base64'))
    return new HttpAIProvider(config, key, this.fetcher)
  }
}

class HttpAIProvider implements AIProvider {
  readonly id: string
  constructor(private readonly config: ProviderConfig, private readonly key: string, private readonly fetcher: FetchLike) { this.id = config.id }
  async getStatus() { return { id: this.id, available: this.config.enabled, configured: Boolean(this.key), detail: this.config.model } }
  async sendTurn(request: AIRequest): Promise<AIResponse> {
    const outgoing = buildProviderRequest(this.config, this.key, request.prompt)
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 90_000)
    try {
      const response = await this.fetcher(outgoing.url, { method: 'POST', headers: outgoing.headers, body: JSON.stringify(outgoing.body), signal: controller.signal, redirect: 'error' })
      const text = await response.text(); let payload: unknown
      try { payload = JSON.parse(text) } catch { payload = { raw: text } }
      if (!response.ok) throw new Error(`HTTP_${response.status}: ${extractApiError(payload)}`)
      return { requestId: request.requestId, providerId: this.id, workspaceRevision: request.workspaceRevision, outputType: request.outputType, content: parseProviderResponse(this.config.protocol, payload), stopped: true }
    } finally { clearTimeout(timer) }
  }
}

export function buildProviderRequest(config: Pick<ProviderConfig, 'protocol' | 'baseUrl' | 'model'>, key: string, prompt: string): ProviderRequest {
  validateProviderUrl(config.baseUrl)
  const common = { 'Content-Type': 'application/json' }
  if (config.protocol === 'openai-responses') return { url: config.baseUrl, headers: { ...common, Authorization: `Bearer ${key}` }, body: { model: config.model, input: prompt } }
  if (config.protocol === 'openai-chat') return { url: config.baseUrl, headers: { ...common, Authorization: `Bearer ${key}` }, body: { model: config.model, messages: [{ role: 'user', content: prompt }], stream: false } }
  if (config.protocol === 'anthropic-messages') return { url: config.baseUrl, headers: { ...common, 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: { model: config.model, max_tokens: 8192, messages: [{ role: 'user', content: prompt }] } }
  const url = `${config.baseUrl.replace(/\/$/, '')}/models/${encodeURIComponent(config.model)}:generateContent`
  return { url, headers: { ...common, 'x-goog-api-key': key }, body: { contents: [{ role: 'user', parts: [{ text: prompt }] }] } }
}

export function parseProviderResponse(protocol: ProviderProtocol, payload: unknown): string {
  const value = payload as any
  let result = ''
  if (protocol === 'openai-responses') result = String(value?.output_text ?? value?.output?.flatMap((item: any) => item?.content ?? []).filter((item: any) => item?.type === 'output_text').map((item: any) => item?.text ?? '').join('') ?? '')
  else if (protocol === 'openai-chat') result = String(value?.choices?.[0]?.message?.content ?? '')
  else if (protocol === 'anthropic-messages') result = String(value?.content?.filter((item: any) => item?.type === 'text').map((item: any) => item?.text ?? '').join('\n') ?? '')
  else result = String(value?.candidates?.[0]?.content?.parts?.map((item: any) => item?.text ?? '').join('') ?? '')
  if (!result.trim()) throw new Error('PROVIDER_EMPTY_RESPONSE')
  return result
}

function validateProviderUrl(raw: string): void {
  const url = new URL(raw)
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw new Error('PROVIDER_URL_MUST_USE_HTTPS')
  if (url.username || url.password) throw new Error('PROVIDER_URL_CREDENTIALS_FORBIDDEN')
}
function extractApiError(payload: unknown): string {
  const value = payload as any
  return String(value?.error?.message ?? value?.message ?? value?.raw ?? 'Provider request failed').slice(0, 1_000)
}
function sanitizeError(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') return 'Connection timed out after 90 seconds.'
  return (error instanceof Error ? error.message : String(error)).replace(/sk-[A-Za-z0-9_-]+/g, '[REDACTED]').slice(0, 1_500)
}

export const PROVIDER_PRESETS = PRESETS
