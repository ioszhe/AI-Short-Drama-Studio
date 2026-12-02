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

/** 能接受思考等级档位的模型名：推理模型发 reasoning_effort，Qwen3 系发 chat_template_kwargs。
 *  其它（如小参数/非推理模型）一律按 default 处理，请求里一个档位参数都不带。 */
const REASONING_MODEL_RE = /think|reason|r1|o1|o3|o4|qwq|qwen3|glm-?[45]|deepseek|hui|heretic|gpt-5|kimi-k2/i

export function modelSupportsReasoningEffort(model: string): boolean {
  return REASONING_MODEL_RE.test(model || '')
}

export function getLlmConfig() {
  const d = envDefaults().llm
  const s = pick()?.llm
  return {
    baseUrl: (s?.baseUrl || d.baseUrl).replace(/\/+$/, ''),
    apiKey: s?.apiKey || d.apiKey,
    model: s?.model || d.model,
    adapter: s?.adapter,
    provider: s?.provider,
    reasoningEffort: s?.reasoningEffort,
  }
}

/** 实际生效的思考等级：模型不认档位参数时按 default（一个参数都不传），
 *  免得非推理模型/老中继收到 reasoning_effort 直接回 {"error":"Unsupported param ... none"} 整次请求失败。 */
export function getEffectiveReasoningEffort(): 'default' | 'off' | 'low' | 'high' | 'max' {
  const s = pick()?.llm
  const v = s?.reasoningEffort
  if (v !== 'off' && v !== 'low' && v !== 'high' && v !== 'max') return 'default'
  const model = s?.model || envDefaults().llm.model
  return modelSupportsReasoningEffort(model) ? v : 'default'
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

type H3ProfileKind = 't2i' | 'i2i' | 'r2i' | 't2v' | 'i2v' | 'r2v'

/** 判断一个接入档位是否属于 H3 文生/单图参考生/多图参考生族。 */
function h3ProfileKind(profile: any, media: 'image' | 'video'): H3ProfileKind | undefined {
  if (!profile) return undefined
  const id = String(profile.id || '')
  const name = String(profile.name || '')
  if (media === 'image') {
    if (id === 'svc_mwudvmux_eyrp' || /t2i|文生图/i.test(`${id} ${name}`)) return 't2i'
    if (id === 'svc_mwuh7ce2_htup' || /^svc_h3_r2i_\dimg$/.test(id) || /r2i|\d+张参考/i.test(name)) return 'r2i'
    if (id === 'svc_mwufowuv_nl5e' || /i2i/i.test(`${id} ${name}`)) return 'i2i'
  } else {
    if (id === 'vid_mwufyl59_49fa' || /t2v|文生视频/i.test(`${id} ${name}`)) return 't2v'
    if (id === 'vid_mwugcz70_xuwh' || /^vid_h3_r2v_\dimg$/.test(id) || /r2v|\d+张参考/i.test(name)) return 'r2v'
    if (id === 'vid_mwufx033_q2jl' || /i2v/i.test(`${id} ${name}`)) return 'i2v'
  }
  return undefined
}

/**
 * 按参考图数量自动选择 H3 生图档位。仅 H3 t2i/i2i/r2i 族生效，其它接入原样返回。
 * 0 张 → t2i；1 张且当前是 t2i → i2i（当前已是参考生档则保持）；≥2 张 → svc_h3_r2i_{n}img（n≤7）。
 */
export function getAutoImageConfig(refCount: number, modelOverride?: string) {
  const base = getImageConfig()
  const settings = pick()
  const activeId = settings?.activeImageId
  if (!activeId) return base
  const activeProfile: any = (settings?.images || []).find((p: any) => p?.id === activeId)
  const kind = h3ProfileKind(activeProfile || { id: activeId }, 'image')
  if (!kind) return base
  const toConfig = (profile: any) => ({
    baseUrl: (profile.baseUrl || '').trim().replace(/\/+$/, '') || base.baseUrl,
    apiKey: profile.apiKey || base.apiKey,
    model: modelOverride?.trim() || profile.model || base.model,
    adapter: profile.adapter || base.adapter,
    provider: profile.provider || base.provider,
    options: profile.options || base.options
  })
  const findByName = (re: RegExp): any =>
    (settings?.images || []).find((p: any) => re.test(`${p?.id || ''} ${p?.name || ''}`))
  const byId = (id: string): any => (settings?.images || []).find((p: any) => p?.id === id)
  // 0 张：无条件文生图档
  if (!refCount || refCount <= 0) {
    const t2i = byId('svc_mwudvmux_eyrp') || findByName(/t2i|文生图/i)
    return t2i ? toConfig(t2i) : base
  }
  // 1 张且当前选的是 i2i 图生档：保持 i2i 图生，不走参考生。
  // 其余有参考图的情况（含选 t2i/r2i 时的 1 张、以及 >1 张）都落到下面按数量精确匹配的参考生档。
  if (refCount === 1 && kind === 'i2i') {
    const i2i = byId('svc_mwufowuv_nl5e') || findByName(/i2i/i)
    return i2i ? toConfig(i2i) : base
  }
  const n = Math.min(7, refCount)
  const imageSlotCount = (p: any) =>
    ((p?.adapter?.inputMap?.bindings || []) as any[]).filter((b) => b?.role === 'image').length
  // 优先按 image 槽位数精确匹配：用户自定义 ID 的 r2i 档（如 svc_mx21xxx /
  // “H3图生图·n张参考”）对不上硬编码的 svc_h3_r2i_{n}img，靠槽位数才能选中精确档；
  // 官方固定 ID 的档位槽位数也正好等于 n，同样命中。
  const all: any[] = settings?.images || []
  const exact = byId(`svc_h3_r2i_${n}img`) // 官方固定 ID 的最高优先
    || all.find((p: any) => h3ProfileKind(p, 'image') === 'r2i' && imageSlotCount(p) === n && /\d+张参考/.test(`${p?.name || ''}`))
    || all.find((p: any) => h3ProfileKind(p, 'image') === 'r2i' && imageSlotCount(p) === n)
    || all.find((p: any) => imageSlotCount(p) === n)
  return exact ? toConfig(exact) : base
}

/**
 * 按参考图数量自动选择 H3 生视频档位 id。仅 H3 t2v/i2v/r2v 族生效，其它接入返回 currentId。
 * 0 张 → t2v；1 张且当前是 t2v → i2v（当前已是参考生档则保持）；≥2 张 → vid_h3_r2v_{n}img（n≤7）。
 */
export function getAutoVideoProfileId(refCount: number, currentId?: string): string | undefined {
  const settings = pick()
  // 未锁定接入时，按默认激活的视频接入判断
  const effectiveId = currentId || settings?.activeVideoId
  if (!effectiveId) return currentId
  const activeProfile: any = (settings?.videos || []).find((p: any) => p?.id === effectiveId)
  const kind = h3ProfileKind(activeProfile || { id: effectiveId }, 'video')
  if (!kind) return currentId
  const findByName = (re: RegExp): any =>
    (settings?.videos || []).find((p: any) => re.test(`${p?.id || ''} ${p?.name || ''}`))
  const byId = (id: string): any => (settings?.videos || []).find((p: any) => p?.id === id)
  // 0 张（含首图）：无条件文生视频档
  if (!refCount || refCount <= 0) {
    const t2v = byId('vid_mwufyl59_49fa') || findByName(/t2v|文生视频/i)
    return t2v?.id || currentId
  }
  // 1 张且当前选的是 i2v 图生视频档：保持 i2v 图生，不走参考生。
  // 其余有参考图的情况（含选 t2v/r2v 时的 1 张、以及 >1 张）都落到下面按数量精确匹配的参考生档。
  if (refCount === 1 && kind === 'i2v') {
    const i2v = byId('vid_mwufx033_q2jl') || findByName(/i2v/i)
    return i2v?.id || currentId
  }
  const n = Math.min(7, refCount)
  const imageSlotCount = (p: any) =>
    ((p?.adapter?.inputMap?.bindings || []) as any[]).filter((b) => b?.role === 'image').length
  // 与生图同理：用户自定义 ID 的 r2v 档对不上硬编码的 vid_h3_r2v_{n}img，
  // 必须按 image 槽位数精确匹配到“n 张参考”档；否则会回落到当前 h3-r2v
  // 通用档（7 槽但无 length 时长绑定），被 comfyui 判为“未找到明确的时长入口”。
  const all: any[] = settings?.videos || []
  const exact = byId(`vid_h3_r2v_${n}img`)
    || all.find((p: any) => h3ProfileKind(p, 'video') === 'r2v' && imageSlotCount(p) === n && /\d+张参考/.test(`${p?.name || ''}`))
    || all.find((p: any) => h3ProfileKind(p, 'video') === 'r2v' && imageSlotCount(p) === n)
    || all.find((p: any) => imageSlotCount(p) === n)
  return exact?.id || currentId
}

/**
 * 0 张参考图时应落到的文生视频(t2v)档 id，供 generateVideo 的缺图校验放行纯文生视频。
 * H3 t2v/i2v/r2v 族均放行；其它接入（Zealman/AutoDL/apimart 专档等）返回 undefined。
 */
export function getT2vVideoProfileId(currentId?: string): string | undefined {
  const settings = pick()
  const effectiveId = currentId || settings?.activeVideoId
  if (!effectiveId) return undefined
  const activeProfile: any = (settings?.videos || []).find((p: any) => p?.id === effectiveId)
  const kind = h3ProfileKind(activeProfile || { id: effectiveId }, 'video')
  if (!kind) return undefined
  const isT2v = (p: any) => /t2v|文生视频/i.test(`${p?.id || ''} ${p?.name || ''}`)
  const t2v: any =
    (settings?.videos || []).find((p: any) => p?.id === 'vid_mwufyl59_49fa') ||
    (settings?.videos || []).find((p: any) => isT2v(p))
  return t2v?.id
}
