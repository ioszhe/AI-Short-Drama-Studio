/**
 * IndexedDB 存储 —— 项目和素材都放这里
 *
 * 四个 store：
 * - projects : 项目元数据（不含大文件）
 * - assets   : 素材二进制（按 ID 存 blob）
 * - thumbs   : 缩略图
 * - scripts  : 剧本库（元数据 + Markdown 正文）
 */

import { toRaw } from 'vue'
import type { Asset, Project, ScriptDoc } from '@/types'

/** IndexedDB structured clone 不能稳定处理 Vue Proxy，入库前先打成纯对象 */
function toPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(toRaw(value)))
}

const DB_NAME = 'ai-cut-db'
const DB_VERSION = 2

export type StoreName = 'projects' | 'assets' | 'thumbs' | 'scripts'

let _db: IDBDatabase | null = null

export function openDB(): Promise<IDBDatabase> {
  if (_db) return Promise.resolve(_db)
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('assets')) {
        db.createObjectStore('assets', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('thumbs')) {
        db.createObjectStore('thumbs', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('scripts')) {
        db.createObjectStore('scripts', { keyPath: 'id' })
      }
    }
    req.onsuccess = () => {
      const db = req.result
      // 连接被外部关闭（例如浏览器回收、其它标签页升级）时清空缓存，下次重开
      db.onclose = () => {
        if (_db === db) _db = null
      }
      db.onversionchange = () => {
        db.close()
        if (_db === db) _db = null
      }
      _db = db
      resolve(db)
    }
    req.onerror = () => reject(req.error)
  })
}

/** 取得可用连接：模块级连接失效（已关闭）时重新打开，避免 InvalidStateError */
async function conn(): Promise<IDBDatabase> {
  if (_db) return _db
  return openDB()
}

/** 连接正在关闭/已失效的判断（Chrome 抛 InvalidStateError / InvalidState / NotFoundError） */
function isStaleConn(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name ?? ''
  return name === 'InvalidStateError' || name === 'InvalidState' || name === 'TransactionInactiveError'
}

/**
 * 在一个事务里执行 body；连接失效时丢弃缓存并重试一次。
 * 上一次的 tx 已经不可能写入成功（连接都关了），重试不会造成重复写。
 */
async function withTx<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  body: (tx: IDBTransaction) => Promise<T> | T
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let db: IDBDatabase
    try {
      db = await conn()
    } catch (err) {
      throw err
    }
    try {
      const tx = db.transaction(stores, mode)
      return await body(tx)
    } catch (err) {
      if (attempt === 0 && isStaleConn(err)) {
        if (_db === db) _db = null
        continue
      }
      throw err
    }
  }
}

export async function put<T>(store: StoreName, value: T): Promise<void> {
  return withTx([store], 'readwrite', (tx) => {
    return new Promise<void>((resolve, reject) => {
      tx.objectStore(store).put(value as any)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'))
    })
  })
}

export async function get<T>(store: StoreName, id: string): Promise<T | undefined> {
  return withTx([store], 'readonly', (tx) => {
    return new Promise<T | undefined>((resolve, reject) => {
      const req = tx.objectStore(store).get(id)
      req.onsuccess = () => resolve(req.result as T | undefined)
      req.onerror = () => reject(req.error)
    })
  })
}

export async function del(store: StoreName, id: string): Promise<void> {
  return withTx([store], 'readwrite', (tx) => {
    return new Promise<void>((resolve, reject) => {
      tx.objectStore(store).delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'))
    })
  })
}

export async function list<T>(store: StoreName): Promise<T[]> {
  return withTx([store], 'readonly', (tx) => {
    return new Promise<T[]>((resolve, reject) => {
      const req = tx.objectStore(store).getAll()
      req.onsuccess = () => resolve(req.result as T[])
      req.onerror = () => reject(req.error)
    })
  })
}

// ============== 高层封装 ==============

export async function saveProject(project: Project): Promise<void> {
  await put('projects', toPlain(project))
}

export async function loadProject(id: string): Promise<Project | undefined> {
  return get<Project>('projects', id)
}

