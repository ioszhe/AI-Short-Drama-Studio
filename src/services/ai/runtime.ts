/**
 * 运行时 AI 配置：设置页保存值优先，缺省回落到 .env
 */

import { useSettingsStore } from '@/stores'
import { isAutodlHost, normalizeStoredVideoEndpoint } from './adapters'
import { envDefaults, migrateVideoBaseUrl, migrateVideoWorkflowId } from './env'
import { zealmanWorkflowById } from './zealman'
import type { AIMode } from '@/stores/settings'
import type { VideoPromptStyle } from '@/utils/shotPrompt'

function pick() {
  try {
    return useSettingsStore().config
  } catch {
    return null
  }
}

export function getAIMode(): AIMode {
  return 'real'
}

export function getLlmConfig() {
  const d = envDefaults().llm
  const s = pick()?.llm
  return {
    baseUrl: (s?.baseUrl || d.baseUrl).replace(/\/+$/, ''),
    apiKey: s?.apiKey || d.apiKey,
    model: s?.model || d.model,
    adapter: s?.adapter,
    provider: s?.provider
  }
}

/** 设置里打开了视觉开关，并且当前视觉接入填了地址、密钥和模型。 */
export function visionCallsEnabled(): boolean {
  const config = pick()
  const vision = config?.vision
  return Boolean(config?.visionEnabled && vision?.baseUrl?.trim() && vision.apiKey?.trim() && vision.model?.trim())
}

export function getVisionConfig() {
  const d = envDefaults().vision
  const s = pick()?.vision
  const selectedModel = s?.model || d.model
  return {
    baseUrl: (s?.baseUrl || d.baseUrl).replace(/\/+$/, ''),
    apiKey: s?.apiKey || d.apiKey,
    // 旧视觉配置自动迁移到项目指定的 Qwen3-VL。
    model: /^(qwen3\.7|qwen-vl-)/i.test(selectedModel) ? 'qwen3-vl-plus' : selectedModel,
    adapter: s?.adapter,
    provider: s?.provider
  }
}

export function getImageConfig() {
  const d = envDefaults().image
  const s = pick()?.image
  return {
    baseUrl: (s?.baseUrl || d.baseUrl).replace(/\/+$/, ''),
    apiKey: s?.apiKey || d.apiKey,
    model: s?.model || d.model,
    adapter: s?.adapter,
    provider: s?.provider,
    options: s?.options
  }
}

export function getTtsConfig() {
  const d = envDefaults().tts
  const s = pick()?.tts
  return {
    baseUrl: (s?.baseUrl || d.baseUrl).replace(/\/+$/, ''),
    apiKey: s?.apiKey || d.apiKey,
    model: s?.model || d.model,
    voice: s?.voice || d.voice
  }
}

export function getVideoPromptStyle(): VideoPromptStyle {
  return pick()?.video?.promptStyle === 'formatted' ? 'formatted' : 'scene-narrative'
}

/** 内置 H3 要用 AutoDL 令牌。当前项若是 Zealman，不能拿来冒充 AutoDL。 */
export function autodlVideoProfileId(): string | undefined {
  const settings = pick()
  const list = (settings?.videos || []).filter((profile) => {
    const normalized = normalizeStoredVideoEndpoint(profile)
    if (normalized.provider === 'zealman') return false
    if (normalized.adapter?.type === 'zealman-workflow' && zealmanWorkflowById(normalized.workflowId || '')) return false
    return normalized.provider === 'autodl' || isAutodlHost(normalized.baseUrl || '')
  })
  const active = list.find((profile) => profile.id === settings?.activeVideoId)
  return (active || list[0])?.id
}

function isAutodlVideoProfile(profile: { provider?: string; baseUrl?: string }): boolean {
  return profile.provider === 'autodl' || isAutodlHost(profile.baseUrl || '')
}

/** 非 AutoDL 接入如果存进了 AutoDL 令牌，生成时丢掉，不拿去请求别的供应商。 */
function videoKeyForProfile(
  profile: { id?: string; provider?: string; baseUrl?: string; apiKey?: string } | undefined,
  envKey: string
): string {
  const key = String(profile?.apiKey || '').trim()
  if (!profile) return envKey
  if (isAutodlVideoProfile(profile)) return key || envKey
  const settings = pick()
  const stolen = (settings?.videos || []).some((item) => {
    if (item.id === profile.id) return false
    return isAutodlVideoProfile(item) && String(item.apiKey || '').trim() === key && Boolean(key)
  })
  return stolen ? '' : key
}

