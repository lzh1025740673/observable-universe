import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'

const require = createRequire(import.meta.url)
const platformPackages = {
  'win32-x64': { packageName: '@openai/codex-win32-x64', target: 'x86_64-pc-windows-msvc' },
  'win32-arm64': { packageName: '@openai/codex-win32-arm64', target: 'aarch64-pc-windows-msvc' },
  'darwin-x64': { packageName: '@openai/codex-darwin-x64', target: 'x86_64-apple-darwin' },
  'darwin-arm64': { packageName: '@openai/codex-darwin-arm64', target: 'aarch64-apple-darwin' },
  'linux-x64': { packageName: '@openai/codex-linux-x64', target: 'x86_64-unknown-linux-musl' },
  'linux-arm64': { packageName: '@openai/codex-linux-arm64', target: 'aarch64-unknown-linux-musl' }
}

const platform = platformPackages[`${process.platform}-${process.arch}`]
if (!platform) throw new Error(`Unsupported Codex build platform: ${process.platform}-${process.arch}`)

const codexEntry = require.resolve('@openai/codex/bin/codex.js')
const resolveFromCodex = createRequire(codexEntry)
const packageJsonPath = resolveFromCodex.resolve(`${platform.packageName}/package.json`)
const packageRoot = path.dirname(packageJsonPath)
const source = path.join(packageRoot, 'vendor', platform.target)
const destination = path.resolve('vendor', 'codex')

await mkdir(destination, { recursive: true })
for (const name of ['bin', 'codex-path', 'codex-resources']) {
  await rm(path.join(destination, name), { recursive: true, force: true })
  await cp(path.join(source, name), path.join(destination, name), { recursive: true })
}

const metadata = JSON.parse(await readFile(path.join(source, 'codex-package.json'), 'utf8'))
await writeFile(
  path.join(destination, 'codex-package.json'),
  `${JSON.stringify({ ...metadata, preparedFrom: platform.packageName }, null, 2)}\n`,
  'utf8'
)

console.log(`Prepared Codex ${metadata.version ?? 'unknown'} for ${platform.target} in ${destination}`)
