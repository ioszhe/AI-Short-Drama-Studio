#!/usr/bin/env node
/**
 * build-canvas.mjs — 用 app 自己的布局引擎给已落盘项目铺画布（保留素材引用）
 * 用法：node tools/build-canvas.mjs <project.json 路径>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TMP_DIR = join(ROOT, 'node_modules/.cache/ai-cut-canvas')

const [srcPath] = process.argv.slice(2)
if (!srcPath) {
  console.error('用法：node tools/build-canvas.mjs <project.json>')
  process.exit(1)
}
const project = JSON.parse(readFileSync(srcPath, 'utf8'))

const { mkdirSync } = await import('node:fs')
mkdirSync(TMP_DIR, { recursive: true })
const bundlePath = join(TMP_DIR, 'layout.bundle.mjs')
const esbuild = await import('esbuild')
await esbuild.build({
  entryPoints: [join(ROOT, 'src/services/canvas/layout.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: bundlePath,
  alias: { '@': join(ROOT, 'src') },
  logLevel: 'silent',
  loader: { '.wasm': 'file', '.png': 'file', '.jpg': 'file', '.svg': 'file' },
  external: ['vue', 'pinia', '@/services/ffmpeg/client']
})
const { rebuildCanvasGraph } = await import(bundlePath)

project.canvas = { nodes: [], edges: [], groups: [], viewport: { x: 0, y: 0, zoom: 0.85 } }
const first = rebuildCanvasGraph(project, false)
project.canvas = first
for (const n of project.canvas.nodes) {
  if (n.type !== 'shotVideo') continue
  const shot = project.shots.find((s) => s.id === n.data.shotId)
  if (shot && shot.h3GenMode === 'fl2va') continue
  n.data.videoStillMode = 'keyframe'
}
const graph = rebuildCanvasGraph(project, true)
project.canvas = graph
project.updatedAt = Date.now()
writeFileSync(srcPath, JSON.stringify(project, null, 2))

const byType = {}
for (const n of graph.nodes) byType[n.type] = (byType[n.type] || 0) + 1
console.log(`OK 画布已重建 = ${srcPath}`)
console.log(`   节点 ${graph.nodes.length} | 连线 ${graph.edges.length} | 分组 ${graph.groups.length}`)
console.log(`   类型 ${JSON.stringify(byType)}`)
