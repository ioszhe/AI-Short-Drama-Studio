<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { useProjectStore, useSettingsStore, useAssetsStore, useToastStore, endpointReady } from '@/stores'
import StudioSettings from '@/components/canvas/StudioSettings.vue'
import SetupAgent from '@/components/settings/SetupAgent.vue'
import ZealmanSettings from '@/components/settings/ZealmanSettings.vue'
import ComfySettings from '@/components/settings/ComfySettings.vue'
import AutodlSettings from '@/components/settings/AutodlSettings.vue'
import Tag from '@/components/common/Tag.vue'
import {
  countAssets,
  estimateStorage,
  storageBreakdown,
  wipeAllData,
  type StorageBreakdown
} from '@/services/storage'
import {
  ALL_CAPABILITIES,
  CAPABILITIES,
  describeBackup,
  downloadConfigBackup,
  pickConfigBackupFile,
  parseConfigBackup,
  buildConfigBackup,
  applyConfigBackup,
  resetAIConfig,
  type ConfigBackupFile,
  type ConfigCapability
} from '@/services/configBackup'
import { importProjectFile, type ImportSummary } from '@/services/projectExport'
import { isFFmpegReady, getFFmpeg, resetFFmpeg } from '@/services/ffmpeg'
import { desktop, isDesktop } from '@/services/desktop'
import {
  parseDirectorSkill,
  pickDirectorSkillFile,
  pickDirectorSkillFolder
} from '@/services/settings/directorSkill'

const router = useRouter()
const route = useRoute()
const project = useProjectStore()
const settings = useSettingsStore()
const assets = useAssetsStore()
const toast = useToastStore()

const storage = ref<{ usage: number; quota: number }>({ usage: 0, quota: 0 })
const breakdown = ref<StorageBreakdown | null>(null)
const wiping = ref(false)
const configBusy = ref(false)
const pendingImport = ref<ConfigBackupFile | null>(null)
const importCaps = ref<ConfigCapability[]>(ALL_CAPABILITIES)
const importFileLabel = ref('')
const ffmpegReady = ref(isFFmpegReady())
const ffmpegLoading = ref(false)
const grantingAccess = ref(false)
const storageRoot = ref('')
const changingStorageRoot = ref(false)
const appVersion = ref('0.1.5')

const diag = ref({
  crossOriginIsolated: false,
  sharedArrayBuffer: false,
  userAgent: '',
  localCore: false,
  jsDelivrReachable: false,
  unpkgReachable: false,
  npmmirrorReachable: false
})

const saving = ref(false)
const importingSkill = ref(false)
const directorSkill = computed(() => settings.config.directorSkill)
const directorPreview = computed(() => {
  const body = directorSkill.value?.body || ''
  return body.length > 180 ? `${body.slice(0, 180)}…` : body
})

async function saveDirectorFile(picked: { text: string; filename: string } | null) {
  if (!picked) return
  const doc = parseDirectorSkill(picked.text, picked.filename)
  settings.update({ directorSkill: doc })
  await settings.flush()
  toast.success(`已导入导演手册「${doc.name}」。拆分镜头和写提示词会按它来。`)
}

async function importDirectorSkill() {
  importingSkill.value = true
  try {
    await saveDirectorFile(await pickDirectorSkillFile())
  } catch (err: any) {
    toast.error(err?.message || '导入手册失败')
  } finally {
    importingSkill.value = false
  }
}

async function importDirectorFolder() {
  importingSkill.value = true
  try {
    await saveDirectorFile(await pickDirectorSkillFolder())
  } catch (err: any) {
    toast.error(err?.message || '导入手册失败')
  } finally {
    importingSkill.value = false
  }
}

async function clearDirectorSkill() {
  settings.update({ directorSkill: null })
  await settings.flush()
  toast.success('已清除导演手册，恢复内置分镜写法')
}

const llmReady = computed(() => endpointReady(settings.config.llm))
const assistantTargetsReady = computed(() =>
  ['vision', 'image', 'video'].every((kind) =>
    endpointReady(settings.config[kind as 'vision' | 'image' | 'video'])
  )
)

onMounted(async () => {
  try {
    await settings.ensureHydrated()
  } catch (err) {
    console.warn('[settings] 配置读取失败', err)
  }
  await refreshStorage()
  try {
    await assets.refresh()
  } catch (err) {
    // 素材索引读失败时保留 countAssets() 的结果，不要把整页带崩
    console.warn('[settings] 素材列表刷新失败', err)
  }
  if (isDesktop()) {
    try {
      storageRoot.value = await desktop().getRoot()
      appVersion.value = await desktop().getVersion()
    } catch {
      /* desktop info is non-critical */
    }
  }
  await runDiagnostics()
})

const comfySettings = ref<InstanceType<typeof ComfySettings> | null>(null)

async function saveSettings() {
  if (saving.value) return
  saving.value = true
  try {
    if (section.value === 'comfyui' && comfySettings.value && !comfySettings.value.savePending()) {
      toast.warn('工作流尚未保存，请查看 ComfyUI 页面上的提示。')
      return
    }
    await settings.flush()
    toast.success('配置已保存到本机')
    if (section.value === 'llm' && endpointReady(settings.config.llm)) {
      const needsAssistant = !['vision', 'image', 'video'].every((kind) =>
        endpointReady(settings.config[kind as 'vision' | 'image' | 'video'])
      )
      if (needsAssistant) {
        toast.success('第 1 步完成，接下来让接入助手配置其他模型')
        await router.replace('/settings/agent')
      }
    }
  } catch (e: any) {
    toast.error(e?.message || '保存失败，请再试一次')
  } finally {
    saving.value = false
  }
}

async function openSettingsFolder() {
  if (!isDesktop()) return
  try {
    const root = await desktop().getRoot()
    await desktop().openPath(root)
  } catch {
    toast.error('打不开配置目录')
  }
}

