/**
 * 单项目导出 / 导入（Web 版）
 *
 * 导出格式（JSON）：
 * {
 *   format: 'ai-cut-project',
 *   version: 1,
 *   project:  Project（不含运行时 blob URL）
 *   assets:   [{ meta: Asset（无 blob）, dataUrl }]   // 二进制转 base64 dataURL
 *   thumbs:   [{ id, dataUrl }]
 *   scripts:  [{ id, meta, markdown }]
 * }
 *
 * 素材收录范围：projectId 标记属于该项目的，加上项目 JSON 里实际引用到的
 * （image_ / video_ / audio_ 前缀 id），两者取并集，避免节点引用的素材漏掉。
 */
import { toRaw } from 'vue'
import type { Asset, AssetKind, Project, ScriptDoc } from '@/types'
import { list, get, put, loadThumbBlob } from './storage/idb'
import * as idb from './storage/idb'
import { isDesktop, desktop, blobFromPath, assetFileUrl } from './desktop'
import * as fsStore from './storage/fs'
import * as scriptStore from './storage/scripts'

interface ExportedAsset {
  meta: Asset
  dataUrl: string
}

export interface ProjectExportFile {
  format: 'ai-cut-project'
  version: 1
  exportedAt: number
  project: Project
  assets: ExportedAsset[]
  thumbs: { id: string; dataUrl: string }[]
  scripts: { id: string; meta: ScriptDoc; markdown: string }[]
  /** 素材资源地址清单（不含二进制）：精简导出用，让人知道素材在哪、叫什么 */
  assetRefs?: AssetRef[]
}

/** 素材资源地址：指向磁盘上的实际文件（桌面端），Web 端只有元信息 */
export interface AssetRef {
  id: string
  kind: AssetKind
  filename: string
  mimeType: string
  size: number
  prompt?: string
  /** 相对项目目录的路径，如 assets/images/xxx.png */
  fileRelPath?: string
  /** 绝对路径（桌面端） */
  absPath?: string
  /** 可直接访问的本地资源 URL（桌面端 aicuts:// 协议） */
  url?: string
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'))
    reader.readAsDataURL(blob)
  })
}

function blobFromDataUrl(dataUrl: string): Promise<Blob> {
  return fetch(dataUrl).then((res) => {
    if (!res.ok) throw new Error('dataURL 解码失败')
    return res.blob()
  })
}

function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(toRaw(value)))
}

/**
 * 精简导出：只留项目架构 + 提示词，剔除所有二进制引用。
 * 用途是把项目搬到 Web 端重建，不带几十上百 MB 的素材。
 * 去掉的字段：*AssetId / *HistoryIds / 封面与时间线里的媒体引用；
 * agentState.messages 只留最近 8 条，避免聊天记录撑大文件。
 */
export function slimProject(project: Project): Project {
  const MEDIA_KEY = /(?:AssetId|assetId|HistoryIds|historyIds)$/
  const dropKeys = new Set([
    'bgmClip',
    'sourceVideoAssetId',
    'timeline',
    'continuousCapture',
    'folderPath'
  ])

  const walk = (value: unknown, key: string): unknown => {
    if (value === null || value === undefined) return value
    if (MEDIA_KEY.test(key || '') || dropKeys.has(key || '')) return undefined
    if (typeof value === 'string') {
      // 内联的文件路径 / blob URL 一律清掉，Web 端重建时重新生成
      if (/^(blob:|aicuts:|file:)/.test(value)) return undefined
      return value
    }
    if (Array.isArray(value)) {
      return value.map((item) => walk(item, key)).filter((item) => item !== undefined)
    }
    if (typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        const next = walk(v, k)
        if (next !== undefined) out[k] = next
      }
      return out
    }
    return value
  }

  const slim = walk(plain(project), '') as Project
  const state = slim.agentState as
    | (Project['agentState'] & { messages?: unknown[] })
    | undefined
  if (state && Array.isArray(state.messages) && state.messages.length > 8) {
    state.messages = state.messages.slice(-8)
  }
  return slim
}

/** 从任意 JSON 里捞素材 id：image_xxx / video_xxx / audio_xxx */
function collectReferencedAssetIds(source: unknown): Set<string> {
  const ids = new Set<string>()
  const text = typeof source === 'string' ? source : JSON.stringify(source)
  for (const match of text.matchAll(/(?:image|video|audio)_[0-9a-zA-Z]+/g)) {
    ids.add(match[0])
  }
  return ids
}