export async function listProjects(): Promise<Project[]> {
  const all = await list<Project>('projects')
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function deleteProject(id: string): Promise<void> {
  await del('projects', id)
}

/** 存素材 */
export async function saveAsset(
  asset: Asset,
  blob: Blob,
  thumbBlob?: Blob
): Promise<void> {
  await put('assets', { ...toPlain(asset), blob })
  if (thumbBlob) {
    await put('thumbs', { id: asset.id, blob: thumbBlob })
  }
}

export async function loadAssetBlob(id: string): Promise<Blob | undefined> {
  const data = await get<{ blob: Blob }>('assets', id)
  return data?.blob
}

export async function loadAsset(id: string): Promise<Asset | undefined> {
  return get<Asset>('assets', id)
}

export async function loadThumbBlob(id: string): Promise<Blob | undefined> {
  const data = await get<{ blob: Blob }>('thumbs', id)
  return data?.blob
}

export async function saveThumb(id: string, blob: Blob): Promise<void> {
  await put('thumbs', { id, blob })
}

export async function deleteAsset(id: string): Promise<void> {
  await del('assets', id)
  await del('thumbs', id)
}

export async function listAssets(): Promise<Asset[]> {
  const all = await list<Asset>('assets')
  return all.filter((a) => !a.library).sort((a, b) => b.createdAt - a.createdAt)
}

export async function listLibraryAssets(): Promise<Asset[]> {
  const all = await list<Asset>('assets')
  return all.filter((a) => a.library).sort((a, b) => b.createdAt - a.createdAt)
}

// ============== 剧本库（Web 端） ==============

interface ScriptRecord {
  id: string
  meta: ScriptDoc
  markdown: string
}

export async function listScripts(): Promise<ScriptDoc[]> {
  const rows = await list<ScriptRecord>('scripts')
  return rows
    .map((row) => row?.meta)
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

export async function getScriptRecord(id: string): Promise<ScriptRecord | undefined> {
  return get<ScriptRecord>('scripts', id)
}

export async function putScriptRecord(meta: ScriptDoc, markdown: string): Promise<void> {
  await put('scripts', { id: meta.id, meta: toPlain(meta), markdown })
}

export async function putScriptText(id: string, markdown: string): Promise<void> {
  const existing = await get<ScriptRecord>('scripts', id)
  if (!existing) return
  await put('scripts', { ...existing, markdown })
}

export async function getScriptText(id: string): Promise<string> {
  const row = await get<ScriptRecord>('scripts', id)
  return row?.markdown ?? ''
}

export async function delScript(id: string): Promise<void> {
  await del('scripts', id)
}

export interface StoreUsage {
  name: StoreName
  bytes: number
  count: number
}

/** 估算单个 store 的占用：逐条计算 JSON 长度或 Blob.size */
async function measureStore(db: IDBDatabase, name: StoreName): Promise<StoreUsage> {
  return await new Promise((resolve) => {
    const acc: StoreUsage = { name, bytes: 0, count: 0 }
    const fail = (err: unknown) => {
      // 连接被关等情况：丢掉缓存连接，让下次统计重新打开（不要静默当成 0 B）
      if (isStaleConn(err) && _db === db) _db = null
      resolve(acc)
    }
    let tx: IDBTransaction
    try {
      tx = db.transaction(name, 'readonly')
    } catch (err) {
      fail(err)
      return
    }
    const req = tx.objectStore(name).openCursor()
    req.onsuccess = () => {
      const cursor = req.result
      if (!cursor) return
      acc.count++
      const value: any = cursor.value
      try {
        if (value instanceof Blob) acc.bytes += value.size
        else if (value?.blob instanceof Blob) {
          acc.bytes += value.blob.size
          acc.bytes += JSON.stringify({ ...value, blob: null }).length
        } else acc.bytes += JSON.stringify(value).length
      } catch {
        /* 无法序列化的条目按 0 计 */
      }
      cursor.continue()
    }
    tx.oncomplete = () => resolve(acc)
    tx.onerror = () => fail(tx.error)
    tx.onabort = () => fail(tx.error)
  })
}

/** 逐 store 统计 IndexedDB 占用（只算本应用自己的数据，不含 Cache Storage） */
export async function measureStores(): Promise<StoreUsage[]> {
  let db: IDBDatabase
  try {
    db = await openDB()
  } catch {
    return []
  }
  const stores: StoreName[] = ['projects', 'assets', 'thumbs', 'scripts']
  // 注意：这里不能 db.close()。openDB() 返回的是模块级共享连接，
  // 一关就会让后续所有 transaction 抛 InvalidStateError。
  return await Promise.all(stores.map((name) => measureStore(db, name)))
}

/**
 * 估算存储用量。
 * 用量按本应用在 IndexedDB 里的真实数据计算（navigator.storage.estimate 统计的是
 * 整个 origin 含 Cache Storage，删了应用数据也不会变小）；配额仍取浏览器给的可用空间。
 */
export async function estimateStorage(): Promise<{ usage: number; quota: number }> {
  const stores = await measureStores()
  const usage = stores.reduce((sum, s) => sum + s.bytes, 0)
  let quota = 0
  if (navigator.storage?.estimate) {
    try {
      const e = await navigator.storage.estimate()
      quota = e.quota ?? 0
    } catch {
      quota = 0
    }
  }
  return { usage, quota }
}

/** 清空整个数据库（项目 / 素材 / 缩略图 / 剧本），保留 schema */
export async function clearDatabase(): Promise<void> {
  const stores: StoreName[] = ['projects', 'assets', 'thumbs', 'scripts']
  try {
    await withTx(stores, 'readwrite', (tx) =>
      new Promise<void>((resolve, reject) => {
        for (const name of stores) tx.objectStore(name).clear()
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'))
      })
    )
  } catch {
    /* 清空失败由上层统计暴露 */
  }
}