async function chooseStorageFolder() {
  if (!isDesktop() || changingStorageRoot.value) return
  try {
    const selected = await desktop().pickDirectory()
    if (!selected || selected === storageRoot.value) return
    const ok = confirm(
      `要把项目、素材和配置迁移到这里吗？\n\n${selected}\n\n现有资料会复制到新目录，完成后应用将自动刷新。`
    )
    if (!ok) return
    changingStorageRoot.value = true
    toast.info('正在迁移项目与素材，请不要关闭应用…', 10000)
    storageRoot.value = await desktop().setRoot(selected)
    toast.success('保存位置已修改，正在重新载入…')
    setTimeout(() => window.location.reload(), 700)
  } catch (err: any) {
    toast.error(err?.message || '修改保存位置失败', 8000)
  } finally {
    changingStorageRoot.value = false
  }
}

async function grantFileAccess() {
  if (!isDesktop()) return
  grantingAccess.value = true
  try {
    await desktop().requestFileAccess()
    toast.success('已授权。请完全退出后重新打开「剧流 Studio」，再试上传参考图。')
  } catch (err: any) {
    toast.error(err?.message || '授权未完成。可用 360 / 火绒把本程序加到信任区。')
  } finally {
    grantingAccess.value = false
  }
}

async function openWindowsSecurity() {
  if (!isDesktop()) return
  try {
    await desktop().openWindowsSecurity()
  } catch {
    toast.error('打不开 Windows 安全中心')
  }
}

async function runDiagnostics() {
  diag.value.userAgent = navigator.userAgent
  diag.value.crossOriginIsolated = self.crossOriginIsolated
  diag.value.sharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined'
  try {
    const r = await fetch('/ffmpeg/ffmpeg-core.js', { method: 'HEAD' })
    diag.value.localCore = r.ok
  } catch {
    diag.value.localCore = false
  }
  diag.value.jsDelivrReachable = await ping('https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js')
  diag.value.unpkgReachable = await ping('https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js')
  diag.value.npmmirrorReachable = await ping('https://registry.npmmirror.com/@ffmpeg/core@0.12.6/files/dist/umd/ffmpeg-core.js')
}

async function ping(url: string): Promise<boolean> {
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 5000)
    const r = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-0' }, signal: ctl.signal })
    clearTimeout(timer)
    try { await r.body?.cancel() } catch {}
    return r.ok || r.status === 206
  } catch {
    return false
  }
}

async function warmupFFmpeg() {
  ffmpegLoading.value = true
  try {
    await getFFmpeg((msg) => toast.info(msg, 1500))
    ffmpegReady.value = true
    toast.success('FFmpeg 已就绪')
    await runDiagnostics()
  } catch (e: any) {
    toast.error('FFmpeg 加载失败：' + e.message, 8000)
  } finally {
    ffmpegLoading.value = false
  }
}

function resetAndRetry() {
  resetFFmpeg()
  ffmpegReady.value = false
  toast.info('已重置，请重新点击「预加载」')
  runDiagnostics()
}