/** 桌面端的素材行：manifest 里的 { ...Asset, fileRelPath }，没有 blob */
async function desktopAssetRows(dir: string): Promise<(Asset & { fileRelPath?: string })[]> {
  const manifest = await desktop().join(dir, 'assets', 'manifest.json')
  if (!(await desktop().exists(manifest))) return []
  try {
    const parsed = JSON.parse(await desktop().readText(manifest))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** 桌面端剧本：_scripts/index.json + <id>.md */
async function desktopScripts(id: string): Promise<ProjectExportFile['scripts']> {
  const out: ProjectExportFile['scripts'] = []
  const docs = await scriptStore.listScriptDocs()
  for (const doc of docs) {
    if (doc?.projectId !== id) continue
    out.push({
      id: doc.id,
      meta: plain(doc),
      markdown: await scriptStore.loadScriptMarkdown(doc.id)
    })
  }
  return out
}

/** 素材元信息 → 资源地址清单（不带二进制） */
function toAssetRef(meta: Asset, extra: Partial<AssetRef> = {}): AssetRef {
  return {
    id: meta.id,
    kind: meta.kind,
    filename: meta.filename,
    mimeType: meta.mimeType,
    size: meta.size,
    prompt: meta.prompt,
    fileRelPath: meta.fileRelPath,
    ...extra
  }
}

/**
 * 桌面端素材资源地址清单：绝对路径 + aicuts:// 可访问 URL。
 * 只写地址，不搬文件，导出体积仍是 KB 级。
 */
async function desktopAssetRefs(
  dir: string,
  rows: (Asset & { fileRelPath?: string })[],
  wanted: Set<string>
): Promise<AssetRef[]> {
  const refs: AssetRef[] = []
  for (const row of rows) {
    if (!wanted.has(row.id)) continue
    const abs = row.fileRelPath ? await desktop().join(dir, row.fileRelPath) : undefined
    const exists = abs ? await desktop().exists(abs) : false
    refs.push(
      toAssetRef(row, {
        absPath: exists ? abs : undefined,
        url: exists ? assetFileUrl(abs!) : undefined
      })
    )
  }
  return refs
}

/** Web 端素材资源地址清单：只有元信息，没有磁盘路径 */
async function webAssetRefs(id: string, wanted: Set<string>): Promise<AssetRef[]> {
  const refs: AssetRef[] = []
  for (const asset of await list<Asset & { blob?: Blob }>('assets')) {
    if (!wanted.has(asset.id)) continue
    const { blob: _blob, ...meta } = asset
    refs.push(toAssetRef(meta as Asset))
  }
  return refs
}

/** 桌面端项目导出：项目在 project.json，素材在 assets/ 下，导出时逐个转 dataURL */
async function exportDesktopProject(id: string, slashOnly = false): Promise<ProjectExportFile> {
  const project = await fsStore.loadProject(id)
  if (!project?.folderPath) throw new Error('项目不存在或已被删除')
  const dir = project.folderPath

  // 精简模式：只导架构与提示词 + 素材资源地址清单，不搬素材文件
  if (slashOnly) {
    const wanted = new Set<string>([...collectReferencedAssetIds(plain(project))])
    const rows = await desktopAssetRows(dir)
    for (const row of rows) {
      if (row.projectId === id) wanted.add(row.id)
    }
    return {
      format: 'ai-cut-project',
      version: 1,
      exportedAt: Date.now(),
      project: slimProject(project),
      assets: [],
      thumbs: [],
      scripts: await desktopScripts(id),
      assetRefs: await desktopAssetRefs(dir, rows, wanted)
    }
  }

  const wanted = new Set<string>([...collectReferencedAssetIds(plain(project))])
  const rows = await desktopAssetRows(dir)
  for (const row of rows) {
    if (row.projectId === id) wanted.add(row.id)
  }

  const assets: ExportedAsset[] = []
  const thumbs: { id: string; dataUrl: string }[] = []
  const skipped: string[] = []
  for (const assetId of wanted) {
    const row = rows.find((r) => r.id === assetId)
    if (!row?.fileRelPath) {
      skipped.push(assetId)
      continue
    }
    const abs = await desktop().join(dir, row.fileRelPath)
    if (!(await desktop().exists(abs))) {
      skipped.push(assetId)
      continue
    }
    const { fileRelPath: _rel, ...meta } = row
    assets.push({ meta: plain(meta as Asset), dataUrl: await blobToDataUrl(await blobFromPath(abs)) })
    const thumb = await desktop().join(dir, 'thumbs', `${assetId}.jpg`)
    if (await desktop().exists(thumb)) {
      thumbs.push({ id: assetId, dataUrl: await blobToDataUrl(await blobFromPath(thumb)) })
    }
  }

  const scripts = await desktopScripts(id)

  if (skipped.length) {
    console.warn(`[导出] ${skipped.length} 个素材缺文件，已跳过：`, skipped.slice(0, 10))
  }

  return {
    format: 'ai-cut-project',
    version: 1,
    exportedAt: Date.now(),
    project: plain(project),
    assets,
    thumbs,
    scripts
  }
}

export async function exportProjectToFile(id: string, opts?: { textOnly?: boolean }): Promise<void> {
  const textOnly = Boolean(opts?.textOnly)
  const payload: ProjectExportFile = isDesktop()
    ? await exportDesktopProject(id, textOnly)
    : await (async () => {
        const project = await get<Project>('projects', id)
        if (!project) throw new Error('项目不存在或已被删除')

        if (textOnly) {
          const scriptRows = await list<{ id: string; meta: ScriptDoc; markdown: string }>('scripts')
          const wanted = new Set<string>([...collectReferencedAssetIds(plain(project))])
          for (const asset of await list<Asset>('assets')) {
            if (asset.projectId === id) wanted.add(asset.id)
          }
          return {
            format: 'ai-cut-project' as const,
            version: 1 as const,
            exportedAt: Date.now(),
            project: slimProject(project),
            assets: [],
            thumbs: [],
            scripts: scriptRows
              .filter((row) => row?.meta?.projectId === id)
              .map((row) => ({ id: row.id, meta: plain(row.meta), markdown: row.markdown ?? '' })),
            assetRefs: await webAssetRefs(id, wanted)
          }
        }

        // 归属 + 引用并集
        const wanted = new Set<string>([...collectReferencedAssetIds(plain(project))])
        for (const asset of await list<Asset>('assets')) {
          if (asset.projectId === id) wanted.add(asset.id)
        }

        const assets: ExportedAsset[] = []
        const thumbs: { id: string; dataUrl: string }[] = []
        for (const assetId of wanted) {
          // assets store 的行是 { ...meta, blob }，去掉 blob 才是元数据
          const row = await get<Asset & { blob?: Blob }>('assets', assetId)
          if (!row) continue
          const { blob, ...meta } = row
          if (blob) assets.push({ meta: plain(meta), dataUrl: await blobToDataUrl(blob) })
          const thumbBlob = await loadThumbBlob(assetId)
          if (thumbBlob) thumbs.push({ id: assetId, dataUrl: await blobToDataUrl(thumbBlob) })
        }

        const scripts: ProjectExportFile['scripts'] = []
        const scriptRows = await list<{ id: string; meta: ScriptDoc; markdown: string }>('scripts')
        for (const row of scriptRows) {
          if (row?.meta?.projectId === id) {
            scripts.push({ id: row.id, meta: plain(row.meta), markdown: row.markdown ?? '' })
          }
        }

        return {
          format: 'ai-cut-project' as const,
          version: 1 as const,
          exportedAt: Date.now(),
          project: plain(project),
          assets,
          thumbs,
          scripts
        }
      })()

  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' })
  const safeName = (payload.project.name || '项目').replace(/[\\/:*?"<>|]/g, '_')
  const suffix = textOnly ? '-架构' : ''
  const fileName = `${safeName}${suffix}-${new Date().toISOString().slice(0, 10)}.json`

  // 桌面端素材动辄几十上百 MB，走 IPC 弹出保存框直接落盘；浏览器端维持 a[download]
  if (isDesktop()) {
    const saved = await desktop().saveTextFile({
      defaultName: fileName,
      text: JSON.stringify(payload),
      filters: [{ name: '工作台项目', extensions: ['json'] }]
    })
    if (!saved) throw new Error('已取消保存')
    return
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 导入结果摘要 */
export interface ImportSummary {
  projects: number
  assets: number
  thumbs: number
  scripts: number
}

/**
 * 导入项目文件。兼容两种格式：
 * - 单项目格式（format === 'ai-cut-project'）：含项目 + 素材 + 缩略图 + 剧本
 * - 旧全量格式（{ projects: [...] }）：只含项目元数据
 * 同 id 直接覆盖。桌面端落成项目文件夹（project.json + assets/ + thumbs/），
 * 浏览器端走 IndexedDB——必须与两端的项目列表来源一致，否则导入了也看不到。
 */
export async function importProjectFile(file: File): Promise<ImportSummary> {
  const data = JSON.parse(await file.text()) as ProjectExportFile & { projects?: Project[] }
  const summary: ImportSummary = { projects: 0, assets: 0, thumbs: 0, scripts: 0 }

  if (data?.format === 'ai-cut-project' && data.project) {
    const project = plain(data.project)
    if (isDesktop()) {
      const { assets: nAssets, thumbs: nThumbs } = await importProjectToDesktop(
        project,
        data.assets ?? [],
        data.thumbs ?? []
      )
      summary.projects = 1
      summary.assets += nAssets
      summary.thumbs += nThumbs
      for (const item of data.scripts ?? []) {
        if (!item?.id) continue
        await scriptStore.saveScript(plain(item.meta), item.markdown ?? '')
        summary.scripts++
      }
      return summary
    }

    await idb.put('projects', project)
    summary.projects = 1

    for (const item of data.assets ?? []) {
      if (!item?.meta?.id || !item.dataUrl) continue
      const blob = await blobFromDataUrl(item.dataUrl)
      await idb.put('assets', { ...plain(item.meta), blob })
      summary.assets++
    }
    for (const item of data.thumbs ?? []) {
      if (!item?.id || !item.dataUrl) continue
      const blob = await blobFromDataUrl(item.dataUrl)
      await idb.put('thumbs', { id: item.id, blob })
      summary.thumbs++
    }
    for (const item of data.scripts ?? []) {
      if (!item?.id) continue
      await idb.put('scripts', { id: item.id, meta: plain(item.meta), markdown: item.markdown ?? '' })
      summary.scripts++
    }
    return summary
  }

  if (Array.isArray(data?.projects)) {
    for (const p of data.projects) {
      if (!p?.id) continue
      const project = plain(p)
      if (isDesktop()) {
        await importProjectToDesktop(project, [], [])
      } else {
        await idb.put('projects', project)
      }
      summary.projects++
    }
    return summary
  }

  throw new Error('文件格式不对')
}

/** 桌面端：把一个项目落成保存目录下的项目文件夹（project.json + assets/ + thumbs/） */
async function importProjectToDesktop(
  project: Project,
  assets: ExportedAsset[],
  thumbs: { id: string; dataUrl: string }[]
): Promise<{ assets: number; thumbs: number }> {
  const api = desktop()
  const dir = await api.ensureProjectDir(project.name || '导入项目', project.id)
  project.folderPath = dir
  fsStore.setActiveProjectDir(dir)

  const thumbById = new Map(thumbs.map((t) => [t.id, t]))
  let savedAssets = 0
  let savedThumbs = 0
  for (const item of assets) {
    if (!item?.meta?.id || !item.dataUrl) continue
    const blob = await blobFromDataUrl(item.dataUrl)
    let thumbBlob: Blob | undefined
    const thumbItem = thumbById.get(item.meta.id)
    if (thumbItem?.dataUrl) {
      thumbBlob = await blobFromDataUrl(thumbItem.dataUrl)
      thumbById.delete(item.meta.id)
      savedThumbs++
    }
    await fsStore.saveAssetToDir(dir, plain(item.meta) as Asset, blob, thumbBlob)
    savedAssets++
  }
  // 没有对应素材的缩略图也落盘，保证封面等引用不断
  for (const t of thumbById.values()) {
    const blob = await blobFromDataUrl(t.dataUrl)
    await fsStore.saveThumbToDir(dir, t.id, blob)
    savedThumbs++
  }

  await fsStore.saveProject(project)
  return { assets: savedAssets, thumbs: savedThumbs }
}
