/**
 * 桌面版数据迁移：把 /Documents/AI-Cut 导出的项目/素材/剧本写进 Web 版 IndexedDB。
 * 与 src/services/storage/idb.ts 的库结构严格对齐（DB_NAME / DB_VERSION / store 名）。
 * 只跑一次，用 localStorage 标记位控制。
 */
const DB_NAME = 'ai-cut-db'
const DB_VERSION = 2
const MARK = 'ai-cut:projects-migrated'
const MANIFEST = '/juliu-desktop-projects.json'

interface Manifest {
  projects: any[]
  assets: { id: string; meta: any; url: string }[]
  thumbs: { id: string; url: string }[]
  scripts: { id: string; meta: any; url: string }[]
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      for (const name of ['projects', 'assets', 'thumbs', 'scripts']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function put(db: IDBDatabase, store: string, value: any): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).put(value)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function blobOf(url: string): Promise<Blob | null> {
  const res = await fetch(url)
  return res.ok ? await res.blob() : null
}

async function textOf(url: string): Promise<string | null> {
  const res = await fetch(url)
  return res.ok ? await res.text() : null
}

export async function migrateDesktopProjects(): Promise<void> {
  if (localStorage.getItem(MARK)) {
    console.log('[剧流迁移] 项目已迁移过，跳过')
    return
  }
  try {
    const res = await fetch(MANIFEST)
    if (!res.ok) {
      console.warn('[剧流迁移] 项目清单读取失败', res.status)
      return
    }
    const m = (await res.json()) as Manifest
    const db = await openDB()

    let p = 0
    for (const proj of m.projects) {
      await put(db, 'projects', proj)
      p++
    }

    let a = 0
    for (const item of m.assets) {
      const blob = await blobOf(item.url)
      if (blob) {
        await put(db, 'assets', { ...item.meta, blob })
        a++
      }
    }

    let t = 0
    for (const item of m.thumbs) {
      const blob = await blobOf(item.url)
      if (blob) {
        await put(db, 'thumbs', { id: item.id, blob })
        t++
      }
    }

    let s = 0
    for (const item of m.scripts) {
      const markdown = await textOf(item.url)
      if (markdown !== null) {
        await put(db, 'scripts', { id: item.id, meta: item.meta, markdown })
        s++
      }
    }

    db.close()
    localStorage.setItem(MARK, '1')
    console.log(`[剧流迁移] 项目导入成功 ✅ 项目=${p} 素材=${a} 缩略图=${t} 剧本=${s}，即将刷新`)
    // 数据写完，让 application reload 以重新加载 project store
    location.reload()
  } catch (e) {
    console.warn('[剧流迁移] 项目导入异常（不影响启动）:', e)
  }
}
