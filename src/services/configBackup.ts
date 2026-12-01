/**
 * AI 能力配置备份 / 导入 / 重置
 *
 * 备份内容 = settings.config 里的 AI 接入（语言模型、视觉、生图、配音、音乐、视频、
 *   ComfyUI / AutoDL / Zealman）+ 模型清单与选中项 + 创作偏好与导演手册，
 *   外加本地附加配置（ComfyUI 其它工作流 ai-cut:comfy-other-workflows）。
 *
 * 导入走 settings store 自带的 add / select / patch 方法，字段归一化与默认值兜底交给 store。
 * 同类同名覆盖、新名字追加，选中项跟随备份。重置则恢复出厂默认接入并清空所有 Key。
 */
import type { AppSettings, TtsEndpoint, VideoEndpoint } from '@/stores/settings'
import { envDefaults } from '@/services/ai/env'

export const CONFIG_BACKUP_FORMAT = 'ai-cut-config'
export const CONFIG_BACKUP_VERSION = 1

/** 本地附加配置（不进 settings.config，但属于 AI 能力） */
export const EXTRA_KEYS = {
  comfyOtherWorkflows: 'ai-cut:comfy-other-workflows'
} as const

export type ConfigCapability =
  | 'llm'
  | 'vision'
  | 'image'
  | 'tts'
  | 'music'
  | 'video'
  | 'comfy'
  | 'zealman'
  | 'autodl'
  | 'prefs'

export const CAPABILITIES: { id: ConfigCapability; label: string; desc: string }[] = [
  { id: 'llm', label: '语言模型', desc: '剧本、智能体、接入助手的模型与 Key' },
  { id: 'vision', label: '视觉理解', desc: '看图与质检的模型与 Key' },
  { id: 'image', label: '图像生成', desc: '云端生图 / 本机 ComfyUI 接入' },
  { id: 'tts', label: '语音合成', desc: '配音模型、音色与 Key' },
  { id: 'music', label: '音乐生成', desc: '配乐模型与 Key' },
  { id: 'video', label: '视频生成', desc: '视频接入、工作流与出片参数' },
  { id: 'comfy', label: 'ComfyUI 其它工作流', desc: '设置页里额外登记的工作流清单' },
  { id: 'zealman', label: 'Zealman 镜像', desc: '独立镜像地址' },
  { id: 'autodl', label: 'AutoDL 令牌', desc: 'H3 系内置工作流共用的 Key' },
  { id: 'prefs', label: '创作偏好', desc: '默认视频模型、分镜技能、剧本参考、导演手册' }
]

export const ALL_CAPABILITIES: ConfigCapability[] = CAPABILITIES.map((c) => c.id)

export const CAPABILITY_LABEL: Record<ConfigCapability, string> = Object.fromEntries(
  CAPABILITIES.map((c) => [c.id, c.label])
) as Record<ConfigCapability, string>

export type ProfileKind = 'llm' | 'vision' | 'image' | 'tts' | 'music' | 'video'

export const PROFILE_KIND_LABEL: Record<ProfileKind, string> = {
  llm: '语言模型',
  vision: '视觉模型',
  image: '生图接入',
  tts: '配音接入',
  music: '配乐接入',
  video: '视频接入'
}

export interface ConfigBackupFile {
  format: typeof CONFIG_BACKUP_FORMAT
  version: number
  exportedAt: number
  app?: string
  settings: Record<string, any>
  extras: Record<string, unknown>
}

export interface ImportConfigResult {
  /** 新增的接入条数 */
  added: number
  /** 覆盖的同类同名接入条数 */
  replaced: number
  extras: number
  capabilities: ConfigCapability[]
}

const PROFILE_FIELDS: Record<ProfileKind, string> = {
  llm: 'llms',
  vision: 'visions',
  image: 'images',
  tts: 'ttsProfiles',
  music: 'musics',
  video: 'videos'
}

const PREF_FIELDS: (keyof AppSettings)[] = [
  'defaultVideoModel',
  'activeStorySkillId',
  'storyStyleId',
  'storyGenreId',
  'scriptReferenceType',
  'directorSkill'
]

const PROFILE_FIELDS_LIST = [
  'llms',
  'activeLlmId',
  'llm',
  'visions',
  'activeVisionId',
  'vision',
  'images',
  'activeImageId',
  'image',
  'ttsProfiles',
  'activeTtsId',
  'tts',
  'musics',
  'activeMusicId',
  'music',
  'videos',
  'activeVideoId',
  'video'
]

