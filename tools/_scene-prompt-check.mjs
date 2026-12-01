import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
mkdirSync('node_modules/.cache/ai-cut-check', { recursive: true })
await build({
  entryPoints: ['src/utils/nodePrompt.ts'],
  bundle: true, platform: 'node', format: 'esm',
  outfile: 'node_modules/.cache/ai-cut-check/nodePrompt.bundle.mjs',
  alias: { '@': './src' },
  external: ['vue', 'pinia', '@/services/ffmpeg/client'],
  loader: { '.wasm': 'file', '.png': 'file', '.jpg': 'file', '.svg': 'file', '.md': 'text' },
  logLevel: 'error',
})
const mod = await import(pathToFileURL('node_modules/.cache/ai-cut-check/nodePrompt.bundle.mjs').href)
const raw = JSON.parse(readFileSync('/Users/seven/Documents/AI-Cut/丧尸变异短剧复刻_p_reasgs01/project.json', 'utf8'))
const project = raw.project || raw
const s1 = project.scenes[0]
const text = mod.sceneSendPrompt ? mod.sceneSendPrompt(s1, project) : '(no export)'
writeFileSync('/tmp/scene1-prompt.txt', text)
console.log(text)
// 顺带验证：每镜提示词里已烘入英文 Scene facts（显示=提交）
console.log('--- 每镜 Scene facts 行（第 8 镜官方原文除外）')
for (const sh of project.shots) {
  const body = sh.compiledVideoPrompt || sh.videoPrompt || ''
  const line = body.split('\n').find((l) => l.startsWith('Scene facts:'))
  console.log('shot' + (sh.index + 1), '=>', line ? line.slice(0, 90) + '…' : '(无，官方原文/无场景)')
}
