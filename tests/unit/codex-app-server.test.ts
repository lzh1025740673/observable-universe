import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CodexAppServer } from '../../src/main/services/codex-app-server'

describe('bundled Codex App Server', () => {
  let root = ''
  let server: CodexAppServer | undefined

  afterEach(async () => {
    await server?.stop()
    if (root) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }, 30_000)

  it('starts the official CLI and reads account state without an API key', async () => {
    root = await mkdtemp(path.join(tmpdir(), 'paperproof-codex-'))
    const executable = path.join(process.cwd(), 'vendor', 'codex', 'bin', 'codex.exe')
    server = new CodexAppServer(executable, path.join(root, 'codex-home'), root)
    const status = await server.status(false)
    expect(status.available).toBe(true)
    expect(status.running).toBe(true)
    expect(typeof status.loggedIn).toBe('boolean')
    expect(JSON.stringify(status)).not.toMatch(/sk-[A-Za-z0-9_-]+/)
  }, 30_000)

  it.skipIf(!process.env.PAPERPROOF_CODEX_VERIFY_HOME)('uses the signed-in ChatGPT account for a real read-only turn', async () => {
    const codexHome = process.env.PAPERPROOF_CODEX_VERIFY_HOME!
    const executable = path.join(process.cwd(), 'vendor', 'codex', 'bin', 'codex.exe')
    server = new CodexAppServer(executable, codexHome, process.cwd())
    const status = await server.status(true)
    expect(status.loggedIn).toBe(true)
    expect(status.accountType).toBe('chatgpt')
    const models = await server.models()
    expect(models.length).toBeGreaterThan(0)
    const result = await server.sendTurn({
      prompt: 'Reply with exactly PAPERPROOF_CODEX_OK. Do not call tools and do not modify files.',
      model: models.find((model) => model.isDefault)?.id || models[0]!.id,
      effort: 'low',
      workspaceRevision: 0
    })
    expect(result.content).toContain('PAPERPROOF_CODEX_OK')
    expect(result.stopped).toBe(true)
  }, 180_000)
})