function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readExtras(): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of Object.values(EXTRA_KEYS)) {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (raw === null) continue
    try {
      out[key] = JSON.parse(raw)
    } catch {
      out[key] = raw
    }
  }
  return out
}

/** 从当前配置生成备份对象（默认全量） */
export function buildConfigBackup(
  config: AppSettings,
  capabilities: ConfigCapability[] = ALL_CAPABILITIES
): ConfigBackupFile {
  const has = (c: ConfigCapability) => capabilities.includes(c)
  const settings: Record<string, any> = {}
  const copy = (key: keyof AppSettings) => {
    const v = (config as any)[key]
    if (v !== undefined) settings[key as string] = plain(v)
  }

  for (const cap of ['llm', 'vision', 'image', 'tts', 'music', 'video'] as const) {
    if (!has(cap)) continue
    const listKey = PROFILE_FIELDS[cap]
    copy(listKey as keyof AppSettings)
    copy(`${cap}` === 'tts' ? 'tts' : `${cap}` as keyof AppSettings)
    copy(`${cap}` === 'llm' ? 'activeLlmId'
      : `${cap}` === 'vision' ? 'activeVisionId'
      : `${cap}` === 'image' ? 'activeImageId'
      : `${cap}` === 'tts' ? 'activeTtsId'
      : `${cap}` === 'music' ? 'activeMusicId'
      : 'activeVideoId' as keyof AppSettings)
  }
  if (has('vision')) copy('visionEnabled')
  if (has('zealman')) copy('zealmanBaseUrl')
  if (has('autodl')) copy('autodlToken')
  if (has('prefs')) {
    for (const key of PREF_FIELDS) copy(key)
    copy('aiMode')
  }

  const extras: Record<string, unknown> = {}
  if (has('video') || has('image') || has('comfy')) {
    const all = readExtras()
    if (EXTRA_KEYS.comfyOtherWorkflows in all) {
      extras[EXTRA_KEYS.comfyOtherWorkflows] = all[EXTRA_KEYS.comfyOtherWorkflows]
    }
  }

  return {
    format: CONFIG_BACKUP_FORMAT,
    version: CONFIG_BACKUP_VERSION,
    exportedAt: Date.now(),
    app: '剧流 Studio',
    settings,
    extras
  }
}

/** 文件名：ai-cut-config-2026-11-29-1930.json */
export function configBackupFilename(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `ai-cut-config-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(
    now.getHours()
  )}${p(now.getMinutes())}.json`
}

/** 下载备份文件；返回文件名 */
export function downloadConfigBackup(file: ConfigBackupFile): string {
  const name = configBackupFilename()
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}

/** 解析并校验备份；不是本格式就明确报错，避免把项目备份当配置导入 */
export function parseConfigBackup(text: string): ConfigBackupFile {
  let parsed: any
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('文件不是有效的 JSON')
  }
  if (!parsed || parsed.format !== CONFIG_BACKUP_FORMAT) {
    throw new Error('这不是 AI 能力配置备份（文件里缺少 ai-cut-config 标识）')
  }
  if (!parsed.settings || typeof parsed.settings !== 'object') {
    throw new Error('备份文件里没有配置内容')
  }
  if (Number(parsed.version) > CONFIG_BACKUP_VERSION) {
    throw new Error('备份来自更新版本的应用，请先升级再导入')
  }
  return {
    format: CONFIG_BACKUP_FORMAT,
    version: Number(parsed.version) || 1,
    exportedAt: Number(parsed.exportedAt) || 0,
    app: parsed.app,
    settings: parsed.settings,
    extras: parsed.extras && typeof parsed.extras === 'object' ? parsed.extras : {}
  }
}

/** 读用户选中的备份文件全文；取消返回 null */
export function pickConfigBackupFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      resolve(await file.text())
    }
    input.click()
  })
}

/** 只挑出某类能力相关的 profile 条目，用于「预览将导入什么」 */
function previewCounts(file: ConfigBackupFile, capabilities: ConfigCapability[]) {
  const out: { kind: ProfileKind; count: number }[] = []
  for (const cap of ['llm', 'vision', 'image', 'tts', 'music', 'video'] as const) {
    if (!capabilities.includes(cap)) continue
    const list = file.settings[PROFILE_FIELDS[cap]]
    if (Array.isArray(list) && list.length) out.push({ kind: cap, count: list.length })
  }
  return out
}