export function getVideoConfig(profileId?: string) {
  const d = envDefaults().video
  const settings = pick()
  if (profileId && settings && !settings.videos?.some((profile) => profile.id === profileId)) {
    throw new Error('此节点原来选用的视频接入已删除，请重新选择模型或工作流。')
  }
  let s = profileId
    ? settings?.videos?.find((profile) => profile.id === profileId) || settings?.video
    : settings?.video
  if (s) s = normalizeStoredVideoEndpoint(s)
  // 只有这条接入本身就是 Zealman，且工作流 id 也是内置 U 系列时，才允许把误填的 autodl.art 换回镜像地址。
  // 不能因为残留 adapter 就把用户选中的 AutoDL 整份换成 SeetaCloud。
  if (
    s?.provider === 'zealman' &&
    s.adapter?.type === 'zealman-workflow' &&
    zealmanWorkflowById(s.workflowId || '') &&
    isAutodlHost(s.baseUrl || '')
  ) {
    const videos = (settings?.videos || []).map((profile) => normalizeStoredVideoEndpoint(profile))
    s = videos.find(
      (profile) =>
        profile.provider === 'zealman' &&
        profile.workflowId === s?.workflowId &&
        !isAutodlHost(profile.baseUrl || '')
    ) || videos.find(
      (profile) =>
        profile.provider === 'zealman' &&
        Boolean(zealmanWorkflowById(profile.workflowId || '')) &&
        !isAutodlHost(profile.baseUrl || '')
    ) || s
  }
  const nativeComfy = s?.adapter?.type === 'comfyui-prompt'
  const comfyBaseUrl = (s?.baseUrl || '').trim().replace(/\/+$/, '')
  if (nativeComfy && (!comfyBaseUrl || isAutodlHost(comfyBaseUrl))) {
    throw new Error('原生 ComfyUI 工作流没有有效的服务器地址。请在「ComfyUI 接入」中重新填写该工作流的 Base URL；不会回退到 AutoDL。')
  }
  return {
    baseUrl: nativeComfy ? comfyBaseUrl : migrateVideoBaseUrl(s?.baseUrl || d.baseUrl),
    apiKey: nativeComfy ? videoKeyForProfile(s, '') : videoKeyForProfile(s, d.apiKey),
    workflowId: nativeComfy ? (s?.workflowId || 'comfyui-local') : migrateVideoWorkflowId(s?.workflowId || d.workflowId),
    promptStyle: getVideoPromptStyle(),
    adapter: s?.adapter,
    provider: s?.provider,
    options: s?.options,
    name: s && 'name' in s ? String((s as { name?: string }).name || '') : '',
    zealmanBaseUrl: settings?.zealmanBaseUrl || ''
  }
}

export function getMusicConfig() {
  const d = envDefaults().music
  const s = pick()?.music
  return {
    baseUrl: (s?.baseUrl || d.baseUrl).replace(/\/+$/, ''),
    apiKey: s?.apiKey || d.apiKey,
    model: s?.model || d.model
  }
}

export function getRemakeVisionModel() {
  return envDefaults().remakeVisionModel || 'qwen-vl-max'
}

export function getRemakeImageModel() {
  return envDefaults().remakeImageModel || 'gpt-image-1'
}

/** 出图模型：设置页当前选中的；没配时复刻项目回落到 GPT Image */
export function imageModelForProject(pipelineMode?: string) {
  const selected = pick()?.image?.model?.trim()
  if (selected) return selected
  return pipelineMode === 'remake' ? getRemakeImageModel() : undefined
}

/**
 * 按参考图数量自动选择 H3 生图档位。
 * 仅当当前激活的图片接入属于 r2i 系列（原版 svc_mwuh7ce2_htup 或 1~7 档）时生效，
 * 其它接入原样返回。0 张 → 文生图(t2i)档；1~7 张 → svc_h3_r2i_{n}img。
 */
export function getAutoImageConfig(refCount: number, modelOverride?: string) {
  const base = getImageConfig()
  const settings = pick()
  const activeId = settings?.activeImageId
  if (!activeId) return base
  const isR2i = activeId === 'svc_mwuh7ce2_htup' || /^svc_h3_r2i_\dimg$/.test(activeId)
  if (!isR2i) return base
  const toConfig = (profile: any) => ({
    baseUrl: (profile.baseUrl || '').trim().replace(/\/+$/, '') || base.baseUrl,
    apiKey: profile.apiKey || base.apiKey,
    model: modelOverride?.trim() || profile.model || base.model,
    adapter: profile.adapter || base.adapter,
    provider: profile.provider || base.provider,
    options: profile.options || base.options
  })
  // 没有参考图 → 文生图档，避免用空图槽的 r2i_1img 白占资源
  if (!refCount || refCount <= 0) {
    const t2i: any =
      settings?.images?.find((p: any) => p?.id === 'svc_mwudvmux_eyrp') ||
      settings?.images?.find((p: any) => /t2i|文生图/i.test(`${p?.id || ''} ${p?.name || ''}`))
    return t2i ? toConfig(t2i) : base
  }
  const n = Math.min(7, Math.max(1, refCount))
  const targetId = `svc_h3_r2i_${n}img`
  const profile: any = settings?.images?.find((p: any) => p?.id === targetId)
  if (!profile) return base
  return toConfig(profile)
}

/**
 * 按参考图数量自动选择 H3 r2v 生视频档位，返回对应 profile id。
 * 仅当当前视频接入属于 r2v 系列（原版 vid_mwugcz70_xuwh 或 1~7 档）时生效，
 * 其它接入原样返回当前 id。参考图数 clamp 到 1~7，映射到 vid_h3_r2v_{n}img。
 */
export function getAutoVideoProfileId(refCount: number, currentId?: string): string | undefined {
  const settings = pick()
  // 未锁定接入时，按默认激活的视频接入判断是否属于 r2v 系列
  const effectiveId = currentId || settings?.activeVideoId
  if (!effectiveId) return currentId
  const isR2v = effectiveId === 'vid_mwugcz70_xuwh' || /^vid_h3_r2v_\dimg$/.test(effectiveId)
  if (!isR2v) return currentId
  // 没有参考图（含首图）→ 文生视频(t2v)档
  if (!refCount || refCount <= 0) {
    const t2v: any =
      settings?.videos?.find((p: any) => p?.id === 'vid_mwufyl59_49fa') ||
      settings?.videos?.find((p: any) => /t2v|文生视频/i.test(`${p?.id || ''} ${p?.name || ''}`))
    return t2v?.id || currentId
  }
  const n = Math.min(7, Math.max(1, refCount))
  const targetId = `vid_h3_r2v_${n}img`
  return settings?.videos?.some((p: any) => p?.id === targetId) ? targetId : currentId
}
