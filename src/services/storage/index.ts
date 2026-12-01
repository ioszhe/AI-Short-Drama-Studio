/**
 * 存储门面：桌面端走本地文件夹，浏览器走 IndexedDB
 */

import { assetFileUrl, isDesktop, desktop } from '@/services/desktop'
import { clearComfyUploadCache } from '@/services/ai/adapters'
import type { Asset, Project } from '@/types'
import * as idb from './idb'
import * as fsStore from './fs'
import { getActiveProjectDir } from './fs'
import * as library from './library'
import * as scripts from './scripts'

export { setActiveProjectDir, getActiveProjectDir, loadProjectFromDir } from './fs'
export {
  listLibraryAssets,
  saveLibraryAsset,
  loadLibraryAssetBlob,
  loadLibraryThumbBlob,
  deleteLibraryAsset,
  libraryAssetAbsPath,
  listLibraryFolders,
  saveLibraryFolders,
  updateLibraryAssetMeta
} from './library'
export {
  listScriptDocs,
  saveScriptMeta,
  saveScript,
  saveScriptMarkdown,
  loadScriptMarkdown,
  deleteScriptDoc,
  scriptAbsPath,
  scriptsDirPath
} from './scripts'

function useFs() {
  return isDesktop()
}

export async function saveProject(project: Project): Promise<void> {
  return useFs() ? fsStore.saveProject(project) : idb.saveProject(project)
}

export async function loadProject(id: string): Promise<Project | undefined> {
  return useFs() ? fsStore.loadProject(id) : idb.loadProject(id)
}

export async function listProjects(): Promise<Project[]> {
  return useFs() ? fsStore.listProjects() : idb.listProjects()
}

export async function deleteProject(id: string): Promise<void> {
  return useFs() ? fsStore.deleteProject(id) : idb.deleteProject(id)
}

export async function saveAsset(
  asset: Asset,
  blob: Blob,
  thumbBlob?: Blob
): Promise<void> {
  return useFs()
    ? fsStore.saveAsset(asset, blob, thumbBlob)
    : idb.saveAsset(asset, blob, thumbBlob)
}

export async function loadAssetBlob(id: string): Promise<Blob | undefined> {
  if (useFs()) {
    const blob = await fsStore.loadAssetBlob(id)
    if (blob) return blob
    return library.loadLibraryAssetBlob(id)
  }
  return idb.loadAssetBlob(id)
}

export async function loadAsset(id: string): Promise<Asset | undefined> {
  if (useFs()) {
    const hit = await fsStore.loadAsset(id)
    if (hit) return hit
    return (await library.listLibraryAssets()).find((a) => a.id === id)
  }
  return idb.loadAsset(id)
}

export async function loadThumbBlob(id: string): Promise<Blob | undefined> {
  if (useFs()) {
    const blob = await fsStore.loadThumbBlob(id)
    if (blob) return blob
    return library.loadLibraryThumbBlob(id)
  }
  return idb.loadThumbBlob(id)
}

export async function saveThumb(id: string, blob: Blob): Promise<void> {
  return useFs() ? fsStore.saveThumb(id, blob) : idb.saveThumb(id, blob)
}

export async function deleteAsset(id: string): Promise<void> {
  return useFs() ? fsStore.deleteAsset(id) : idb.deleteAsset(id)
}

export async function listAssets(): Promise<Asset[]> {
  return useFs() ? fsStore.listAssets() : idb.listAssets()
}

export interface AssetStat {
  image: number
  video: number
  audio: number
  total: number
}

/**
 * 素材计数。
 * 桌面端 assets store 只装当前打开项目的素材（切项目会清空），
 * 所以这里按存储层全量统计：项目素材 + 公共素材库，不受打开状态影响。
 */
export async function countAssets(): Promise<AssetStat> {
  const stats: AssetStat = { image: 0, video: 0, audio: 0, total: 0 }
  const bump = (kind: string) => {
    if (kind === 'image') stats.image++
    else if (kind === 'video') stats.video++
    else if (kind === 'audio') stats.audio++
    stats.total++
  }
  try {
    for (const a of await listAssets()) bump(a.kind)
  } catch {
    /* 统计失败不影响其它分区 */
  }
  try {
    for (const a of await library.listLibraryAssets()) bump(a.kind)
  } catch {
    /* 同上 */
  }
  return stats
}