export function describeBackup(file: ConfigBackupFile): string {
  const parts = previewCounts(file, ALL_CAPABILITIES).map(
    (p) => `${PROFILE_KIND_LABEL[p.kind]} ${p.count} 套`
  )
  return parts.length ? parts.join('、') : '没有配置条目'
}

type SettingsStore = {
  config: AppSettings
  update: (patch: Partial<AppSettings>) => void
  flush: () => Promise<void>
  addLlm: (seed: any) => string
  selectLlm: (id: string) => void
  patchLlm: (patch: any) => void
  addVision: (seed: any) => string
  selectVision: (id: string) => void
  patchVision: (patch: any) => void
  addImage: (seed: any) => string
  selectImage: (id: string) => void
  patchImage: (patch: any) => void
  addTts: (seed: any) => string
  selectTts: (id: string) => void
  patchTts: (patch: any) => void
  addMusic: (seed: any) => string
  selectMusic: (id: string) => void
  patchMusic: (patch: any) => void
  addVideo: (seed: any) => string
  selectVideo: (id: string) => void
  patchVideo: (patch: any) => void
}

function findByName<T extends { name: string }>(list: T[], name: string): T | undefined {
  const n = (name || '').trim()
  if (!n) return undefined
  return list.find((p) => (p.name || '').trim() === n)
}

/** 导入同名时另起一个「名字 (2)」，避免覆盖用户现有接线 */
function uniqueName(existing: { name: string }[], name: string) {
  const base = (name || '导入的接入').trim() || '导入的接入'
  if (!findByName(existing, base)) return base
  let i = 2
  while (findByName(existing, `${base} (${i})`)) i++
  return `${base} (${i})`
}

function plainSeed(profile: object): Record<string, any> {
  return plain(profile) as Record<string, any>
}

/**
 * 把备份合并进当前配置并落盘。
 * - 同名接入（按 name）视为同一接线：保留 id，把地址 / Key / 模型覆盖进去
 * - 新名字的接入直接追加
 * - 选中项切到备份里标为 active 的那条
 */
export async function applyConfigBackup(
  store: SettingsStore,
  file: ConfigBackupFile,
  capabilities: ConfigCapability[] = ALL_CAPABILITIES
): Promise<ImportConfigResult> {
  const has = (c: ConfigCapability) => capabilities.includes(c)
  let added = 0
  let replaced = 0

  const activeKeyOf: Record<ProfileKind, string> = {
    llm: 'activeLlmId',
    vision: 'activeVisionId',
    image: 'activeImageId',
    tts: 'activeTtsId',
    music: 'activeMusicId',
    video: 'activeVideoId'
  }

  const run = (kind: ProfileKind, ops: { add: (s: any) => string; select: (id: string) => void; patch: (p: any) => void }) => {
    if (!has(kind)) return
    const incoming = file.settings[PROFILE_FIELDS[kind]]
    if (!Array.isArray(incoming) || !incoming.length) return
    const activeId = file.settings[activeKeyOf[kind]]
    let activeTargetId = ''
    let lastId = ''

    for (const raw of incoming as any[]) {
      if (!raw || typeof raw !== 'object') continue
      const seed = plainSeed(raw)
      const name = String(seed.name || '导入的接入').trim() || '导入的接入'
      delete seed.id
      seed.name = name
      const list = (store.config as any)[PROFILE_FIELDS[kind]] as { id: string; name: string }[]
      const existing = findByName(list, name)
      if (existing) {
        ops.select(existing.id)
        const patch = { ...seed }
        delete patch.name
        delete patch.id
        ops.patch(patch)
        lastId = existing.id
        replaced++
      } else {
        const id = ops.add({ ...seed, name: uniqueName(list, name) })
        lastId = id
        added++
      }
      if (raw.id && raw.id === activeId) activeTargetId = lastId
    }

    const target = activeTargetId || lastId
    if (target) ops.select(target)
  }

  run('llm', { add: store.addLlm, select: store.selectLlm, patch: store.patchLlm })
  run('vision', { add: store.addVision, select: store.selectVision, patch: store.patchVision })
  run('image', { add: store.addImage, select: store.selectImage, patch: store.patchImage })
  run('tts', { add: store.addTts, select: store.selectTts, patch: store.patchTts })
  run('music', { add: store.addMusic, select: store.selectMusic, patch: store.patchMusic })
  run('video', { add: store.addVideo, select: store.selectVideo, patch: store.patchVideo })

  const patch: Partial<AppSettings> = {}
  if (has('vision') && typeof file.settings.visionEnabled === 'boolean') {
    patch.visionEnabled = file.settings.visionEnabled
  }
  if (has('zealman') && typeof file.settings.zealmanBaseUrl === 'string') {
    patch.zealmanBaseUrl = file.settings.zealmanBaseUrl
  }
  if (has('autodl') && typeof file.settings.autodlToken === 'string') {
    patch.autodlToken = file.settings.autodlToken
  }
  if (has('prefs')) {
    for (const key of PREF_FIELDS) {
      if (file.settings[key] !== undefined) (patch as any)[key] = plain(file.settings[key])
    }
    if (file.settings.aiMode === 'real' || file.settings.aiMode === 'mock') {
      patch.aiMode = file.settings.aiMode
    }
  }
  if (Object.keys(patch).length) store.update(patch)

  let extras = 0
  if (has('comfy') || has('video') || has('image')) {
    for (const key of Object.values(EXTRA_KEYS)) {
      if (file.extras[key] === undefined) continue
      localStorage.setItem(key, JSON.stringify(file.extras[key]))
      extras++
    }
  }

  await store.flush()
  return { added, replaced, extras, capabilities }
}