async function exportProjectData() {
  const data = {
    version: '0.1.0',
    exportedAt: Date.now(),
    projects: project.allProjects,
    settings: settings.config
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `ai-cut-export-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  toast.success('已导出项目数据')
}

/**
 * 从文件导入。支持多选：
 * - 单个项目架构文件（* -架构.json，只有结构没有素材）
 * - 单个项目全量文件（含 base64 素材）
 * - 旧的全量备份（{ projects: [...] }）
 * 逐个导入并汇总，一个文件坏了不影响其它文件。
 */
async function importProjectData() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.multiple = true
  input.onchange = async () => {
    const files = Array.from(input.files ?? [])
    if (!files.length) return
    const total: ImportSummary = { projects: 0, assets: 0, thumbs: 0, scripts: 0 }
    const failures: string[] = []
    for (const file of files) {
      try {
        const one = await importProjectFile(file)
        total.projects += one.projects
        total.assets += one.assets
        total.thumbs += one.thumbs
        total.scripts += one.scripts
      } catch (e: any) {
        failures.push(`${file.name}：${e?.message || '格式不对'}`)
      }
    }
    await project.refreshList()
    const parts = [`项目 ${total.projects} 个`]
    if (total.assets) parts.push(`素材 ${total.assets} 个`)
    if (total.thumbs) parts.push(`缩略图 ${total.thumbs} 个`)
    if (total.scripts) parts.push(`剧本 ${total.scripts} 篇`)
    if (total.projects && !total.assets) parts.push('只有架构与提示词，素材需重新生成')
    if (total.projects) toast.success(`已导入：${parts.join('、')}（同 id 覆盖）`)
    if (failures.length) toast.error(`有 ${failures.length} 个文件没导进来：${failures.join('；')}`)
  }
  input.click()
}

async function refreshStorage() {
  // 三块统计互不依赖，分别兜底：任何一块失败都不该让整页挂掉
  try {
    storage.value = await estimateStorage()
  } catch (err) {
    console.warn('[settings] 用量统计失败', err)
  }
  try {
    breakdown.value = await storageBreakdown()
  } catch (err) {
    console.warn('[settings] 分区统计失败', err)
  }
  try {
    assetStats.value = await countAssets()
  } catch (err) {
    console.warn('[settings] 素材统计失败', err)
  }
}

/** 清空所有数据：项目 + 公共素材库 + 剧本库 + 缓存，并当场刷新用量，避免「清了还显示占着」 */
async function clearAll() {
  if (wiping.value) return
  const ok = confirm(
    '确定要清空所有数据吗？\n\n会删除：全部项目、公共素材库（图片 / 视频 / 音频）、剧本库。\n不会删除：模型接入配置与 Key（需要时可用「恢复出厂接入」单独重置）。\n\n删除后无法恢复！'
  )
  if (!ok) return
  wiping.value = true
  try {
    const res = await wipeAllData()
    await project.refreshList()
    await assets.refresh()
    await refreshStorage()
    const parts = [`项目 ${res.projects} 个`, `公共素材 ${res.library} 个`, `剧本 ${res.scripts} 篇`]
    toast.success(`已清空：${parts.join('、')}${res.cache ? '，缓存已清理' : ''}`)
  } catch (e: any) {
    toast.error(e?.message || '清空失败，请再试一次')
  } finally {
    wiping.value = false
  }
}

/* ---------- AI 能力配置备份 / 导入 ---------- */

async function exportAIConfig() {
  if (configBusy.value) return
  configBusy.value = true
  try {
    const file = buildConfigBackup(settings.config)
    const name = downloadConfigBackup(file)
    toast.success(`已导出接入配置：${name}`)
  } catch (e: any) {
    toast.error(e?.message || '导出失败')
  } finally {
    configBusy.value = false
  }
}

async function chooseAIConfigFile() {
  if (configBusy.value) return
  configBusy.value = true
  try {
    const text = await pickConfigBackupFile()
    if (!text) return
    pendingImport.value = parseConfigBackup(text)
    importCaps.value = ALL_CAPABILITIES
    importFileLabel.value = `备份时间 ${new Date(pendingImport.value.exportedAt || Date.now()).toLocaleString()}`
  } catch (e: any) {
    toast.error(e?.message || '这个文件读不了')
  } finally {
    configBusy.value = false
  }
}

function toggleImportCap(cap: ConfigCapability) {
  const list = importCaps.value
  importCaps.value = list.includes(cap) ? list.filter((c) => c !== cap) : [...list, cap]
}

async function confirmImportAIConfig() {
  if (!pendingImport.value || configBusy.value) return
  if (!importCaps.value.length) {
    toast.warn('至少选择一项能力再导入')
    return
  }
  configBusy.value = true
  try {
    const res = await applyConfigBackup(settings, pendingImport.value, importCaps.value)
    const parts: string[] = []
    if (res.added) parts.push(`新增 ${res.added} 套接入`)
    if (res.replaced) parts.push(`覆盖 ${res.replaced} 套同名接入`)
    if (res.extras) parts.push(`附带配置 ${res.extras} 项`)
    toast.success(`导入完成：${parts.join('，') || '没有可导入的条目'}`)
    pendingImport.value = null
    importFileLabel.value = ''
  } catch (e: any) {
    toast.error(e?.message || '导入失败')
  } finally {
    configBusy.value = false
  }
}

function cancelImportAIConfig() {
  pendingImport.value = null
  importFileLabel.value = ''
}

function importCapCount(cap: ConfigCapability): number {
  const src = pendingImport.value?.settings as any
  if (!src) return 0
  const map: Record<string, string> = {
    llm: 'llms',
    vision: 'visions',
    image: 'images',
    tts: 'ttsProfiles',
    music: 'musics',
    video: 'videos'
  }
  if (map[cap]) return Array.isArray(src[map[cap]]) ? src[map[cap]].length : 0
  if (cap === 'comfy') return pendingImport.value?.extras?.['ai-cut:comfy-other-workflows'] ? 1 : 0
  if (cap === 'zealman') return src.zealmanBaseUrl ? 1 : 0
  if (cap === 'autodl') return src.autodlToken ? 1 : 0
  return 0
}

async function resetAIConfigAll() {
  if (configBusy.value) return
  const ok = confirm(
    '恢复出厂接入会清掉所有模型地址、Key、自定义模型清单与导演手册，只留内置默认地址。\n项目、素材、剧本不受影响。\n\n确定继续吗？'
  )
  if (!ok) return
  configBusy.value = true
  try {
    await resetAIConfig(settings)
    toast.success('已恢复出厂接入，Key 已清空')
  } catch (e: any) {
    toast.error(e?.message || '重置失败')
  } finally {
    configBusy.value = false
  }
}

function describePending(): string {
  return pendingImport.value ? describeBackup(pendingImport.value) : ''
}

function formatSize(bytes: number) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let b = bytes
  while (b >= 1024 && i < units.length - 1) {
    b /= 1024
    i++
  }
  return `${b.toFixed(1)} ${units[i]}`
}

const assetStats = ref({ image: 0, video: 0, audio: 0, total: 0 })

const storagePct = computed(() => {
  if (!storage.value.quota) return 0
  return (storage.value.usage / storage.value.quota) * 100
})

type SettingsSection = 'agent' | 'llm' | 'vision' | 'image' | 'tts' | 'video' | 'comfyui' | 'autodl' | 'zealman' | 'system'
const SECTIONS: SettingsSection[] = ['agent', 'llm', 'vision', 'image', 'tts', 'video', 'comfyui', 'autodl', 'zealman', 'system']

const nav = [
  {
    id: 'llm' as const,
    label: '语言模型',
    desc: '剧本、智能体、接入助手',
    lead: '第一步：给 AI 配一个「大脑」。这里填的 Key 决定剧本写作、对话理解和后面的自动配置能不能跑起来。'
  },
  {
    id: 'agent' as const,
    label: '接入助手',
    desc: '用语言模型配置其余能力',
    lead: '懒得手动填表就走这里：你把厂商给的地址和 Key 贴进去（或口述），助手会自动把视觉、生图、配音、视频都配好。'
  },
  {
    id: 'vision' as const,
    label: '视觉理解',
    desc: '看图与质检',
    lead: '第二步：让 AI 「看得懂图」。它负责看懂参考图、检查生成的图片视频是不是符合要求。'
  },
  {
    id: 'image' as const,
    label: '图像生成',
    desc: '云端生图 / 本机 ComfyUI',
    lead: '第三步：负责画图的模型。人物设定图、场景底板、故事看板、分镜关键帧都用它生成。Zealman 镜像的地址在「Zealman 镜像」填写，这里选中后可以直接出图。'
  },
  {
    id: 'tts' as const,
    label: '配音',
    desc: '后期口播 TTS',
    lead: '第四步：给片子配人声。这里选好音色，台词会按照你写的文案念出来，也可以在角色卡上为每个角色单独设声音。'
  },
  {
    id: 'video' as const,
    label: '视频',
    desc: '图生视频',
    lead: '第五步：让静止的画面动起来。这里填图生视频的接口地址、凭证和模型（或工作流）名称。'
  },
  {
    id: 'comfyui' as const,
    label: 'ComfyUI 接入',
    desc: '导入和管理工作流',
    lead: '填写 ComfyUI 地址，导入或拉取工作流，确认提示词、图片、分辨率与时长入口。'
  },
  {
    id: 'autodl' as const,
    label: 'AutoDL 算力',
    desc: 'H3 系列图生视频',
    lead: 'H3 系列（15 秒 / v5 1080p / 首尾帧 / 数字人口播）都走 AutoDL。只需填一个 AutoDL Token，内置工作流自动配好。'
  },
  {
    id: 'zealman' as const,
    label: 'Zealman 镜像',
    desc: '生图和视频只填地址',
    lead: 'Zealman 镜像的文生图和视频都在这一页填写 Base URL。填好后到图像生成、视频里选用对应模型即可。'
  },
  {
    id: 'system' as const,
    label: '系统',
    desc: '引擎、存储、导演手册',
    lead: '剪辑引擎、文件存在哪、项目备份导出，还有版本号和官方交流群。'
  }
]

const section = computed<SettingsSection>(() => {
  const fallback: SettingsSection = llmReady.value ? 'agent' : 'llm'
  const raw = String(route.params.section || fallback)
  return SECTIONS.includes(raw as SettingsSection) ? (raw as SettingsSection) : fallback
})

const currentNav = computed(() => nav.find((n) => n.id === section.value) || nav[0])

function go(id: SettingsSection) {
  router.replace(`/settings/${id}`)
}

function goBack() {
  if (window.history.length > 1) router.back()
  else router.push('/')
}

function navReady(id: SettingsSection) {
  const c = settings.config
  if (id === 'llm') return endpointReady(c.llm)
  if (id === 'vision') return endpointReady(c.vision)
  if (id === 'image') return endpointReady(c.image)
  if (id === 'tts') return endpointReady(c.tts)
  if (id === 'video') return endpointReady(c.video)
  if (id === 'autodl') {
    return Boolean(c.autodlToken?.trim()) &&
      c.videos.some((item) => item.provider === 'autodl' && item.apiKey?.trim() === c.autodlToken.trim())
  }
  if (id === 'zealman') return c.videos.some((item) => item.provider === 'zealman' && Boolean(item.baseUrl))
  return false
}
</script>

<template>
  <div class="settings">
    <header class="top">
      <button type="button" class="back" @click="goBack">返回</button>
      <div class="brand">
        <h1>{{ currentNav.label }}</h1>
        <span class="crumb">设置 / {{ currentNav.label }}</span>
      </div>
    </header>

    <div class="body">
      <nav class="side" aria-label="设置分区">
        <p class="group">AI 能力</p>
        <RouterLink
          v-for="item in nav.slice(0, 8)"
          :key="item.id"
          :to="`/settings/${item.id}`"
          replace
          active-class=""
          exact-active-class=""
          :class="{ on: section === item.id }"
        >
          <span class="lab">{{ item.label }}</span>
          <span
            v-if="item.id !== 'agent'"
            class="state"
            :class="{ ok: navReady(item.id) }"
          >{{ navReady(item.id) ? '已配置' : '待配置' }}</span>
        </RouterLink>
        <p class="group">应用</p>
        <RouterLink
          to="/settings/system"
          replace
          active-class=""
          exact-active-class=""
          :class="{ on: section === 'system' }"
        >
          <span class="lab">系统</span>
        </RouterLink>
      </nav>

      <main class="main">
        <p class="page-lead">
          {{ currentNav.lead }}
        </p>
        <section
          v-if="(section === 'llm' || section === 'agent') && !(section === 'agent' && assistantTargetsReady)"
          class="onboarding"
        >
          <div class="onboarding-head">
            <div>
              <b>第一次用？两步就能配好 AI</b>
              <p>先填语言模型（写剧本、聊天、理解需求都靠它），剩下的交给第 2 步的接入助手。</p>
            </div>
            <span v-if="assistantTargetsReady" class="onboarding-done">基础能力已就绪</span>
          </div>
          <div class="onboarding-steps">
            <button
              type="button"
              class="onboarding-step"
              :class="{ active: section === 'llm', done: llmReady }"
              @click="go('llm')"
            >
              <i>{{ llmReady ? '✓' : '1' }}</i>
              <span>
                <b>填语言模型</b>
                <small>填接口地址、API Key 和模型 ID，然后点保存</small>
              </span>
            </button>
            <div class="onboarding-arrow">→</div>
            <button
              type="button"
              class="onboarding-step"
              :class="{ active: section === 'agent', locked: !llmReady, done: assistantTargetsReady }"
              :disabled="!llmReady"
              @click="go('agent')"
            >
              <i>{{ assistantTargetsReady ? '✓' : '2' }}</i>
              <span>
                <b>让助手接管剩下的配置</b>
                <small>{{ llmReady ? '把厂商给的信息贴给它，自动配好其他模型' : '完成第 1 步后解锁' }}</small>
              </span>
            </button>
          </div>
        </section>

        <SetupAgent v-show="section === 'agent'" @open="go($event as SettingsSection)" />
        <AutodlSettings v-if="settings.diskReady && section === 'autodl'" />
        <ZealmanSettings v-if="settings.diskReady && section === 'zealman'" />
        <ComfySettings v-if="settings.diskReady && section === 'comfyui'" ref="comfySettings" />
        <StudioSettings
          v-if="settings.diskReady && section !== 'agent' && section !== 'zealman' && section !== 'autodl' && section !== 'system' && section !== 'comfyui'"
          :module="section"
        />
        <p v-else-if="!settings.diskReady && section !== 'agent' && section !== 'system'" class="loading">
          正在读取本机配置…
        </p>

        <div v-else-if="section === 'system'" class="sys">
          <section class="panel">
            <h2>外观</h2>
            <p class="card-desc">两套配色来自同一套设计。深色是深空控制台，浅色是冷白工作台。选中后全应用一起换。</p>
            <div class="theme-choices">
              <button type="button" :class="{ on: settings.config.theme !== 'light' }" @click="settings.update({ theme: 'dark' })">
                <strong>深色</strong>
                <span>深空底，青蓝强调</span>
              </button>
              <button type="button" :class="{ on: settings.config.theme === 'light' }" @click="settings.update({ theme: 'light' })">
                <strong>浅色</strong>
                <span>冷白底，同一套强调色</span>
              </button>
            </div>
          </section>
          <section class="panel">
            <h2>导演手册</h2>
            <p class="card-desc">
              导入一份 SKILL.md 或 README.md。之后拆分镜头、写画面提示词和视频提示词都按这份手册来。没有导入时仍用内置分镜导演手册。
            </p>
            <p v-if="directorSkill" class="path">{{ directorSkill.name }}<span v-if="directorSkill.filename"> · {{ directorSkill.filename }}</span></p>
            <p v-else class="muted">还没有导入。支持带前言的 SKILL，也支持普通 README。</p>
            <p v-if="directorSkill" class="muted small skill-preview">{{ directorPreview }}</p>
            <div class="acts">
              <button type="button" class="mini" :disabled="importingSkill" @click="importDirectorSkill">
                {{ importingSkill ? '正在读取…' : directorSkill ? '更换手册' : '导入手册' }}
              </button>
              <button v-if="isDesktop()" type="button" class="mini" :disabled="importingSkill" @click="importDirectorFolder">
                导入文件夹
              </button>
              <button v-if="directorSkill" type="button" class="link" @click="clearDirectorSkill">清除</button>
            </div>
          </section>

          <section v-if="isDesktop() && desktop().platform === 'win32'" class="panel">
            <h2>本机文件权限</h2>
            <p class="card-desc">
              选参考图、视频素材时走的是系统文件框。正常情况下不需要额外授权；如果被系统拦住了，点下面的按钮放行一次。
            </p>
            <p class="muted">
              放行后请把「剧流 Studio」和你放素材的文件夹加入安全中心的排除项；用 360 / 火绒的话，把它加到信任区。
            </p>
            <div class="acts">
              <button type="button" class="mini" :disabled="grantingAccess" @click="grantFileAccess">
                {{ grantingAccess ? '等待系统授权…' : '授权访问本机文件' }}
              </button>
              <button type="button" class="mini" @click="openWindowsSecurity">打开 Windows 安全中心</button>
            </div>
          </section>

          <section class="panel">
            <h2>剪辑引擎</h2>
            <p class="card-desc">
              素材拼接、转场、烧字幕和成片导出都靠它。首次用到时会自动下载约 30MB 的组件，也可以现在就加载。
            </p>
            <div class="engine-row">
              <div>
                <div class="engine-name">FFmpeg</div>
                <p class="muted small">状态：{{ ffmpegReady ? '可以开始剪辑' : '还没加载' }}</p>
              </div>
              <button
                v-if="!ffmpegReady"
                type="button"
                class="mini"
                :disabled="ffmpegLoading"
                @click="warmupFFmpeg"
              >
                {{ ffmpegLoading ? '加载中…' : '现在加载' }}
              </button>
              <button v-else type="button" class="link" @click="resetAndRetry">重置</button>
            </div>
            <details class="diag">
              <summary>检测结果（加载不出来时看这里）</summary>
              <div class="diag-row">
                <span>浏览器多线程模式<i>加载失败通常是这项没开启</i></span>
                <Tag :type="diag.crossOriginIsolated ? 'success' : 'error'" size="sm">{{ diag.crossOriginIsolated ? '已开启' : '未开启' }}</Tag>
              </div>
              <div class="diag-row">
                <span>共享内存<i>多线程依赖它</i></span>
                <Tag :type="diag.sharedArrayBuffer ? 'success' : 'error'" size="sm">{{ diag.sharedArrayBuffer ? '支持' : '不支持' }}</Tag>
              </div>
              <div class="diag-row">
                <span>本机组件<i>有它可以离线加载</i></span>
                <Tag :type="diag.localCore ? 'success' : 'warning'" size="sm">{{ diag.localCore ? '已有' : '没有，会从网络下载' }}</Tag>
              </div>
              <div class="diag-row">
                <span>CDN 线路一<i>jsDelivr</i></span>
                <Tag :type="diag.jsDelivrReachable ? 'success' : 'error'" size="sm">{{ diag.jsDelivrReachable ? '通畅' : '连不上' }}</Tag>
              </div>
              <div class="diag-row">
                <span>CDN 线路二<i>unpkg</i></span>
                <Tag :type="diag.unpkgReachable ? 'success' : 'error'" size="sm">{{ diag.unpkgReachable ? '通畅' : '连不上' }}</Tag>
              </div>
              <div class="diag-row">
                <span>国内镜像<i>npmmirror</i></span>
                <Tag :type="diag.npmmirrorReachable ? 'success' : 'error'" size="sm">{{ diag.npmmirrorReachable ? '通畅' : '连不上' }}</Tag>
              </div>
              <button type="button" class="link" @click="runDiagnostics">重新检测</button>
            </details>
          </section>

          <section class="panel">
            <h2>模型配置存在哪</h2>
            <p class="card-desc">
              你填的接口地址和密钥只存在这台电脑里，不会上传到任何服务器。想备份就去下面的复制这个文件夹。
            </p>
            <p v-if="settings.persistPath" class="path">{{ settings.persistPath }}</p>
            <p v-else class="muted">浏览器版保存在浏览器自己的本地存储中。</p>
          </section>

          <section class="panel">
            <h2>保存位置</h2>
            <p class="card-desc">
              项目文件、图片、视频、音频都存在下面这个文件夹。换位置会把现有资料一起搬过去，方便你放到大硬盘或网盘同步目录。
            </p>
            <p v-if="isDesktop()" class="path storage-path">{{ storageRoot || '正在读取…' }}</p>
            <p v-else class="muted">浏览器版由浏览器自己管理存储位置。</p>
            <div v-if="isDesktop()" class="acts storage-actions">
              <button type="button" class="mini" @click="openSettingsFolder">打开这个文件夹</button>
              <button
                type="button"
                class="mini"
                :disabled="changingStorageRoot"
                @click="chooseStorageFolder"
              >
                {{ changingStorageRoot ? '正在搬家…' : '换一个保存位置' }}
              </button>
            </div>
            <div class="storage-bar"><div class="storage-bar-fill" :style="{ width: storagePct + '%' }" /></div>
            <div class="storage-info">
              <span>{{ isDesktop() ? '保存目录已用' : '本应用数据' }} {{ formatSize(storage.usage) }}</span>
              <span v-if="storage.quota">{{ isDesktop() ? '可用共' : '浏览器配额' }} {{ formatSize(storage.quota) }}</span>
              <span v-else>—</span>
            </div>
            <div v-if="breakdown" class="ss breakdown">
              <div><b>{{ formatSize(breakdown.projects) }}</b><span>项目</span></div>
              <div><b>{{ formatSize(breakdown.library) }}</b><span>公共素材库</span></div>
              <div><b>{{ formatSize(breakdown.scripts) }}</b><span>剧本库</span></div>
              <div><b>{{ formatSize(breakdown.total) }}</b><span>合计</span></div>
            </div>
            <div class="ss">
              <div><b>{{ assetStats.image }}</b><span>图片</span></div>
              <div><b>{{ assetStats.video }}</b><span>视频</span></div>
              <div><b>{{ assetStats.audio }}</b><span>音频</span></div>
              <div><b>{{ assetStats.total }}</b><span>素材总数</span></div>
            </div>
            <div class="acts storage-refresh">
              <button type="button" class="mini" @click="refreshStorage">重新统计</button>
            </div>
          </section>

          <section class="panel cfgbak">
            <h2>AI 能力配置</h2>
            <p class="card-desc">
              语言模型、视觉、生图、配音、音乐、视频的地址与 Key，连同 ComfyUI、AutoDL、Zealman
              和创作偏好，可以打包成一个文件带走。换电脑或重装后导入即可继续用，不用一个个重填。
            </p>
            <div class="acts">
              <button type="button" class="mini" :disabled="configBusy" @click="exportAIConfig">
                导出配置备份
              </button>
              <button type="button" class="mini" :disabled="configBusy" @click="chooseAIConfigFile">
                从文件导入配置
              </button>
              <button type="button" class="danger" :disabled="configBusy" @click="resetAIConfigAll">
                恢复出厂接入
              </button>
            </div>
            <p class="cfgbak-tip">
              备份文件里含明文 Key，别传到公共网盘。项目、图片、视频不在这份备份里，走下面的「导出所有项目」。
            </p>

            <div v-if="pendingImport" class="cfg-pick">
              <div class="cfg-pick-head">
                <b>选择要导入的能力</b>
                <span>{{ importFileLabel }}</span>
              </div>
              <p class="cfg-pick-sum">
                文件里有：{{ describePending() || '没有可读的接入条目' }}
              </p>
              <div class="cfg-caps">
                <button
                  v-for="cap in CAPABILITIES"
                  :key="cap.id"
                  type="button"
                  class="cfg-cap"
                  :class="{ on: importCaps.includes(cap.id) }"
                  @click="toggleImportCap(cap.id)"
                >
                  <span class="cfg-cap-name">{{ cap.label }}</span>
                  <span class="cfg-cap-num">{{ importCapCount(cap.id) || '—' }}</span>
                </button>
              </div>
              <div class="acts">
                <button type="button" class="mini" :disabled="configBusy" @click="confirmImportAIConfig">
                  导入选中的 {{ importCaps.length }} 项
                </button>
                <button type="button" class="link" @click="cancelImportAIConfig">取消</button>
              </div>
            </div>
          </section>

          <section class="panel">
            <h2>备份与清理</h2>
            <p class="card-desc">
              导出会把所有项目打包成一个文件，拿到别的电脑上导入就能接着用；从文件导入支持多选，单个项目文件（含只带架构与提示词的版本）也能直接导进来。清空会删掉全部项目、公共素材库和剧本库，模型配置会保留。
            </p>
            <div class="acts">
              <button type="button" class="mini" @click="exportProjectData">导出所有项目</button>
              <button type="button" class="mini" @click="importProjectData">从文件导入</button>
              <button type="button" class="danger" :disabled="wiping" @click="clearAll">
                {{ wiping ? '正在清空…' : '清空所有数据' }}
              </button>
            </div>
          </section>

          <section class="panel">
            <h2>关于</h2>
            <div class="about-row"><span>版本</span><b>v{{ appVersion }}</b></div>
            <div class="about-row qq-group">
              <span><i>QQ</i> 官方交流群</span>
              <b>13892383</b>
            </div>
          </section>
        </div>
      </main>
    </div>
    <footer v-if="section !== 'system'" class="save-bar">
      <span>所有改动都保存在这台电脑上，换台机器不会同步。改完记得点保存。</span>
      <button type="button" class="save" :disabled="saving || !settings.diskReady" @click="saveSettings">
        {{ saving ? '保存中…' : '保存改动' }}
      </button>
    </footer>
  </div>
</template>

<style scoped>
.settings {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--nb-bg-0);
  color: var(--nb-t1);
}
.top {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 60px;
  padding: 0 20px;
  border-bottom: none;
  background: transparent;
  flex-shrink: 0;
}
.back {
  flex-shrink: 0;
  margin: 0;
  padding: 6px 12px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #9a9aa3;
  font-size: 12px;
  cursor: pointer;
}
.back:hover {
  color: #d4d4d8;
  background: #1c1c20;
}
.brand {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.brand h1 {
  margin: 0;
  font-size: 17px;
  font-weight: 680;
  letter-spacing: -0.015em;
}
.crumb {
  font-size: 11px;
  color: var(--color-text-4);
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
}
.side {
  width: 220px;
  flex-shrink: 0;
  border-right: none;
  background: transparent;
  padding: 8px 8px 14px 4px;
  overflow-y: auto;
}
.group {
  margin: 14px 10px 6px;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.12em;
  color: var(--color-text-4);
}
.group:first-child {
  margin-top: 0;
}
.side a {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 2px;
  padding: 8px 10px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #a3a3a8;
  font-size: 13px;
  text-align: left;
  text-decoration: none;
  transition: background 0.18s ease, color 0.18s ease;
}
.side a:hover {
  background: #1c1c20;
  color: #d4d4d8;
}
.side a.on {
  background: #26262b;
  color: #d4d4d8;
  font-weight: 600;
}
.state {
  flex-shrink: 0;
  padding: 2px 6px;
  border-radius: 3px;
  border: none;
  background: #222226;
  color: #8d8d93;
  font-size: 10px;
  font-weight: 500;
}
.state.ok {
  background: #24302a;
  color: #b7c9be;
}
.diag-row span i {
  display: block;
  font-style: normal;
  font-size: 10px;
  color: var(--color-text-4);
  margin-top: 1px;
}
.main {
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 22px 28px 40px;
}
.page-lead {
  max-width: 720px;
  margin: 0 0 18px;
  padding: 0;
  border: none;
  background: transparent;
  font-size: 12.5px;
  line-height: 1.65;
  color: #8d8d93;
}
.onboarding {
  max-width: 900px;
  margin: 0 0 16px;
  padding: 14px 16px;
  border: none;
  border-radius: 4px;
  background: #18181b;
}
.onboarding-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}
.onboarding-head > div > b { font-size: 15px; color: var(--color-text-1); }
.onboarding-head p { margin: 4px 0 0; color: var(--color-text-3); font-size: 12px; }
.onboarding-done { flex-shrink: 0; color: #b7c9be; font-size: 12px; }
.onboarding-steps {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: stretch;
  gap: 10px;
}
.onboarding-step {
  display: flex;
  align-items: center;
  gap: 11px;
  margin: 0;
  padding: 13px 14px;
  text-align: left;
  border: none;
  border-radius: 4px;
  background: #1c1c1f;
  color: #b7b7bc;
  cursor: pointer;
  transition: background 0.18s ease;
}
.onboarding-step.active { background: #26262b; }
.onboarding-step.done i { background: #24302a; color: #b7c9be; }
.onboarding-step.locked { opacity: 0.5; cursor: not-allowed; }
.onboarding-step i {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  border-radius: 4px;
  background: #2a2a2e;
  color: #c8c8cc;
  font-style: normal;
  font-weight: 700;
}
.onboarding-step span { display: flex; min-width: 0; flex-direction: column; gap: 3px; }
.onboarding-step b { font-size: 13px; color: var(--color-text-1); }
.onboarding-step small { color: var(--color-text-4); line-height: 1.4; }
.onboarding-arrow { align-self: center; color: var(--color-text-4); }
@media (max-width: 760px) {
  .onboarding-steps { grid-template-columns: 1fr; }
  .onboarding-arrow { display: none; }
}
.loading {
  margin: 12px 0;
  font-size: 13px;
  color: var(--color-text-4);
}
.save-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 13px 20px;
  border-top: none;
  background: #161618;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
.save-bar span {
  font-size: 12px;
  color: var(--color-text-4);
}
.save {
  margin: 0;
  padding: 8px 16px;
  border: none;
  border-radius: 4px;
  background: #3a3a40;
  color: #e4e4e7;
  font-size: 12.5px;
  font-weight: 650;
  cursor: pointer;
  transition: background 0.18s ease;
}
.save:hover:not(:disabled) {
  background: #48484f;
}
.save:disabled {
  opacity: 0.5;
  cursor: default;
}
.sys {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 14px;
  max-width: 940px;
}
.panel {
  padding: 16px;
  border: 1px solid var(--nb-line-2);
  border-radius: 10px;
  background: var(--nb-bg-2);
  color: var(--nb-t1);
}
.theme-choices {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.theme-choices button {
  display: grid;
  gap: 4px;
  padding: 12px;
  border: 1px solid var(--nb-line-2);
  border-radius: 10px;
  background: var(--nb-bg-3);
  color: var(--nb-t2);
  text-align: left;
  cursor: pointer;
}
.theme-choices button strong {
  color: var(--nb-t1);
  font-size: 13px;
}
.theme-choices button span {
  color: var(--nb-t3);
  font-size: 11px;
}
.theme-choices button.on {
  border-color: var(--nb-line-accent);
  background: var(--nb-accent-soft);
}
.panel h2 {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 680;
  letter-spacing: -0.01em;
}
.card-desc,
.muted {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--color-text-3);
  line-height: 1.6;
}
.muted.small {
  margin: 3px 0 0;
  font-size: 11px;
}
.skill-preview {
  white-space: pre-wrap;
  max-height: 4.8em;
  overflow: hidden;
}
.engine-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: none;
  border-radius: 4px;
  background: #141416;
  margin-bottom: 10px;
}
.engine-name {
  font-size: 13px;
  font-weight: 620;
}
.mini,
.danger,
.link {
  margin: 0;
  padding: 7px 12px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease;
}
.mini {
  border: none;
  background: #26262b;
  color: #d0d0d4;
}
.mini:hover:not(:disabled) {
  background: #323238;
}
.mini:disabled {
  opacity: 0.5;
  cursor: default;
}
.link {
  color: var(--color-accent);
  background: transparent;
}
.danger {
  border: none;
  background: transparent;
  color: #c4a0a0;
}
.danger:hover {
  background: #2a2222;
}
.diag {
  margin-top: 10px;
  font-size: 12px;
}
.diag summary {
  cursor: pointer;
  padding: 6px 0;
  color: var(--color-text-3);
  font-size: 11.5px;
}
.diag-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 0;
  border-bottom: none;
  color: var(--color-text-2);
  font-size: 12px;
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.storage-bar {
  height: 6px;
  background: var(--color-bg-2);
  border-radius: 99px;
  overflow: hidden;
  margin: 14px 0 6px;
}
.storage-bar-fill {
  height: 100%;
  background: #5a5a62;
}
.path {
  margin: 0 0 12px;
  padding: 9px 11px;
  font-size: 11px;
  line-height: 1.5;
  word-break: break-all;
  color: var(--color-text-2);
  background: #141416;
  border: none;
  border-radius: 4px;
}
.storage-info {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--color-text-4);
  margin-bottom: 12px;
}
.ss {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
.ss div {
  text-align: center;
  padding: 10px 6px;
  border: none;
  border-radius: 4px;
  background: #141416;
}
.ss b {
  display: block;
  font-size: 17px;
  font-weight: 680;
}
.ss span {
  font-size: 11px;
  color: var(--color-text-4);
}
.storage-refresh {
  margin-top: 12px;
}
.ss.breakdown {
  margin-bottom: 8px;
}
.cfgbak-tip {
  margin: 10px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--color-text-4);
}
.cfg-pick {
  margin-top: 14px;
  padding: 12px;
  border-radius: 4px;
  background: #141416;
}
.cfg-pick-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  margin-bottom: 6px;
}
.cfg-pick-head span {
  font-size: 11px;
  color: var(--color-text-4);
}
.cfg-pick-sum {
  margin: 0 0 10px;
  font-size: 11.5px;
  color: var(--color-text-3);
}
.cfg-caps {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  margin-bottom: 12px;
}
.cfg-cap {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid #26262b;
  border-radius: 4px;
  background: transparent;
  color: var(--color-text-3);
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.cfg-cap.on {
  border-color: #3a3a42;
  background: #1e1e22;
  color: var(--color-text-1);
}
.cfg-cap-name {
  font-weight: 550;
}
.cfg-cap-num {
  font-size: 11px;
  color: var(--color-text-4);
}
.about-row {
  display: flex;
  justify-content: space-between;
  padding: 8px 0;
  border-bottom: none;
  font-size: 12px;
  color: var(--color-text-3);
}
.about-row:last-child {
  border-bottom: none;
}
.about-row b {
  color: var(--color-text-1);
  font-weight: 600;
}
.about-row.qq-group {
  align-items: center;
  margin-top: 10px;
  padding: 12px 14px;
  border: none;
  border-radius: 4px;
  background: #1c1c1f;
  box-shadow: none;
}
.qq-group span {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #b7b7bc;
  font-weight: 600;
}
.qq-group span i {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  background: #2a2a2e;
  color: #d0d0d4;
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
  letter-spacing: -0.3px;
  box-shadow: none;
}
.about-row.qq-group b {
  color: #d4d4d8;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 1.5px;
  text-shadow: none;
}
.settings :deep(input),
.settings :deep(select),
.settings :deep(textarea) {
  border-color: transparent;
  border-radius: 4px;
  color: var(--color-text-1);
  outline: 1px solid transparent;
  outline-offset: -1px;
  transition: outline-color 0.2s ease, background-color 0.2s ease;
}
.settings :deep(input:focus),
.settings :deep(select:focus),
.settings :deep(textarea:focus) {
  border-color: transparent;
  outline-color: rgba(255, 255, 255, 0.12);
}
.settings :deep(button),
.settings :deep(.panel),
.settings :deep(article) {
  border-radius: 4px;
}
.settings :deep(.panel),
.settings :deep(article) {
  border-color: transparent;
}

/* LUMEN: 浅色模式下把硬编码的深色块改为浅色，避免深字压深底看不清 */
:root[data-theme='light'] .back:hover { background: var(--nb-fill-2); color: var(--nb-t1); }
:root[data-theme='light'] .side a:hover { background: var(--nb-fill-2); color: var(--nb-t1); }
:root[data-theme='light'] .side a.on { background: var(--nb-fill-3); color: var(--nb-t1); }
:root[data-theme='light'] .state { background: var(--nb-fill-2); color: var(--nb-t2); }
:root[data-theme='light'] .state.ok { background: var(--nb-success-soft); color: var(--nb-success); }
:root[data-theme='light'] .onboarding { background: var(--nb-bg-1); }
:root[data-theme='light'] .onboarding-head { background: var(--nb-bg-2); color: var(--nb-t2); }
:root[data-theme='light'] .onboarding-step { background: var(--nb-fill-2); color: var(--nb-t2); }
:root[data-theme='light'] .onboarding-step:hover:not(:disabled) { background: var(--nb-fill-3); color: var(--nb-t1); }
:root[data-theme='light'] .onboarding-step.active { background: var(--nb-fill-2); }
:root[data-theme='light'] .onboarding-step.done i { background: var(--nb-success-soft); color: var(--nb-success); }
:root[data-theme='light'] .onboarding-step i { background: var(--nb-fill-3); color: var(--nb-t1); }
:root[data-theme='light'] .save-bar { background: var(--nb-bg-1); }
:root[data-theme='light'] .engine-name { background: var(--nb-bg-2); }
:root[data-theme='light'] .mini { background: var(--nb-fill-3); color: var(--nb-t1); }
:root[data-theme='light'] .danger:hover { background: var(--nb-danger-soft); }
:root[data-theme='light'] .diag { background: var(--nb-bg-2); }
:root[data-theme='light'] .cfg-pick { background: var(--nb-bg-2); }
:root[data-theme='light'] .cfg-cap { border-color: var(--nb-line, #e4e4e8); color: var(--nb-t2); }
:root[data-theme='light'] .cfg-cap.on { border-color: var(--nb-t3, #b8b8c0); background: var(--nb-fill-2); color: var(--nb-t1); }
:root[data-theme='light'] .ss { background: var(--nb-bg-2); }
:root[data-theme='light'] .card { background: var(--nb-bg-2); }
:root[data-theme='light'] .path { background: var(--nb-bg-2); color: var(--nb-t2); }
:root[data-theme='light'] .engine-row { background: var(--nb-fill-2); color: var(--nb-t2); }
:root[data-theme='light'] .ss div { background: var(--nb-fill-2); color: var(--nb-t2); }
:root[data-theme='light'] .ss b { color: var(--nb-t1); }
:root[data-theme='light'] .mini:hover:not(:disabled) { background: var(--nb-fill-2); }
:root[data-theme='light'] .about-row.qq-group { background: var(--nb-fill-2); }
:root[data-theme='light'] .qq-group span { background: transparent; color: var(--nb-t2); }
:root[data-theme='light'] .qq-group span i { background: var(--nb-fill-3); color: var(--nb-t1); }
:root[data-theme='light'] .about-row.qq-group b { color: var(--nb-t1); text-shadow: none; }
:root[data-theme='light'] .settings :deep(input),
:root[data-theme='light'] .settings :deep(select),
:root[data-theme='light'] .settings :deep(textarea) { color: var(--nb-t1); }
:root[data-theme='light'] .settings :deep(input:focus),
:root[data-theme='light'] .settings :deep(select:focus),
:root[data-theme='light'] .settings :deep(textarea:focus) { outline-color: rgba(15, 26, 41, 0.14); }
</style>