export async function estimateStorage(): Promise<{ usage: number; quota: number }> {
  return useFs() ? fsStore.estimateStorage() : idb.estimateStorage()
}

export interface StorageBreakdown {
  total: number
  library: number
  scripts: number
  projects: number
  quota: number
}

/** 桌面端：把占用拆成「项目 / 公共素材库 / 剧本库」，设置页据此说明空间去哪了 */
export async function storageBreakdown(): Promise<StorageBreakdown> {
  const base = await estimateStorage()
  if (!useFs()) {
    // Web 端按 store 分开算：项目 / 公共库 / 剧本库各自占多少
    const stores = await idb.measureStores()
    const pick = (name: string) => stores.find((s) => s.name === name)?.bytes ?? 0
    const libraryBytes = pick('assets')
    const scriptsBytes = pick('scripts')
    return {
      total: base.usage,
      library: libraryBytes,
      scripts: scriptsBytes,
      projects: Math.max(0, pick('projects') + pick('thumbs')),
      quota: base.quota
    }
  }
  const [lib, scr, extra] = await Promise.all([
    fsStore.measureSubdir('_library'),
    fsStore.measureSubdir('_scripts'),
    fsStore.measureOtherDirs()
  ])
  // 项目 = 目录总量 − 公共库 − 剧本库 − 其它（db、settings.json、回收站里的残留目录）
  const projects = Math.max(0, base.usage - lib.bytes - scr.bytes - extra.bytes)
  return {
    total: base.usage,
    library: lib.bytes,
    scripts: scr.bytes,
    projects,
    quota: base.quota
  }
}

export interface WipeResult {
  projects: number
  library: number
  scripts: number
  cache: boolean
}

/**
 * 清空所有数据：项目、公共素材库、剧本库，以及浏览器侧留下的索引与缓存。
 * 保留 settings / 接入配置，避免用户把 Key 一起删掉（配置单独有导入导出/重置）。
 */
export async function wipeAllData(): Promise<WipeResult> {
  const out: WipeResult = { projects: 0, library: 0, scripts: 0, cache: false }

  if (useFs()) {
    const api = desktop()
    const root = await api.getRoot()
    // 项目目录：listProjects 只认带 project.json 的文件夹，其余目录单独清
    const dirs = await api.listProjectDirs()
    for (const dir of dirs) {
      await api.remove(dir)
      out.projects++
    }
    for (const name of ['_library', '_scripts']) {
      const target = await api.join(root, name)
      if (!(await api.exists(target))) continue
      const { bytes, files } = api.measureDir ? await api.measureDir(target, 6) : { bytes: 0, files: 0 }
      await api.remove(target)
      if (name === '_library') out.library = files
      else out.scripts = files
      void bytes
    }
  } else {
    const projects = await idb.listProjects()
    for (const p of projects) {
      await idb.deleteProject(p.id)
      out.projects++
    }
    const lib = await library.listLibraryAssets()
    for (const a of lib) {
      await library.deleteLibraryAsset(a.id)
      out.library++
    }
    const docs = await scripts.listScriptDocs()
    for (const doc of docs) {
      await scripts.deleteScriptDoc(doc.id)
      out.scripts++
    }
  }

  try {
    localStorage.removeItem('ai-cut:library-folders')
    // ComfyUI 上传缓存也是跨项目全局的：不清则清库重导后仍复用旧缓存文件名
    clearComfyUploadCache()
    if ('caches' in self && typeof caches.delete === 'function') {
      const keys = 'keys' in caches ? await caches.keys() : []
      for (const key of keys) await caches.delete(key)
      out.cache = true
    }
    // 桌面端也要清 IndexedDB：旧版本（网页版/开发环境）把项目与素材写在这里，
    // 它们不计入保存目录，却会一直占着「已用」的空间。
    if (useFs()) await idb.clearDatabase()
  } catch {
    out.cache = false
  }

  return out
}