export { PROFILE_FIELDS, PROFILE_FIELDS_LIST, previewCounts }

/**
 * 恢复出厂接入：所有端点清空地址与 Key，只留 envDefaults() 里的基础地址与默认模型。
 * 项目、素材、剧本、界面偏好不受影响；导演手册与自定义接入一并清除。
 */
export async function resetAIConfig(
  store: SettingsStore & { removeImage: (id: string, allowLast?: boolean) => void; removeVideo: (id: string, allowLast?: boolean) => void; removeMusic: (id: string, allowLast?: boolean) => void; removeTts: (id: string) => void }
) {
  const base = envDefaults()

  // 先清空旧接入（保留最后一条由 store 自己兜底），再写入出厂默认
  const clear = (list: { id: string }[], remove: (id: string, allowLast?: boolean) => void) => {
    const ids = list.map((p) => p.id)
    for (const id of ids.slice(0, -1)) remove(id, false)
    if (ids.length) remove(ids[ids.length - 1], true)
  }
  clear(store.config.images, store.removeImage)
  clear(store.config.videos, store.removeVideo)
  for (const m of [...store.config.musics]) {
    if (store.config.musics.length > 1) store.removeMusic(m.id, false)
    else store.removeMusic(m.id, true)
  }

  const llmId = store.addLlm({
    name: '默认语言模型',
    baseUrl: base.llm.baseUrl,
    apiKey: '',
    model: base.llm.model,
    models: ['deepseek-v4-flash', 'deepseek-chat', 'deepseek-reasoner']
  })
  const visionId = store.addVision({
    name: '默认视觉模型',
    baseUrl: base.vision.baseUrl,
    apiKey: '',
    model: base.vision.model,
    models: ['qwen-vl-max', 'qwen-vl-plus', 'gpt-4o']
  })
  const imageId = store.addImage({
    name: '默认生图',
    baseUrl: base.image.baseUrl,
    apiKey: '',
    model: base.image.model,
    models: ['doubao-seedream-4-0-250828', 'gpt-image-1', 'dall-e-3', 'qwen-image-plus']
  })
  const ttsSeed: TtsEndpoint = {
    baseUrl: base.tts.baseUrl,
    apiKey: '',
    model: base.tts.model,
    models: ['qwen-audio-3.0-tts-flash', 'qwen3-tts-flash'],
    voice: base.tts.voice || 'longanhuan_v3.6'
  }
  const ttsId = store.addTts({ name: '默认配音', ...ttsSeed })
  store.selectLlm(llmId)
  store.selectVision(visionId)
  store.selectImage(imageId)
  store.selectTts(ttsId)

  store.update({
    aiMode: base.realMode ? 'real' : 'mock',
    zealmanBaseUrl: '',
    autodlToken: '',
    directorSkill: null
  })
  await store.flush()

  for (const key of Object.values(EXTRA_KEYS)) localStorage.removeItem(key)
  return { reset: true }
}

export type { VideoEndpoint }
