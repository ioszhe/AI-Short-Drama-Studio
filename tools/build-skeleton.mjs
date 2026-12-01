#!/usr/bin/env node
/**
 * build-skeleton.mjs — 从真实项目 project.json 生成 Web 可导入的项目骨架
 * 用法：node tools/build-skeleton.mjs <project.json 路径> <输出 json 路径>
 * 做法：复用 app 的 rebuildCanvasGraph 铺出标准 60 节点画布（人物/场景/关键帧/首尾帧/视频/音频/导出），
 * 然后把所有生成物引用清空、状态归位 idle/draft —— 骨架只保留"要生成什么"，不带任何素材。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TMP_DIR = join(ROOT, 'node_modules/.cache/ai-cut-skeleton')

const [srcPath, outPath] = process.argv.slice(2)
if (!srcPath || !outPath) {
  console.error('用法：node tools/build-skeleton.mjs <project.json> <out.json>')
  process.exit(1)
}

const real = JSON.parse(readFileSync(srcPath, 'utf8'))
const project = structuredClone(real)

// ---- 1) 清空所有生成物引用（骨架不带素材）----
const ASSET_FIELDS = [
  'imageAssetId', 'boardAssetId', 'firstFrameAssetId', 'lastFrameAssetId',
  'videoAssetId', 'audioAssetId', 'voiceAssetId', 'designSheetAssetId',
  'plateAssetId', 'referenceAssetIds'
]
for (const s of project.shots || []) {
  for (const f of ASSET_FIELDS) {
    if (f === 'referenceAssetIds') s[f] = []
    else if (f in s) s[f] = undefined
  }
  s.history = []
  s.status = 'draft'
}
for (const sub of project.subjects || []) {
  sub.designSheetAssetId = undefined
  sub.status = 'idle'
}
for (const sc of project.scenes || []) {
  sc.plateAssetId = undefined
  sc.referenceAssetIds = []
  sc.status = 'idle'
}
for (const p of project.props || []) {
  p.imageAssetId = undefined
  p.status = 'idle'
}
project.bgmAssetId = undefined
project.sourceVideoAssetId = undefined
project.bgmClip = undefined

// ---- 2) 用 app 自己的布局引擎重铺画布（保证节点/连线与 layout.ts:542-581 规范一致）----
// 用 esbuild 现场打包（@/ 别名 + TS 转译），避免在 node 里手动处理别名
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
// 骨架要"每镜都有参考图节点"：默认 stillModeForVideoModel('h3') 给的是 identity，不会铺关键帧节点。
// 做法：先按 identity 铺一遍，拿到每镜 shotVideo 节点，再把非首尾帧镜头的 videoStillMode 改成 keyframe 重铺。
project.canvas = { nodes: [], edges: [], groups: [], viewport: { x: 0, y: 0, zoom: 0.85 } }
const firstPass = rebuildCanvasGraph(project, false)
project.canvas = firstPass
for (const n of project.canvas.nodes) {
  if (n.type !== 'shotVideo') continue
  const shot = project.shots.find((s) => s.id === n.data.shotId)
  if (shot && shot.h3GenMode === 'fl2va') continue
  n.data.videoStillMode = 'keyframe'
}
const graph = rebuildCanvasGraph(project, true)

// 骨架里的生成物一律未生成：节点状态 idle，并清掉节点上残留的输出引用
const NODE_ASSET_KEYS = ['firstFrameAssetId', 'lastFrameAssetId', 'outputAssetId', 'imageAssetId', 'videoAssetId', 'audioAssetId']
for (const n of graph.nodes || []) {
  n.data = n.data || {}
  for (const k of NODE_ASSET_KEYS) if (k in n.data) delete n.data[k]
  if ('status' in n.data || n.type !== 'groupFrame') n.data.status = 'idle'
}
project.canvas = graph

// ---- 3) 打成 Web 可导入的 ai-cut-project 包（无 assets/thumbs/scripts）----
const out = {
  format: 'ai-cut-project',
  version: 1,
  exportedAt: Date.now(),
  project: {
    ...project,
    // 骨架没有素材目录，folderPath 会指回用户机器，去掉
    folderPath: undefined,
    updatedAt: Date.now()
  },
  assets: [],
  thumbs: [],
  scripts: []
}

// 自检：不允许任何指向不存在素材的引用
const dangling = []
const assetIds = new Set((out.assets || []).map((a) => a.asset?.id ?? a.id))
const check = (obj, where) => {
  for (const [k, v] of Object.entries(obj || {})) {
    if (k.endsWith('AssetId') && v) dangling.push(`${where}.${k}=${v}`)
    if (k === 'referenceAssetIds' && Array.isArray(v) && v.length) dangling.push(`${where}.${k}=[${v.length}]`)
  }
}
out.project.shots.forEach((s, i) => check(s, `shot${i + 1}`))
out.project.subjects.forEach((s, i) => check(s, `subject${i + 1}`))
out.project.scenes.forEach((s, i) => check(s, `scene${i + 1}`))
out.project.props.forEach((s, i) => check(s, `prop${i + 1}`))
check(out.project, 'project')
if (assetIds.size) dangling.push(`assets 应清空，实际 ${assetIds.size} 个`)

mkdirSync(outPath.replace(/\/[^/]+$/, ''), { recursive: true })
writeFileSync(outPath, JSON.stringify(out, null, 2))

const byType = {}
for (const n of out.project.canvas.nodes) byType[n.type] = (byType[n.type] || 0) + 1
console.log(`OK 骨架 = ${outPath}`)
console.log(`   节点 ${out.project.canvas.nodes.length} | 连线 ${out.project.canvas.edges.length} | 分组 ${out.project.canvas.groups.length}`)
console.log(`   类型 ${JSON.stringify(byType)}`)
console.log(`   分镜 ${out.project.shots.length} 全 draft | 主体 ${out.project.subjects.length} | 场景 ${out.project.scenes.length} | 属性 ${out.project.props.length}`)
console.log(dangling.length ? `   悬空引用 ${dangling.length}：${dangling.join(', ')}` : '   悬空引用 0')