/** 素材绝对路径：优先当前项目目录，其次按指定项目目录，最后公共资产库 */
export async function assetAbsPathForProject(
  id: string,
  folderPath?: string
): Promise<string | undefined> {
  if (!useFs()) return undefined
  if (folderPath) return fsStore.assetAbsPathInDir(folderPath, id)
  const fromActive = await assetAbsPath(id)
  if (fromActive) return fromActive
  return undefined
}

/** 缩略图绝对路径（桌面端 thumbs/<id>.jpg） */
export async function thumbAbsPathForProject(
  id: string,
  folderPath?: string
): Promise<string | undefined> {
  if (!useFs()) return undefined
  const dir = folderPath || getActiveProjectDir()
  if (!dir) return undefined
  const abs = await desktop().join(dir, 'thumbs', `${id}.jpg`)
  return (await desktop().exists(abs)) ? abs : undefined
}

export async function assetAbsPath(id: string): Promise<string | undefined> {
  if (!useFs()) return undefined
  const fromProject = await fsStore.assetAbsPath(id)
  if (fromProject) return fromProject
  return library.libraryAssetAbsPath(id)
}

function firstImg2VideoCoverId(p: Project): string | undefined {
  const nodes = [...(p.canvas?.nodes ?? [])]
    .filter((n) => n.type === 'imageGen' || n.type === 'videoGen')
    .sort((a, b) => {
      const ay = Math.round(a.position.y / 140)
      const by = Math.round(b.position.y / 140)
      return ay - by || a.position.x - b.position.x
    })
  const first = nodes[0]
  const firstRef = first?.data.referenceAssetIds?.[0]
  if (firstRef) return firstRef
  for (const n of nodes) {
    const ref = n.data.referenceAssetIds?.[0]
    if (ref) return ref
  }
  return nodes.find((n) => n.data.outputAssetId)?.data.outputAssetId
}

function canvasCoverId(p: Project): string | undefined {
  const nodes = p.canvas?.nodes ?? []
  const capture = p.continuousCapture
  if (capture) {
    const output = (id?: string) => id ? nodes.find(n => n.id === id)?.data.outputAssetId : undefined
    const scene = capture.plan.assets.find(asset => asset.kind === 'scene' && output(capture.assetNodes[asset.id]))
    if (scene) return output(capture.assetNodes[scene.id])
    const character = capture.plan.assets.find(asset => asset.kind === 'character' && output(capture.assetNodes[asset.id]))
    if (character) return output(capture.assetNodes[character.id])
    const opening = Object.values(capture.openingNodes).map(id => output(id)).find(Boolean)
    if (opening) return opening
  }
  return nodes.find(n => (n.type === 'imageGen' || n.type === 'shotImage') && n.data.outputAssetId)?.data.outputAssetId
}

/** 封面：一图生视频用第一个节点的第一张参考图；否则场景底板 → 人设 → 分镜配图 → 画布上已生成的图 */
export function pickCoverAssetId(p: Project): string | undefined {
  if (p.pipelineMode === 'img2video') return firstImg2VideoCoverId(p)
  const plate = (p.scenes ?? []).find((s) => s.plateAssetId)?.plateAssetId
  if (plate) return plate
  const sheet = (p.subjects ?? []).find((s) => s.designSheetAssetId)?.designSheetAssetId
  if (sheet) return sheet
  return p.shots.find((s) => s.imageAssetId)?.imageAssetId || canvasCoverId(p)
}

export async function projectCoverUrl(p: Project): Promise<string | undefined> {
  const id = pickCoverAssetId(p)
  if (!id) return undefined
  if (useFs()) {
    if (p.folderPath) {
      const abs = await fsStore.assetAbsPathInDir(p.folderPath, id)
      if (abs) return assetFileUrl(abs)
    }
    const lib = await library.libraryAssetAbsPath(id)
    if (lib) return assetFileUrl(lib)
  }
  const blob = (await idb.loadAssetBlob(id)) || (await library.loadLibraryAssetBlob(id))
  if (!blob) return undefined
  return URL.createObjectURL(blob)
}
