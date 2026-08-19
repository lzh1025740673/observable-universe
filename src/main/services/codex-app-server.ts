import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import type { CodexAccountStatus, CodexLoginResult, CodexModel, CodexTurnRequest, CodexTurnResult } from '../../shared/contracts'

type RpcMessage = { id?: number; method?: string; params?: unknown; result?: unknown; error?: { code?: number; message?: string } }
type PendingRequest = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }

export function resolveCodexExecutable(packaged: boolean): string | undefined {
  const configured = process.env.PAPERPROOF_CODEX_PATH
  if (configured) return configured
  if (process.platform === 'win32') {
    return packaged
      ? path.join(process.resourcesPath, 'codex', 'bin', 'codex.exe')
      : path.join(process.cwd(), 'vendor', 'codex', 'bin', 'codex.exe')
  }
  return 'codex'
}

export class CodexAppServer {
  private child?: ChildProcessWithoutNullStreams
  private nextId = 0
  private pending = new Map<number, PendingRequest>()
  private events = new EventEmitter()
  private stderr = ''
  private starting?: Promise<void>
  private activeTurn?: { threadId: string; turnId: string }

  constructor(
    private readonly executable: string | undefined,
    private readonly codexHome: string,
    private readonly cwd: string
  ) {}

  async status(refreshToken = false): Promise<CodexAccountStatus> {
    if (!this.executable) return { available: false, running: false, loggedIn: false, detail: '未找到随软件安装的 Codex CLI。' }
    try {
      await this.ensureStarted()
      const result = await this.request<{ account: null | { type: string; email?: string | null; planType?: string | null }; requiresOpenaiAuth: boolean }>('account/read', { refreshToken })
      return {
        available: true,
        running: true,
        loggedIn: Boolean(result.account),
        accountType: result.account?.type,
        email: result.account?.email ?? undefined,
        planType: result.account?.planType ?? undefined,
        detail: result.account ? 'Codex 已登录，可以在只读模式下处理候选修改。' : '请使用 ChatGPT 账号登录 Codex。'
      }
    } catch (error) {
      return { available: true, running: Boolean(this.child), loggedIn: false, detail: this.friendlyError(error) }
    }
  }

  async startLogin(): Promise<CodexLoginResult> {
    await this.ensureStarted()
    const result = await this.request<{ type: 'chatgpt'; loginId: string; authUrl: string }>('account/login/start', {
      type: 'chatgpt', useHostedLoginSuccessPage: true, appBrand: 'chatgpt'
    })
    return { loginId: result.loginId, authUrl: result.authUrl }
  }

  async logout(): Promise<void> {
    await this.ensureStarted()
    await this.request('account/logout', {})
  }

  async models(): Promise<CodexModel[]> {
    await this.ensureStarted()
    const result = await this.request<{ data: Array<Record<string, unknown>> }>('model/list', { limit: 50, includeHidden: false })
    return result.data.map((entry) => ({
      id: String(entry.model ?? entry.id ?? ''),
      displayName: String(entry.displayName ?? entry.model ?? entry.id ?? ''),
      isDefault: entry.isDefault === true,
      defaultReasoningEffort: typeof entry.defaultReasoningEffort === 'string' ? entry.defaultReasoningEffort : undefined,
      supportedReasoningEfforts: Array.isArray(entry.supportedReasoningEfforts)
        ? entry.supportedReasoningEfforts.flatMap((item) => typeof item === 'object' && item && typeof (item as { reasoningEffort?: unknown }).reasoningEffort === 'string' ? [(item as { reasoningEffort: string }).reasoningEffort] : [])
        : []
    })).filter((model) => model.id)
  }

