import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { McpConnectionStatus } from '../../shared/contracts'
import { MCP_TOOLS, MCP_TOOL_SCHEMAS, type McpToolName, type McpWorkflowService } from './mcp-workflow'

const TOOL_DESCRIPTIONS: Record<McpToolName, string> = {
  'paperproof.get_pending_task': 'Read one explicitly staged PaperProof task, its exact LaTeX selection, requirements, revision and hashes.',
  'paperproof.get_current_workspace_state': 'Read the current monotonic workspace revision and content hash for the task paper.',
  'paperproof.get_changes_since_revision': 'List source changes after a given workspace revision.',
  'paperproof.get_selection_context': 'Read the exact selected LaTeX plus bounded local semantic context at the task revision.',
  'paperproof.get_structural_context': 'Read theorem/proof/section/label context for the staged selection.',
  'paperproof.find_symbol_definitions': 'Find local macro or mathematical definition sites for a symbol.',
  'paperproof.find_related_results': 'Find related local theorem, lemma, proposition and label sites.',
  'paperproof.get_compile_errors': 'Read the last controlled LaTeX compile result from this app session.',
  'paperproof.preview_current_diff': 'Preview the current candidate diff without changing any source file.',
  'paperproof.submit_candidate_edit': 'Submit an idempotent candidate LaTeX replacement to PaperProof. This never edits source and never starts compilation.',
  'paperproof.submit_analysis_result': 'Submit an analysis-only result to PaperProof. This never edits source.'
}

export class PaperProofMcpServer {
  private server?: Server
  private port = 0
  private readonly shortCode = randomBytes(3).toString('hex').toUpperCase()
  private minuteStarted = Date.now()
  private calls = 0
  private lastTool?: string
  private lastError?: string
  private workflow?: McpWorkflowService

  attach(workflow: McpWorkflowService): void { this.workflow = workflow }
  getShortCode(): string { return this.shortCode }

  async start(preferredPort = Number(process.env.PAPERPROOF_MCP_PORT || 43120)): Promise<void> {
    if (this.server) return
    this.server = createServer((request, response) => void this.handle(request, response))
    await new Promise<void>((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE' && preferredPort !== 0) {
          this.server?.removeListener('error', onError)
          this.server?.listen(0, '127.0.0.1', () => resolve())
        } else reject(error)
      }
      this.server!.once('error', onError)
      this.server!.listen(preferredPort, '127.0.0.1', () => { this.server?.removeListener('error', onError); resolve() })
    })
    const address = this.server.address(); this.port = typeof address === 'object' && address ? address.port : preferredPort
  }

  async stop(): Promise<void> {
    const current = this.server; this.server = undefined
    if (!current) return
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => { if (settled) return; settled = true; clearTimeout(timer); resolve() }
      const timer = setTimeout(finish, 2_000)
      current.close(finish)
      current.closeIdleConnections?.()
      current.closeAllConnections?.()
    })
  }
  status(): McpConnectionStatus {
    this.rollWindow()
    return { running: Boolean(this.server?.listening), endpoint: this.port ? `http://127.0.0.1:${this.port}/mcp` : '', transport: 'streamable-http', shortCode: this.shortCode, lastTool: this.lastTool, lastError: this.lastError, callsThisMinute: this.calls, remoteConnectionRequired: true }
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    this.rollWindow()
    const origin = request.headers.origin
    if (origin && !/^https:\/\/(?:[a-z0-9-]+\.)?(?:chatgpt\.com|openai\.com)$/i.test(origin) && !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(origin)) return this.json(response, 403, { error: 'Origin not allowed' })
    if (request.url === '/health') return this.json(response, 200, this.status())
    if (request.url !== '/mcp') return this.json(response, 404, { error: 'Not found' })
    if (request.method !== 'POST') return this.json(response, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null })
    if (++this.calls > 120) return this.json(response, 429, { jsonrpc: '2.0', error: { code: -32029, message: 'MCP rate limit exceeded' }, id: null })
    if (!this.workflow) return this.json(response, 503, { error: 'MCP workflow is not ready' })
    try {
      const body = await this.readJson(request)
      const mcp = this.createMcpServer()
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      await mcp.connect(transport)
      await transport.handleRequest(request, response, body)
      response.once('close', () => { void transport.close(); void mcp.close() })
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      if (!response.headersSent) this.json(response, 500, { jsonrpc: '2.0', error: { code: -32603, message: this.lastError }, id: null })
    }
  }

  private createMcpServer(): McpServer {
    const server = new McpServer({ name: 'paperproof-mcp-studio', version: '1.0.0' })
    for (const name of MCP_TOOLS) {
      const isWrite = name === 'paperproof.submit_candidate_edit' || name === 'paperproof.submit_analysis_result'
      server.registerTool(name, {
        title: name.replace('paperproof.', ''), description: TOOL_DESCRIPTIONS[name], inputSchema: MCP_TOOL_SCHEMAS[name],
        annotations: { readOnlyHint: !isWrite, destructiveHint: false, openWorldHint: false, idempotentHint: true }
      }, async (args) => {
        this.lastTool = name; this.lastError = undefined
        try {
          const result = await this.workflow!.invokeTool(name, args)
          return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
        } catch (error) {
          this.lastError = error instanceof Error ? error.message : String(error)
          return { isError: true, content: [{ type: 'text' as const, text: this.lastError }] }
        }
      })
    }
    return server
  }

  private async readJson(request: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = []; let size = 0
    for await (const chunk of request) { const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += value.length; if (size > 2_000_000) throw new Error('MCP request is too large'); chunks.push(value) }
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  }
  private rollWindow(): void { if (Date.now() - this.minuteStarted >= 60_000) { this.minuteStarted = Date.now(); this.calls = 0 } }
  private json(response: ServerResponse, status: number, body: unknown): void { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); response.end(JSON.stringify(body)) }
}