  async sendTurn(input: CodexTurnRequest): Promise<CodexTurnResult> {
    await this.ensureStarted()
    const account = await this.status(false)
    if (!account.loggedIn) throw new Error('CODEX_LOGIN_REQUIRED')
    const availableModels = await this.models()
    const chosen = input.model || availableModels.find((model) => model.isDefault)?.id || availableModels[0]?.id
    if (!chosen) throw new Error('CODEX_MODEL_UNAVAILABLE')

    const started = await this.request<{ thread: { id: string } }>('thread/start', {
      model: chosen,
      cwd: this.cwd,
      approvalPolicy: 'never',
      sandbox: 'read-only',
      ephemeral: true,
      serviceName: 'paperproof_studio'
    }, 60_000)
    const threadId = started.thread.id
    const messages: string[] = []
    const completion = new Promise<{ status: string; error?: { message?: string } | null }>((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error('CODEX_TURN_TIMEOUT')) }, 5 * 60_000)
      const listener = (message: RpcMessage) => {
        if (message.method === 'item/completed') {
          const params = message.params as { threadId?: string; item?: { type?: string; text?: string; phase?: string } } | undefined
          if (params?.threadId === threadId && params.item?.type === 'agentMessage' && params.item.text) messages.push(params.item.text)
        }
        if (message.method === 'turn/completed') {
          const params = message.params as { threadId?: string; turn?: { id?: string; status?: string; error?: { message?: string } | null } } | undefined
          if (params?.threadId === threadId && (!this.activeTurn?.turnId || params.turn?.id === this.activeTurn.turnId)) {
            cleanup(); resolve({ status: params.turn?.status || 'unknown', error: params.turn?.error })
          }
        }
      }
      const cleanup = () => { clearTimeout(timer); this.events.off('notification', listener) }
      this.events.on('notification', listener)
    })

    try {
      const turn = await this.request<{ turn: { id: string } }>('turn/start', {
        threadId,
        input: [{ type: 'text', text: input.prompt }],
        model: chosen,
        effort: input.effort,
        approvalPolicy: 'never',
        sandboxPolicy: { type: 'readOnly', networkAccess: false }
      }, 60_000)
      this.activeTurn = { threadId, turnId: turn.turn.id }
      const finished = await completion
      if (finished.status !== 'completed') throw new Error(finished.error?.message || `CODEX_TURN_${finished.status.toUpperCase()}`)
      const content = messages.at(-1)?.trim()
      if (!content) throw new Error('CODEX_EMPTY_RESPONSE')
      return { threadId, turnId: turn.turn.id, model: chosen, workspaceRevision: input.workspaceRevision, content, stopped: true }
    } finally {
      this.activeTurn = undefined
    }
  }

  async interrupt(): Promise<boolean> {
    if (!this.activeTurn) return false
    await this.request('turn/interrupt', this.activeTurn)
    return true
  }

  async stop(): Promise<void> {
    const child = this.child
    this.child = undefined
    this.starting = undefined
    if (!child) return
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => { if (settled) return; settled = true; clearTimeout(killTimer); clearTimeout(limitTimer); resolve() }
      const killTimer = setTimeout(() => { void this.terminateProcessTree(child) }, process.platform === 'win32' ? 0 : 1_500)
      const limitTimer = setTimeout(finish, 5_000)
      child.once('exit', finish)
      if (process.platform !== 'win32') child.stdin.end()
    })
  }

  private async terminateProcessTree(child: ChildProcessWithoutNullStreams): Promise<void> {
    if (child.exitCode !== null) return
    if (process.platform !== 'win32' || !child.pid) { child.kill(); return }
    const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, shell: false })
    await new Promise<void>((resolve) => { killer.once('error', resolve); killer.once('close', () => resolve()) })
  }

  private async ensureStarted(): Promise<void> {
    if (this.child && !this.child.killed) return
    if (this.starting) return this.starting
    this.starting = this.start().finally(() => { this.starting = undefined })
    return this.starting
  }

  private async start(): Promise<void> {
    if (!this.executable) throw new Error('CODEX_CLI_NOT_FOUND')
    if (path.isAbsolute(this.executable)) await fs.access(this.executable)
    await fs.mkdir(this.codexHome, { recursive: true })
    this.stderr = ''
    const child = spawn(this.executable, ['app-server', '--listen', 'stdio://'], {
      cwd: this.cwd,
      windowsHide: true,
      shell: false,
      env: { ...process.env, CODEX_HOME: this.codexHome }
    })
    this.child = child
    const lines = readline.createInterface({ input: child.stdout })
    lines.on('line', (line) => this.receive(line))
    child.stderr.on('data', (chunk) => { this.stderr = `${this.stderr}${String(chunk)}`.slice(-8_000) })
    child.once('exit', (code) => this.failAll(new Error(`Codex App Server stopped (${code ?? 'unknown'}). ${this.stderr.slice(-500)}`)))
    child.once('error', (error) => this.failAll(error))
    await this.request('initialize', { clientInfo: { name: 'observable_universe', title: 'Observable Universe', version: '0.1.0' } }, 30_000)
    this.notify('initialized', {})
  }

  private receive(line: string): void {
    let message: RpcMessage
    try { message = JSON.parse(line) as RpcMessage } catch { return }
    if (typeof message.id === 'number' && (Object.hasOwn(message, 'result') || message.error)) {
      const pending = this.pending.get(message.id)
      if (!pending) return
      clearTimeout(pending.timer); this.pending.delete(message.id)
      if (message.error) pending.reject(new Error(message.error.message || `Codex RPC error ${message.error.code ?? ''}`))
      else pending.resolve(message.result)
      return
    }
    if (typeof message.id === 'number' && message.method) {
      this.write({ id: message.id, result: { decision: 'decline' } })
      return
    }
    if (message.method) this.events.emit('notification', message)
  }

  private request<T = unknown>(method: string, params: unknown = {}, timeoutMs = 30_000): Promise<T> {
    const id = ++this.nextId
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Codex RPC timeout: ${method}`)) }, timeoutMs)
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject, timer })
      try { this.write({ method, id, params }) } catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error) }
    })
  }

  private notify(method: string, params: unknown): void { this.write({ method, params }) }

  private write(message: RpcMessage): void {
    if (!this.child?.stdin.writable) throw new Error('CODEX_APP_SERVER_NOT_RUNNING')
    this.child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  private failAll(error: Error): void {
    this.child = undefined
    for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(error) }
    this.pending.clear()
  }

  private friendlyError(error: unknown): string {
    const text = error instanceof Error ? error.message : String(error)
    if (/ENOENT|not found|access/i.test(text)) return 'Codex CLI 不可用，请重新安装完整版本。'
    return text.replace(/sk-[A-Za-z0-9_-]+/g, '[credential]').slice(0, 500)
  }
}
