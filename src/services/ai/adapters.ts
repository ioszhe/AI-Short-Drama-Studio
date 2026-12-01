/**
 * 自定义接入适配器：OpenAI 兼容 / 自定义 HTTP / ComfyUI（AutoDL 风格 + 原生 /prompt）
 * 配置写在 settings 的 adapter 字段，运行时按 type 分流。
 */

import { desktop, isDesktop } from '@/services/desktop'
import {
  applyComfyInputs,
  COMFY_ROLE_LABEL,
  guessInputMap,
  fitComfyReferenceImages,
  isMediaRole,
  missingRoles,
  sanitizeInputMap,
  validateInputMap,
  type ComfyInputMap,
  type ComfyInjectValues,
  type ComfyInputRole
} from './comfyInputMap'
import { zealmanWorkflowById } from './zealman'
import { providerVideoResolution } from './modelOptions'

function timeoutSignal(ms: number): AbortSignal {
  const c = new AbortController()
  setTimeout(() => c.abort(), ms)
  return c.signal
}


export type AdapterType =
  | 'openai-compatible'
  | 'openai-images'
  | 'http-custom'
  | 'comfyui-workflow'
  | 'zealman-workflow'
  | 'comfyui-prompt'

export interface AdapterConfig {
  /** 适配器类型；缺省时按 provider / URL 推断 */
  type?: AdapterType
  /** 相对 baseUrl 的请求路径，如 /images/generations 或 /prompt */
  path?: string
  /** 轮询路径模板，可用 {id}，如 /history/{id} */
  pollPath?: string
  /** pollPath 别名（设置页 / 文档常用） */
  pollUrl?: string
  /** 从提交响应取任务 id 的路径，如 data.id */
  taskIdJsonPath?: string
  /** 轮询响应里取状态或中间结果的路径 */
  pollJsonPath?: string
  /** 从 JSON 取结果 URL 的点分路径，如 data.0.url */
  resultJsonPath?: string
  /** 鉴权头名，默认 Authorization */
  authHeader?: string
  /** 鉴权前缀，默认 Bearer （Comfy/AutoDL 可设为空串表示原样） */
  authPrefix?: string
  /** ComfyUI 工作流 JSON 字符串（API Format） */
  workflowTemplate?: string
  /**
   * 工作流输入映射：哪个节点的哪个字段接提示词 / 参考图 / 参数。
   * 由助手读懂工作流后产出并随接入保存；生成时按它确定性注入。
   */
  inputMap?: ComfyInputMap
  /** 额外请求头 */
  headers?: Record<string, string>
}

export type EndpointLike = {
  baseUrl?: string
  apiKey?: string
  model?: string
  workflowId?: string
  provider?: string
  adapter?: AdapterConfig
}

function trimSlash(url: string) {
  return (url || '').replace(/\/+$/, '')
}

export function isAutodlHost(url: string): boolean {
  const raw = (url || '').trim()
  // /__proxy/autodl/ 相对地址（两端通用配置）视为 AutoDL 网关
  if (/^\/__proxy\/autodl(\/|$)/i.test(raw)) return true
  try {
    const host = new URL(raw).hostname.toLowerCase()
    return host === 'autodl.art' || host.endsWith('.autodl.art')
  } catch {
    return /autodl\.art/i.test(raw)
  }
}

export function isApimartHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return (
      host === 'apimart.ai' ||
      host.endsWith('.apimart.ai') ||
      host === 'aiuxu.com' ||
      host.endsWith('.aiuxu.com') ||
      host === 'aishuch.com' ||
      host.endsWith('.aishuch.com')
    )
  } catch {
    return /apimart\.ai|aiuxu\.com|aishuch\.com/i.test(url)
  }
}

/** 官方域名，以及配了 /v1/tasks/{id} 的白标网关，都走同一套异步生图/视频协议。 */
export function usesApimartProtocol(baseUrl: string, adapter?: AdapterConfig): boolean {
  if (isApimartHost(baseUrl)) return true
  const poll = `${adapter?.pollPath || ''} ${adapter?.pollUrl || ''}`
  const path = adapter?.path || ''
  return /\/tasks\/\{id\}/i.test(poll) && /generations/i.test(path)
}

export function isLocalComfyHost(url: string): boolean {
  try {
    const u = new URL(url)
    const host = u.hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
  } catch {
    return /localhost|127\.0\.0\.1/i.test(url)
  }
}

/** 推断图像适配器 */
export function resolveImageAdapter(ep: EndpointLike): AdapterType {
  if (isApimartHost(ep.baseUrl || '') || ep.provider === 'apimart') return 'http-custom'
  const t = ep.adapter?.type
  if (t === 'http-custom' || t === 'comfyui-prompt' || t === 'openai-images' || t === 'comfyui-workflow') {
    return t
  }
  // Zealman 生图：接入声明是 zealman-workflow 才走镜像文生图工作流。
  if (t === 'zealman-workflow' && ep.provider === 'zealman') return 'zealman-workflow'
  if (t === 'openai-compatible') return 'openai-images'
  if (isAutodlHost(ep.baseUrl || '')) return 'comfyui-workflow'
  return 'openai-images'
}

/**
 * 读档时不能把当前 Zealman 接入的 adapter/provider 套到另一条 AutoDL 上。
 * 地址仍是 autodl.art、工作流也不是 U01/U02 时，残留的 zealman-workflow 一律拆掉。
 */
export function normalizeStoredVideoEndpoint<T extends EndpointLike>(ep: T): T {
  const zealmanWorkflow = Boolean(zealmanWorkflowById(ep.workflowId || ''))
  const autodlHost = isAutodlHost(ep.baseUrl || '')
  const leakedZealmanAdapter = ep.adapter?.type === 'zealman-workflow' && !zealmanWorkflow
  if ((autodlHost || ep.provider === 'autodl') && !zealmanWorkflow && (leakedZealmanAdapter || ep.provider === 'zealman')) {
    return {
      ...ep,
      provider: 'autodl',
      adapter: leakedZealmanAdapter ? undefined : ep.adapter
    }
  }
  return ep
}

/** 推断视频适配器。第三方 HTTP（如 APIMart）不能因为 provider=custom 就被当成自建 ComfyUI。 */
export function resolveVideoAdapter(ep: EndpointLike): AdapterType {
  const normalized = normalizeStoredVideoEndpoint(ep)
  const url = normalized.baseUrl || ''
  if (isApimartHost(url) || normalized.provider === 'apimart') return 'http-custom'
  const t = normalized.adapter?.type
  const zealmanWorkflow = Boolean(zealmanWorkflowById(normalized.workflowId || ''))
  if (normalized.provider === 'zealman' && t === 'zealman-workflow' && zealmanWorkflow) return 'zealman-workflow'
  if (t === 'http-custom' || t === 'comfyui-prompt' || t === 'comfyui-workflow') return t
  if (t === 'zealman-workflow' && normalized.provider === 'zealman') return 'zealman-workflow'
  if (isAutodlHost(url) || normalized.provider === 'autodl') return 'comfyui-workflow'
  if (isLocalComfyHost(url) || /comfyui/i.test(url)) return 'comfyui-prompt'
  if (normalized.provider === 'custom' && /^https?:\/\//i.test(url)) return 'http-custom'
  // 默认仍走 AutoDL 风格工作流 API（兼容旧配置）
  return 'comfyui-workflow'
}

function withAuthSeparator(prefix: string): string {
  const trimmed = prefix.trim()
  if (!trimmed) return ''
  if (/^bearer$/i.test(trimmed)) return 'Bearer '
  if (/^(token|basic)$/i.test(trimmed)) return `${trimmed} `
  return /\s$/.test(prefix) ? prefix : prefix
}

export function buildAuthHeader(
  apiKey: string,
  adapter?: AdapterConfig
): Record<string, string> {
  let token = (apiKey || '').trim().replace(/^\uFEFF/, '').replace(/^['"]+|['"]+$/g, '')
  token = token.replace(/^bearer\s+/i, '').trim()
  if (!token) return {}
  const name = (adapter?.authHeader || 'Authorization').trim() || 'Authorization'
  const prefix = withAuthSeparator(
    adapter?.authPrefix === undefined || adapter?.authPrefix === null
      ? name.toLowerCase() === 'authorization'
        ? 'Bearer '
        : ''
      : String(adapter.authPrefix)
  )
  const prefixText = prefix && !token.toLowerCase().startsWith(prefix.trim().toLowerCase()) ? prefix : ''
  return { [name]: `${prefixText}${token}` }
}

export function getByJsonPath(data: unknown, path?: string): unknown {
  if (!path || !path.trim()) return undefined
  const parts = path
    .trim()
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)
  let cur: any = data
  for (const p of parts) {
    if (cur == null) return undefined
    cur = cur[p]
  }
  return cur
}

/** 深度搜索第一个像媒体 URL 的字符串 */
export function findFirstMediaUrl(value: unknown, depth = 0): string | null {
  if (depth > 8 || value == null) return null
  if (typeof value === 'string') {
    const s = value.trim()
    if (/^https?:\/\//i.test(s) || s.startsWith('data:')) return s
    return null
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findFirstMediaUrl(item, depth + 1)
      if (hit) return hit
    }
    return null
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    for (const key of ['url', 'video_url', 'image_url', 'file_url', 'output', 'result']) {
      if (key in obj) {
        const hit = findFirstMediaUrl(obj[key], depth + 1)
        if (hit) return hit
      }
    }
    for (const v of Object.values(obj)) {
      const hit = findFirstMediaUrl(v, depth + 1)
      if (hit) return hit
    }
  }
  return null
}

export type ProxyHttpResult = {
  ok: boolean
  status: number
  text: () => Promise<string>
  json: () => Promise<any>
  blob: () => Promise<Blob>
}

/**
 * 桌面端：AutoDL / 本机 ComfyUI 走主进程；其它 HTTPS 尽量直接 fetch。
 * 浏览器：一律 fetch。
 */
export async function providerHttp(
  url: string,
  init: {
    method?: string
    headers?: Record<string, string>
    body?: string
    bodyBase64?: string
    contentType?: string
    signal?: AbortSignal
    timeoutMs?: number
  } = {}
): Promise<ProxyHttpResult> {
  const method = (init.method || 'GET').toUpperCase()
  const timeoutMs = init.timeoutMs ?? 60_000
  // 桌面端统一走主进程，既绕过云端 ComfyUI 的 CORS，也让 /view 二进制输出可用。
  const preferProxy = isDesktop()

  if (preferProxy) {
    const api = desktop()
    if (typeof api.autodlFetch !== 'function') {
      throw new Error('请完全退出并重启剧流 Studio（桌面端需要更新后的请求通道）')
    }
    const headers = init.headers || {}
    const auth =
      headers.Authorization ||
      headers.authorization ||
      Object.entries(headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1] ||
      ''
    const res = await api.autodlFetch({
      url,
      method,
      authorization: String(auth || ''),
      extraHeaders: Object.fromEntries(
        Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'authorization')
      ),
      body: init.bodyBase64 ? undefined : init.body,
      bodyBase64: init.bodyBase64,
      contentType: init.contentType,
      timeoutMs
    })
    return {
      ok: res.ok,
      status: res.status,
      text: async () => res.text,
      json: async () => JSON.parse(res.text || '{}'),
      blob: async () => {
        if (!res.dataBase64) return new Blob([res.text || ''], { type: res.contentType || 'application/octet-stream' })
        const binary = atob(res.dataBase64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        return new Blob([bytes], { type: res.contentType || 'application/octet-stream' })
      }
    }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  init.signal?.addEventListener('abort', onAbort)
  try {
    const headers = { ...(init.headers || {}) }
    let body: BodyInit | undefined = init.body
    if (init.bodyBase64) {
      const binary = atob(init.bodyBase64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      body = bytes
      if (init.contentType) headers['Content-Type'] = init.contentType
    }
    const resp = await fetch(url, {
      method,
      headers,
      body,
      signal: controller.signal
    })
    const bytes = await resp.arrayBuffer()
    const text = new TextDecoder().decode(bytes)
    return {
      ok: resp.ok,
      status: resp.status,
      text: async () => text,
      json: async () => {
        try {
          return JSON.parse(text || '{}')
        } catch {
          throw new Error(`响应不是 JSON：${text.slice(0, 120)}`)
        }
      },
      blob: async () => new Blob([bytes], { type: resp.headers.get('content-type') || 'application/octet-stream' })
    }
  } finally {
    clearTimeout(timer)
    init.signal?.removeEventListener('abort', onAbort)
  }
}

function joinUrl(baseUrl: string, path?: string) {
  const base = trimSlash(baseUrl)
  if (!path) return base
  if (/^https?:\/\//i.test(path)) return path
  return `${base}/${String(path).replace(/^\//, '')}`
}

function resolvePollTemplate(adapter?: AdapterConfig) {
  return (adapter?.pollUrl || adapter?.pollPath || '').trim()
}

function extractTaskId(data: any, adapter?: AdapterConfig): string {
  const fromPath = adapter?.taskIdJsonPath
    ? getByJsonPath(data, adapter.taskIdJsonPath)
    : undefined
  const first = Array.isArray(data?.data) ? data.data[0] : undefined
  const raw =
    fromPath ??
    data?.id ??
    data?.task_id ??
    data?.taskId ??
    data?.request_id ??
    first?.task_id ??
    first?.id ??
    getByJsonPath(data, 'data.0.task_id') ??
    getByJsonPath(data, 'data.id') ??
    getByJsonPath(data, 'data.task_id') ??
    getByJsonPath(data, 'output.task_id')
  return String(raw || '').trim()
}

async function mediaFromValue(
  picked: unknown,
  signal?: AbortSignal,
  fallbackMime = 'application/octet-stream'
): Promise<{ blob: Blob; mimeType: string } | null> {
  if (typeof picked !== 'string' || !picked.trim()) return null
  const value = picked.trim()
  if (value.startsWith('data:')) {
    const m = value.match(/^data:([^;]+);base64,(.+)$/i)
    if (!m) throw new Error('data URI 无法解析')
    const bin = atob(m[2].replace(/\s/g, ''))
    const arr = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
    return { blob: new Blob([arr], { type: m[1] }), mimeType: m[1] }
  }
  if (/^https?:\/\//i.test(value)) {
    const r = await fetch(value, { signal })
    if (!r.ok) throw new Error(`下载结果失败 ${r.status}`)
    const blob = await r.blob()
    return { blob, mimeType: blob.type || fallbackMime }
  }
  if (/^[A-Za-z0-9+/=\s]+$/.test(value) && value.length > 256) {
    const raw = value.replace(/\s/g, '')
    const bin = atob(raw)
    const arr = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
    const mime =
      arr[0] === 0x89 && arr[1] === 0x50
        ? 'image/png'
        : arr[0] === 0xff && arr[1] === 0xd8
          ? 'image/jpeg'
          : arr[4] === 0x66 && arr[5] === 0x74 && arr[6] === 0x79 && arr[7] === 0x70
            ? 'video/mp4'
            : fallbackMime
    return { blob: new Blob([arr], { type: mime }), mimeType: mime }
  }
  return null
}

async function mediaFromUnknown(
  picked: unknown,
  signal?: AbortSignal,
  fallbackMime = 'application/octet-stream'
): Promise<{ blob: Blob; mimeType: string } | null> {
  const direct = await mediaFromValue(picked, signal, fallbackMime)
  if (direct) return direct
  const url = findFirstMediaUrl(picked)
  if (!url || url === picked) return null
  return mediaFromValue(url, signal, fallbackMime)
}

function apimartSubmitPath(baseUrl: string, kind: 'image' | 'video'): string {
  const rooted = /\/v1$/i.test(trimSlash(baseUrl))
  const leaf = kind === 'video' ? 'videos/generations' : 'images/generations'
  return rooted ? `/${leaf}` : `/v1/${leaf}`
}

function apimartPollPath(baseUrl: string): string {
  return /\/v1$/i.test(trimSlash(baseUrl)) ? '/tasks/{id}?language=zh' : '/v1/tasks/{id}?language=zh'
}

function isGenericMediaPath(path: string | undefined, kind: 'image' | 'video'): boolean {
  const value = String(path || '').trim().replace(/^\//, '').toLowerCase()
  if (!value) return true
  if (kind === 'image') return value === 'images/generations' || value === 'v1/images/generations'
  return value === 'videos/generations' || value === 'v1/videos/generations'
}

/** APIMart 是异步任务：POST /v1/.../generations，再 GET /v1/tasks/{id}。 */
function apimartAdapterDefaults(
  baseUrl: string,
  adapter: AdapterConfig | undefined,
  kind: 'image' | 'video'
): AdapterConfig {
  const current = adapter || {}
  if (!usesApimartProtocol(baseUrl, current)) return current
  return {
    ...current,
    type: 'http-custom',
    path: isGenericMediaPath(current.path, kind) ? apimartSubmitPath(baseUrl, kind) : current.path,
    pollPath: current.pollPath || current.pollUrl || apimartPollPath(baseUrl),
    taskIdJsonPath: current.taskIdJsonPath || 'data.0.task_id',
    pollJsonPath: current.pollJsonPath || 'data.status',
    resultJsonPath: current.resultJsonPath || (kind === 'video' ? 'data.result.videos' : 'data.result.images'),
    authHeader: current.authHeader || 'Authorization',
    authPrefix: current.authPrefix ?? 'Bearer '
  }
}

function stringList(value: unknown): string[] {
  if (typeof value === 'string' && value.trim()) return [value.trim()]
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
}

function requestBodyForProvider(
  baseUrl: string,
  adapter: AdapterConfig | undefined,
  kind: 'image' | 'video',
  model: string,
  prompt: string,
  extra?: Record<string, unknown>
): Record<string, unknown> {
  if (!usesApimartProtocol(baseUrl, adapter)) {
    return { model, prompt, ...(extra || {}) }
  }
  const source = extra || {}
  const listed = [...stringList(source.image_urls), ...stringList(source.images)]
  const images = listed.length ? listed : stringList(source.image)
  const body: Record<string, unknown> = { model, prompt }
  if (source.duration != null) body.duration = source.duration
  const rawRatio = source.aspect_ratio || source.aspectRatio || source.size
  const ratio = !rawRatio || rawRatio === 'auto' ? '16:9' : String(rawRatio)
  if (kind === 'video') {
    body.size = ratio
    body.aspect_ratio = ratio
    const seconds = Math.round(Number(source.duration) || 6)
    body.duration = /grok-imagine-1\.5/i.test(model) ? Math.min(15, Math.max(6, seconds || 6)) : seconds
    body.resolution = providerVideoResolution(model, String(source.resolution || ''))
    if (images.length) body.image_urls = images.slice(0, 7)
    for (const [key, value] of Object.entries(source)) {
      if (typeof value === 'boolean' && /audio/i.test(key) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
        body[key] = value
      }
    }
    return body
  }
  body.n = Math.max(1, Math.round(Number(source.n) || 1))
  body.size = ratio || source.size || '1:1'
  const tier = String(source.resolution || '2k').toLowerCase()
  body.resolution = tier.includes('4k') ? '4k' : tier === '1k' ? '1k' : '2k'
  if (images.length) {
    const refs = images.slice(0, 15)
    body.image = refs
    body.image_urls = refs
  }
  return body
}

/** 自定义 HTTP：POST JSON；可选 pollUrl/{id} 轮询；从 resultJsonPath 取媒体 */
export async function httpCustomMediaGenerate(opts: {
  baseUrl: string
  apiKey: string
  model: string
  prompt: string
  adapter?: AdapterConfig
  extraBody?: Record<string, unknown>
  signal?: AbortSignal
  kind?: 'image' | 'video'
  onProgress?: (msg: string) => void
}): Promise<{ blob: Blob; mimeType: string }> {
  const kind = opts.kind || 'image'
  const adapter = apimartAdapterDefaults(opts.baseUrl, opts.adapter, kind)
  const fallbackMime = kind === 'video' ? 'video/mp4' : 'image/png'
  const path = adapter.path || (kind === 'video' ? '/v1/videos/generations' : '/images/generations')
  const url = joinUrl(opts.baseUrl, path)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...buildAuthHeader(opts.apiKey, adapter),
    ...(adapter.headers || {})
  }
  const body = requestBodyForProvider(opts.baseUrl, adapter, kind, opts.model, opts.prompt, opts.extraBody)
  opts.onProgress?.('提交自定义接口…')
  const res = await providerHttp(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
    timeoutMs: kind === 'video' ? 10 * 60_000 : 180_000
  })
  if (!res.ok) {
    const text = await res.text()
    const hint = res.status === 401 && usesApimartProtocol(url, adapter)
      ? '\n鉴权头必须是 “Bearer ” 加密钥，中间要有空格。请确认这条接入的前缀是 Bearer，而不是和密钥粘在一起。'
      : ''
    throw new Error(`[${kind}] 自定义接口失败 ${res.status}\n请求地址：${url}\n${text.slice(0, 500)}${hint}`)
  }
  let data = await res.json()

  const pollTpl = resolvePollTemplate(adapter)
  if (pollTpl) {
    const taskId = extractTaskId(data, adapter)
    if (!taskId) {
      throw new Error(
        `[${kind}] 已配置轮询但提交响应里没有任务 ID。请设置 adapter.taskIdJsonPath。片段：${JSON.stringify(data).slice(0, 240)}`
      )
    }
    const started = Date.now()
    const timeoutMs = kind === 'video' ? 15 * 60_000 : 6 * 60_000
    while (Date.now() - started < timeoutMs) {
      if (opts.signal?.aborted) throw new Error('已取消')
      // 生图/视频任务轮询间隔改为 5 秒，减少请求压力
      await new Promise((r) => setTimeout(r, kind === 'image' || kind === 'video' ? 5000 : 1500))
      const pollUrl = /^https?:\/\//i.test(pollTpl)
        ? pollTpl.replace(/\{id\}/g, encodeURIComponent(taskId))
        : joinUrl(opts.baseUrl, pollTpl.replace(/\{id\}/g, encodeURIComponent(taskId)))
      opts.onProgress?.('轮询任务状态…')
      const poll = await providerHttp(pollUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...buildAuthHeader(opts.apiKey, adapter),
          ...(adapter.headers || {})
        },
        signal: opts.signal,
        timeoutMs: 60_000
      })
      if (!poll.ok) {
        if (poll.status === 401 || poll.status === 403) {
          throw new Error(`[${kind}] 查询任务被拒绝 ${poll.status}\n请求地址：${pollUrl}\n${(await poll.text()).slice(0, 400)}`)
        }
        continue
      }
      data = await poll.json()
      const statusRaw = adapter.pollJsonPath
        ? getByJsonPath(data, adapter.pollJsonPath)
        : data?.status || data?.state || getByJsonPath(data, 'data.status')
      const status = String(statusRaw || '').toLowerCase()
      if (/fail|error|cancel/.test(status)) {
        const message =
          getByJsonPath(data, 'data.error.message') ||
          data?.error?.message ||
          data?.message ||
          statusRaw
        throw new Error(`[${kind}] 任务失败：${String(message).slice(0, 300)}`)
      }
      const waiting = /^(pending|processing|submitted|queued|running|in_progress)$/.test(status)
      if (waiting) continue
      const picked =
        (adapter.resultJsonPath ? getByJsonPath(data, adapter.resultJsonPath) : undefined) ??
        findFirstMediaUrl(data)
      const media = await mediaFromUnknown(picked, opts.signal, fallbackMime)
      if (media) return media
      if (/^(completed|success|succeeded|succeed)$/.test(status)) {
        throw new Error(`[${kind}] 任务已完成，但响应里没有媒体地址。片段：${JSON.stringify(data).slice(0, 240)}`)
      }
    }
    throw new Error(`[${kind}] 自定义接口轮询超时`)
  }

  const picked =
    (adapter.resultJsonPath ? getByJsonPath(data, adapter.resultJsonPath) : undefined) ??
    getByJsonPath(data, 'data.0.b64_json') ??
    getByJsonPath(data, 'data.0.url') ??
    findFirstMediaUrl(data)
  const media = await mediaFromUnknown(picked, opts.signal, fallbackMime)
  if (media) return media
  throw new Error(
    `[${kind}] 自定义接口未解析到媒体。请设置 adapter.resultJsonPath。片段：${JSON.stringify(data).slice(0, 240)}`
  )
}

export async function httpCustomImageGenerate(opts: {
  baseUrl: string
  apiKey: string
  model: string
  prompt: string
  adapter?: AdapterConfig
  extraBody?: Record<string, unknown>
  signal?: AbortSignal
  onProgress?: (msg: string) => void
}): Promise<{ blob: Blob; mimeType: string }> {
  return httpCustomMediaGenerate({ ...opts, kind: 'image' })
}


function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  const chunk = 8192
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(out)
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const m = /^data:([^;,]+)?(;base64)?,/i.exec(dataUrl)
  if (!m) throw new Error('不是 data URL，无法上传')
  const head = m[0]
  const mime = m[1] || 'image/png'
  if (m[2]) {
    const bin = atob(dataUrl.slice(head.length))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return { bytes, mime }
  }
  return { bytes: new TextEncoder().encode(decodeURIComponent(dataUrl.slice(head.length))), mime }
}

function extOfMime(mime: string): string {
  if (/jpe?g/i.test(mime)) return 'jpg'
  if (/webp/i.test(mime)) return 'webp'
  if (/gif/i.test(mime)) return 'gif'
  if (/mp4|webm/i.test(mime)) return 'mp4'
  if (/wav/i.test(mime)) return 'wav'
  if (/mpeg|mp3/i.test(mime)) return 'mp3'
  return 'png'
}

function buildMultipart(
  fields: Record<string, string>,
  file: { name: string; mime: string; bytes: Uint8Array },
  fileField = 'image'
): { bodyBase64: string; contentType: string } {
  const boundary = `----aicust${Date.now().toString(36)}`
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const push = (s: string) => parts.push(enc.encode(s))
  for (const [k, v] of Object.entries(fields)) {
    push(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
  }
  push(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fileField}"; filename="${file.name}"\r\nContent-Type: ${file.mime}\r\n\r\n`
  )
  parts.push(file.bytes)
  push(`\r\n--${boundary}--\r\n`)
  const total = parts.reduce((n, p) => n + p.length, 0)
  const body = new Uint8Array(total)
  let off = 0
  for (const p of parts) {
    body.set(p, off)
    off += p.length
  }
  return { bodyBase64: bytesToBase64(body), contentType: `multipart/form-data; boundary=${boundary}` }
}

/**
 * 参考图上传缓存（内容级去重）：
 * - 用图片内容 hash 当文件名，同一张图永远同名，跨多次生成/多档位复用；
 * - 固定上传到 ComfyUI input 的 juliu-cache 子目录，方便整目录清理；
 * - overwrite=true，同图重传覆盖同一文件，不会堆积随机垃圾文件。
 * key 带 baseUrl，避免不同服务器之间串用文件名。
 */
const COMFY_UPLOAD_CACHE_KEY = 'ai-cut:comfy-upload-cache'
const COMFY_UPLOAD_TTL = 24 * 60 * 60 * 1000 // 24h 过期兜底；命中时还有 /view 存在性检查，目录被清理/实例重置后立即重传
const COMFY_UPLOAD_SUBFOLDER = 'juliu-cache'

type ComfyCacheVal = { name: string; ts: number }

/**
 * 上传缓存持久化到 localStorage：生成的图再当参考图时，内容字节一致 → 内容 hash 一致 → 直接复用
 * ComfyUI input 里的同名文件，跨刷新/跨项目都不重复上传。24h 过期避免清理目录后误命中。
 */
function loadComfyUploadCache(): Map<string, ComfyCacheVal> {
  try {
    const raw = localStorage.getItem(COMFY_UPLOAD_CACHE_KEY)
    const arr = raw ? JSON.parse(raw) : []
    const m = new Map<string, ComfyCacheVal>()
    if (Array.isArray(arr)) {
      for (const [k, v] of arr) {
        if (typeof v === 'string') m.set(k, { name: v, ts: Date.now() }) // 兼容旧格式
        else if (v && typeof v.name === 'string' && typeof v.ts === 'number') m.set(k, v)
      }
    }
    return m
  } catch {
    return new Map()
  }
}
const comfyUploadCache = loadComfyUploadCache()
function persistComfyUploadCache() {
  try {
    // 控制体积：最多保留 2000 条，超出删最早的（Map 保持插入顺序）。
    if (comfyUploadCache.size > 2000) {
      const extra = comfyUploadCache.size - 2000
      const keys = comfyUploadCache.keys()
      for (let i = 0; i < extra; i++) {
        const k = keys.next().value
        if (k !== undefined) comfyUploadCache.delete(k)
      }
    }
    // 顺手清掉过期项
    const now = Date.now()
    for (const [k, v] of comfyUploadCache) {
      if (now - v.ts > COMFY_UPLOAD_TTL) comfyUploadCache.delete(k)
    }
    localStorage.setItem(COMFY_UPLOAD_CACHE_KEY, JSON.stringify([...comfyUploadCache]))
  } catch {
    /* 超出 localStorage 配额时退化为仅内存缓存，不影响功能 */
  }
}

/** 「清空所有数据」时一并清掉上传缓存：localStorage 是跨项目的，不清理则重导项目后仍复用旧缓存文件名。 */
export function clearComfyUploadCache() {
  comfyUploadCache.clear()
  try {
    localStorage.removeItem(COMFY_UPLOAD_CACHE_KEY)
  } catch {
    /* ignore */
  }
}

/** 无依赖的内容 hash：两个不同种子的 FNV-1a 32 位拼成 64 位，够用来当缓存文件名。 */
function hashBytes(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ bytes[i], 0x85ebca6b) >>> 0
  }
  return h1.toString(36).padStart(7, '0') + h2.toString(36).padStart(7, '0')
}

/**
 * 缓存命中后先确认文件还在服务器上：juliu-cache 目录可能被清理、AutoDL 实例重置会清空 input，
 * 这些都发生在 24h TTL 之内，只靠 TTL 自愈会提交指向已删文件的 LoadImage（报 Invalid image file）。
 * 只有明确 404 才判失效；网络异常/瞬态 5xx 不据此删缓存，宁可保留。
 */
async function comfyCachedFileExists(opts: {
  baseUrl: string
  fullName: string
  apiKey?: string
  adapter?: AdapterConfig
  signal?: AbortSignal
}): Promise<boolean> {
  const base = trimSlash(opts.baseUrl).replace(/\/upload\/image$/i, '')
  const idx = opts.fullName.lastIndexOf('/')
  const q = new URLSearchParams({
    filename: idx >= 0 ? opts.fullName.slice(idx + 1) : opts.fullName,
    subfolder: idx >= 0 ? opts.fullName.slice(0, idx) : '',
    type: 'input'
  })
  try {
    const res = await providerHttp(`${base}/view?${q.toString()}`, {
      method: 'GET',
      // 只要 1 字节确认存在性；服务器不支持 Range 时会整文件返回，仍只用状态码
      headers: { Range: 'bytes=0-0', ...buildAuthHeader(opts.apiKey || '', opts.adapter) },
      signal: opts.signal,
      timeoutMs: 20_000
    })
    if (res.ok) return true
    if (res.status === 404) return false
    return true
  } catch {
    return true
  }
}

/**
 * 参考图 / 尾帧 / 音频必须先传到 Comfy，拿到它在 input 目录里的文件名后写进节点。
 * 直接把 data URL 塞给 LoadImage 是无效的——Comfy 只认自己目录里的文件名。
 */
async function uploadComfyMedia(opts: {
  baseUrl: string
  dataUrl: string
  apiKey?: string
  adapter?: AdapterConfig
  signal?: AbortSignal
  onProgress?: (msg: string) => void
}): Promise<string> {
  const { bytes, mime } = dataUrlToBytes(opts.dataUrl)
  const hash = hashBytes(bytes)
  const name = `aicust-${hash}.${extOfMime(mime)}`
  // 同一服务器 + 同一内容 hash：本会话内直接复用，不再重复上传。
  const cacheKey = `${trimSlash(opts.baseUrl)}|${name}`
  const cached = comfyUploadCache.get(cacheKey)
  if (cached && Date.now() - cached.ts <= COMFY_UPLOAD_TTL) {
    const stillThere = await comfyCachedFileExists({
      baseUrl: opts.baseUrl,
      fullName: cached.name,
      apiKey: opts.apiKey,
      adapter: opts.adapter,
      signal: opts.signal
    })
    if (stillThere) {
      opts.onProgress?.(`参考图已上传，复用缓存：${cached.name}`)
      return cached.name
    }
    // 服务器上文件已不存在（目录清理 / 实例重置）：删缓存重传
    comfyUploadCache.delete(cacheKey)
    persistComfyUploadCache()
    opts.onProgress?.(`缓存指向的 ${cached.name} 在服务器上已不存在，重新上传`)
  }
  // subfolder 让文件落到 ComfyUI input/juliu-cache/，整目录删掉即可清理。
  // overwrite=true：即使刷新后内存缓存失效，重传也是同名覆盖，不堆积垃圾。
  const { bodyBase64, contentType } = buildMultipart(
    { type: 'input', subfolder: COMFY_UPLOAD_SUBFOLDER, overwrite: 'true' },
    { name, mime, bytes },
    'image'
  )
  opts.onProgress?.('上传参考图到 ComfyUI…')
  const base = trimSlash(opts.baseUrl).replace(/\/upload\/image$/i, '')
  const upload = (path: string) => providerHttp(joinUrl(base, path), {
    method: 'POST',
    headers: buildAuthHeader(opts.apiKey || '', {
      ...opts.adapter,
      authPrefix: opts.adapter?.authPrefix ?? (opts.apiKey ? 'Bearer ' : '')
    }),
    bodyBase64,
    contentType,
    signal: opts.signal,
    timeoutMs: 120_000
  })
  let path = '/upload/image'
  let res = await upload(path)
  if ((res.status === 404 || res.status === 405) && !/\/api$/i.test(base)) {
    path = '/api/upload/image'
    opts.onProgress?.('使用 ComfyUI /api 上传入口重试…')
    res = await upload(path)
  }
  const text = await res.text()
  if (!res.ok) {
    const targetUrl = joinUrl(base, path)
    let targetDesc = targetUrl
    try {
      const target = new URL(targetUrl)
      targetDesc = `${target.origin}${target.pathname}`
    } catch { /* 相对地址直接展示原样 */ }
    throw new Error(`[comfyui] 上传素材失败（POST ${targetDesc}，HTTP ${res.status}）。请核对当前节点选中工作流的服务器地址与代理上传路由。`)
  }
  let json: any = {}
  try {
    json = JSON.parse(text || '{}')
  } catch {
    /* 某些网关返回纯文本文件名 */
  }
  const plain = text.trim()
  const filename = String(json.name || json.filename || (/^[^<>\r\n{}]+\.[a-z0-9]{2,8}$/i.test(plain) ? plain : '')).trim()
  if (!filename) throw new Error(`[comfyui] 上传成功但未返回文件名：${text.slice(0, 160)}`)
  const fullName = [String(json.subfolder || '').trim(), filename].filter(Boolean).join('/')
  comfyUploadCache.set(cacheKey, { name: fullName, ts: Date.now() })
  persistComfyUploadCache()
  return fullName
}

/**
 * ComfyUI 全局串行锁：所有 comfyPromptGenerate 调用排队，同一时刻只提交/轮询一个任务。
 * ComfyUI 服务端本身是串行推理的，前端并发提交只会堆队列、抢显存、放大失败率。
 */
let comfyChain: Promise<void> = Promise.resolve()
function runComfySerial<T>(fn: () => Promise<T>): Promise<T> {
  const next = comfyChain.then(fn, fn)
  comfyChain = next.then(() => undefined, () => undefined)
  return next
}

/** 工作台比例标签 → ComfyUI ResolutionSelector 的 aspect_ratio 选项文案 */
function toSelectorAspect(ratio: string): string {
  const map: Record<string, string> = {
    '1:1': '1:1 (Square)',
    '2:3': '2:3 (Portrait Photo)',
    '3:2': '3:2 (Photo)',
    '3:4': '3:4 (Portrait Standard)',
    '4:3': '4:3 (Standard)',
    '9:16': '9:16 (Portrait Widescreen)',
    '16:9': '16:9 (Widescreen)',
    '21:9': '21:9 (Ultrawide)'
  }
  const key = (ratio || '').trim()
  return map[key] || key
}

/** 没传比例标签时，从必传的宽高反推最接近的工作台比例标签 */
function inferAspectLabel(width?: number, height?: number): string {
  if (!width || !height) return ''
  const r = width / height
  const candidates: [string, number][] = [
    ['1:1', 1], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9],
    ['21:9', 21 / 9], ['3:4', 3 / 4], ['2:3', 2 / 3], ['9:16', 9 / 16]
  ]
  let best = candidates[0]
  let min = Infinity
  for (const c of candidates) {
    const d = Math.abs(Math.log(r / c[1]))
    if (d < min) { min = d; best = c }
  }
  return best[0]
}

/**
 * 运行时把 ComfyUI 保存节点的 filename_prefix 末段改成功能标记：
 * 无参考 → t2i / t2v；N 张参考 → N_r2i / N_r2v。保留原有目录前缀。
 * 只改已有保存节点的 filename_prefix，不新增/删除节点，不动其它输入。
 */
export function applyComfyOutputNaming(
  payload: any,
  kind: 'image' | 'video',
  refCount: number
): string[] {
  const suffix = kind === 'video' ? 'v' : 'i'
  const token = refCount > 0 ? `${refCount}_r2${suffix}` : `t2${suffix}`
  const changed: string[] = []
  const nodes = payload?.prompt
  if (!nodes || typeof nodes !== 'object') return changed
  const saveNode = /SaveImage|SaveVideo|VideoCombine|SaveAnimated/i
  for (const nodeId of Object.keys(nodes)) {
    const node = nodes[nodeId]
    if (!node || typeof node !== 'object') continue
    if (!saveNode.test(String(node.class_type || ''))) continue
    const inputs = node.inputs
    if (!inputs || typeof inputs.filename_prefix !== 'string') continue
    const original = inputs.filename_prefix
    const dirMatch = original.match(/^(juliu-output(?:\/video)?)\//i)
    const dir = dirMatch ? `${dirMatch[1]}/` : ''
    const next = `${dir}${token}`
    if (next === original) continue
    inputs.filename_prefix = next
    changed.push(`${nodeId}: ${original} → ${next}`)
  }
  return changed
}

/** 老模板仍支持 {{prompt}} / {{negative}} / {{image}} 占位；没有占位符时交给输入映射处理。 */
function fillWorkflowTemplate(template: string, vars: Record<string, string>): any {
  let raw = template
  for (const [k, v] of Object.entries(vars)) {
    raw = raw.split(`{{${k}}}`).join(v.replace(/\\/g, '\\\\').replace(/"/g, '\\"'))
  }
  return JSON.parse(raw)
}

/** 原生 ComfyUI：POST /prompt，轮询 /history/{id}，取 /view */
async function doComfyPromptGenerate(opts: {
  baseUrl: string
  apiKey?: string
  prompt: string
  negative?: string
  imageDataUrl?: string
  referenceImageDataUrls?: string[]
  /** 尾帧（首尾帧工作流） */
  imageEndDataUrl?: string
  /** 蒙版（局部重绘） */
  maskDataUrl?: string
  /** 音频（数字人口播） */
  audioDataUrl?: string
  seed?: number
  width?: number
  height?: number
  /** 画面比例标签（4:3 等），注入到 ResolutionSelector.aspect_ratio */
  aspectRatio?: string
  /** 时长（秒）或帧数，由映射决定语义 */
  duration?: number
  fps?: number
  adapter?: AdapterConfig
  signal?: AbortSignal
  kind?: 'image' | 'video'
  onProgress?: (msg: string) => void
  /** Optional checkpoint: resume polling without uploading/submitting again. */
  resumeTaskId?: string
  onTaskSubmitted?: (id: string) => void | Promise<void>
}): Promise<{ blob: Blob; mimeType: string }> {
  const base = trimSlash(opts.baseUrl).replace(/\/upload\/image$/i, '')
  const adapter = opts.adapter || {}
  const submitPath = adapter.path || '/prompt'
  const pollPath = adapter.pollPath || '/history/{id}'
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...buildAuthHeader(opts.apiKey || '', {
      ...adapter,
      // Comfy 本机常见无 Bearer
      authPrefix: adapter.authPrefix ?? (opts.apiKey ? 'Bearer ' : '')
    }),
    ...(adapter.headers || {})
  }

  let promptId = opts.resumeTaskId?.trim() || ''
  if (!promptId) {
  if (!adapter.workflowTemplate?.trim()) {
    throw new Error(
      '[comfyui] 缺少 adapter.workflowTemplate。请在设置页「适配器」粘贴 Comfy API 格式工作流 JSON，并让助手分析出输入映射。应用不会提供假装可用的默认工作流。'
    )
  }
  // 老模板带 {{prompt}} 占位：先按占位替换（image 用上传后的文件名，data URL 对 Comfy 无效）
  const hasPlaceholders = /\{\{(prompt|negative|image)\}\}/.test(adapter.workflowTemplate)
  let payload: any
  if (hasPlaceholders) {
    let uploadedName = ''
    if (opts.imageDataUrl) {
      try {
        uploadedName = await uploadComfyMedia({
          baseUrl: base,
          dataUrl: opts.imageDataUrl,
          apiKey: opts.apiKey,
          adapter,
          signal: opts.signal,
          onProgress: opts.onProgress
        })
      } catch (e: any) {
        throw new Error(`[comfyui] 参考图上传失败：${e?.message || e}`)
      }
    }
    payload = fillWorkflowTemplate(adapter.workflowTemplate, {
      prompt: opts.prompt,
      negative: opts.negative || '',
      image: uploadedName
    })
  } else {
    payload = JSON.parse(adapter.workflowTemplate)
  }
  if (!payload.prompt && !payload.client_id) {
    // 若模板本身就是 nodes map
    payload = { prompt: payload }
  }
  if (!payload.client_id) {
    payload.client_id = `ai-cut-${Date.now().toString(36)}`
  }

  // 按输入映射注入本次的值。映射由助手在校验时读懂工作流得出；缺映射时退回规则识别。
  let inputMap = adapter.inputMap
  if (!inputMap || !inputMap.bindings?.length) {
    inputMap = guessInputMap(payload)
  }
  inputMap = validateInputMap(payload, inputMap)
  const outputRates = [...new Set(Object.values(payload.prompt || {}).flatMap((node: any) =>
    /VideoCombine|SaveVideo/i.test(node?.class_type || '') && typeof node.inputs?.frame_rate === 'number' && node.inputs.frame_rate > 0 ? [node.inputs.frame_rate as number] : []
  ))]
  const fps = opts.fps || (outputRates.length === 1 ? outputRates[0] : undefined)
  const knownDuration = guessInputMap(payload).bindings.find((b) => b.role === 'length')
  if (knownDuration && !inputMap.bindings.some((b) => b.role === 'length' && b.durationUnit)) {
    inputMap = { ...inputMap, bindings: [...inputMap.bindings.filter((b) => b.role !== 'length'), knownDuration] }
  }
  if (opts.kind === 'video' && opts.duration && !inputMap.bindings.some((b) => b.role === 'length' && (b.durationUnit === 'seconds' || (b.durationUnit === 'frames' && fps)))) {
    throw new Error('[comfyui] 未找到明确的时长入口，已停止提交，避免使用工作流默认时长。请在 ComfyUI 接入中检查时长映射和单位。')
  }
  const mediaSources: Partial<Record<ComfyInputRole, string>> = {
    image: opts.imageDataUrl,
    imageEnd: opts.imageEndDataUrl,
    mask: opts.maskDataUrl,
    audio: opts.audioDataUrl
  }
  const uploaded: Partial<Record<ComfyInputRole, string>> = {}
  const uploadedImages: Record<string, string> = {}
  const imageSources = [opts.imageDataUrl, ...(opts.referenceImageDataUrls || [])].filter(Boolean) as string[]
  if (opts.kind === 'video') inputMap = fitComfyReferenceImages(payload, inputMap, imageSources.length)
  const imageBindings = inputMap.bindings.filter(b => b.role === 'image')
  if (imageSources.length > imageBindings.length) {
    throw new Error(`[comfyui] 本次提供 ${imageSources.length} 张参考图，但工作流只有 ${imageBindings.length} 个可用参考图槽位，无法接收全部图片。请增加参考图映射或减少图片；不会静默丢弃素材。`)
  }
  // 槽位数是容量，不是必填数量。仅替换前 N 个，剩余默认黑图/固定素材保持原样。
  const suppliedImageBindings = imageBindings.slice(0, imageSources.length)
  const imageInputs = inputMap.bindings.filter(b => b.role === 'image' || b.role === 'imageEnd' || b.role === 'mask')
  if (new Set(imageInputs.map(b => JSON.stringify([b.nodeId, b.field]))).size !== imageInputs.length) {
    throw new Error('[comfyui] 多张图片映射到了同一个节点字段，请在接入设置中检查图片映射。')
  }
  for (const b of inputMap.bindings) {
    if (!isMediaRole(b.role)) continue
    const src = b.role === 'image' ? imageSources[imageBindings.indexOf(b)] : mediaSources[b.role]
    if (!src) continue
    const mode = b.mediaMode || 'upload'
    if (mode !== 'upload') {
      if (b.role === 'image') uploadedImages[`${b.nodeId}:${b.field}`] = src
      continue
    }
    if (b.role !== 'image' && uploaded[b.role]) continue
    try {
      const file = await uploadComfyMedia({
        baseUrl: base,
        dataUrl: src,
        apiKey: opts.apiKey,
        adapter,
        signal: opts.signal,
        onProgress: opts.onProgress
      })
      if (b.role === 'image') uploadedImages[`${b.nodeId}:${b.field}`] = file
      else uploaded[b.role] = file
    } catch (e: any) {
      throw new Error(
        `[comfyui] ${COMFY_ROLE_LABEL[b.role]}上传失败：${e?.message || e}。该工作流需要先把素材传到 Comfy 的 input 目录。`
      )
    }
  }
  const values: ComfyInjectValues = {
    prompt: opts.prompt,
    negative: opts.negative || '',
    image: opts.imageDataUrl,
    imageEnd: opts.imageEndDataUrl,
    mask: opts.maskDataUrl,
    audio: opts.audioDataUrl,
    ...(opts.seed != null ? { seed: opts.seed } : {}),
    ...(opts.width ? { width: opts.width } : {}),
    ...(opts.height ? { height: opts.height } : {}),
    // megapixels 不注入：保留工作流里的默认值（0.3），只按工作台比例改 ResolutionSelector.aspect_ratio。
    ...((opts.aspectRatio || (opts.width && opts.height))
      ? { aspect_ratio: toSelectorAspect(opts.aspectRatio || inferAspectLabel(opts.width, opts.height)) }
      : {}),
    ...(opts.duration ? { length: opts.duration } : {}),
    ...(fps ? { fps } : {}),
    uploaded,
    uploadedImages
  }
  const { writes, skipped } = applyComfyInputs(payload, inputMap, values)
  if (suppliedImageBindings.some(b => {
    const expected = uploadedImages[`${b.nodeId}:${b.field}`]
    return !expected || payload.prompt?.[b.nodeId]?.inputs?.[b.field] !== expected
  })) throw new Error('[comfyui] 本次参考图未全部写入工作流，已停止提交。')
  if (suppliedImageBindings.length) opts.onProgress?.(`已上传或传入并核对 ${suppliedImageBindings.length} 张参考图，按顺序替换前 ${suppliedImageBindings.length} 个槽位`)
  const retainedImageCount = imageBindings.length - suppliedImageBindings.length
  if (retainedImageCount) opts.onProgress?.(`其余 ${retainedImageCount} 个参考图槽位保留工作流默认图片，请确保默认图片已存在于 ComfyUI 中`)
  if (!writes.length) {
    const miss = missingRoles(inputMap)
    throw new Error(
      `[comfyui] 工作流没有接到任何本次输入（${skipped.slice(0, 2).join('；') || '映射为空'}）。` +
        `${miss.includes('prompt') ? '映射里没有正向提示词节点，' : ''}` +
        '请在接入里点「用助手分析工作流」重新生成输入映射。'
    )
  }
  opts.onProgress?.(`已注入：${writes.slice(0, 3).join('、')}`)

  // 按本次参考数和功能类型覆盖保存节点的文件名前缀（t2i / t2v / N_r2i / N_r2v）
  const namingKind = opts.kind === 'video' ? 'video' : 'image'
  const naming = applyComfyOutputNaming(payload, namingKind, imageSources.length)
  if (naming.length) opts.onProgress?.(`输出文件名前缀：${naming.map((s) => s.split(' → ')[1]).join('、')}`)

  // 上传图片成功后等待 1 秒再提交任务，避免 ComfyUI 侧文件尚未落盘
  if (suppliedImageBindings.length || hasPlaceholders) {
    await new Promise((r) => setTimeout(r, 1000))
  }
  opts.onProgress?.('提交 ComfyUI 队列…')
  const submitUrl = joinUrl(base, submitPath)
  const submitBody = JSON.stringify(payload)
  const doSubmit = () => providerHttp(submitUrl, {
    method: 'POST',
    headers,
    body: submitBody,
    signal: opts.signal,
    timeoutMs: opts.kind === 'video' ? 10 * 60_000 : 120_000
  })
  let submit = await doSubmit()
  // 上游 ComfyUI 队列繁忙时会返回瞬态 500，等 1 秒重试一次
  if (submit.status === 500) {
    opts.onProgress?.('上游返回 500，1 秒后重试提交…')
    await new Promise((r) => setTimeout(r, 1000))
    opts.onProgress?.('正在重试提交 ComfyUI 队列…')
    submit = await doSubmit()
    if (submit.ok) opts.onProgress?.('重试提交成功，等待 ComfyUI 生成…')
  }
  if (!submit.ok) {
    throw new Error(
      `[comfyui] 提交失败 ${submit.status} ${await submit.text()}\n若是自建 ComfyUI，请在接入里填写 adapter.workflowTemplate（完整 /prompt JSON）。`
    )
  }
  const submitJson = await submit.json()
  promptId =
    String(submitJson.prompt_id || submitJson.promptId || submitJson.task_id || getByJsonPath(submitJson, 'data.prompt_id') || '').trim()
  if (!promptId) {
    throw new Error(`[comfyui] 提交成功但没有 prompt_id：${JSON.stringify(submitJson).slice(0, 200)}`)
  }
  await opts.onTaskSubmitted?.(promptId)
  }

  const started = Date.now()
  // 本地模型出视频经常超过 10 分钟，结果轮询放到 30 分钟。
  const timeoutMs = opts.kind === 'video' ? 30 * 60_000 : 6 * 60_000
  while (Date.now() - started < timeoutMs) {
    if (opts.signal?.aborted) throw new Error('已取消')
    // 生图/视频任务轮询间隔改为 5 秒，减少请求压力
    await new Promise((r) => setTimeout(r, 5000))
    const pollUrl = joinUrl(base, pollPath.replace(/\{id\}/g, encodeURIComponent(promptId)))
    const poll = await providerHttp(pollUrl, {
      method: 'GET',
      headers,
      signal: opts.signal,
      timeoutMs: 60_000
    })
    if (!poll.ok) continue
    const hist = await poll.json()
    const entry = hist?.[promptId] || hist?.data || hist
    if (!entry || (typeof entry === 'object' && !entry.outputs && !entry.status)) continue

    const statusStr = String(entry?.status?.status_str || entry?.status || '').toLowerCase()
    if (/error|fail/.test(statusStr)) {
      throw new Error(`[comfyui] 任务失败：${JSON.stringify(entry.status || entry).slice(0, 240)}`)
    }

    const outputs = entry.outputs || entry
    const foundOutputs: Array<{ filename: string; subfolder?: string; type?: string }> = []
    const visit = (node: any) => {
      if (!node || foundOutputs.length) return
      if (Array.isArray(node)) {
        node.forEach(visit)
        return
      }
      if (typeof node !== 'object') return
      if (node.filename && (node.type === 'output' || !node.type || node.subfolder != null)) {
        foundOutputs.push({
          filename: String(node.filename),
          subfolder: node.subfolder ? String(node.subfolder) : '',
          type: node.type ? String(node.type) : 'output'
        })
        return
      }
      for (const v of Object.values(node)) visit(v)
    }
    visit(outputs)
    const fileMeta = foundOutputs[0] || null

    const direct =
      (adapter.resultJsonPath ? getByJsonPath(entry, adapter.resultJsonPath) : null) ||
      findFirstMediaUrl(entry)
    if ((typeof direct === 'string' && /^https?:\/\//i.test(direct)) || fileMeta) {
      // 发现任务完成后等待 1 秒再去拉取结果，避免 ComfyUI 刚生成的文件尚未落盘
      await new Promise((r) => setTimeout(r, 1000))
    }
    if (typeof direct === 'string' && /^https?:\/\//i.test(direct)) {
      const r = await providerHttp(direct, {
        method: 'GET',
        headers: buildAuthHeader(opts.apiKey || '', adapter),
        signal: opts.signal,
        timeoutMs: 180_000
      })
      if (!r.ok) throw new Error(`[comfyui] 下载失败 ${r.status}`)
      const blob = await r.blob()
      return {
        blob,
        mimeType: blob.type || (opts.kind === 'video' ? 'video/mp4' : 'image/png')
      }
    }

    if (fileMeta) {
      const q = new URLSearchParams({
        filename: fileMeta.filename,
        subfolder: fileMeta.subfolder || '',
        type: fileMeta.type || 'output'
      })
      const viewUrl = `${base}/view?${q.toString()}`
      opts.onProgress?.('下载 ComfyUI 输出…')
      const doView = () => providerHttp(viewUrl, {
        method: 'GET',
        headers: buildAuthHeader(opts.apiKey || '', adapter),
        signal: opts.signal,
        timeoutMs: 180_000
      })
      let view = await doView()
      // 上游偶发 500，等 1 秒重试一次，并更新提示
      if (view.status === 500) {
        opts.onProgress?.('下载返回 500，1 秒后重试…')
        await new Promise((r) => setTimeout(r, 1000))
        opts.onProgress?.('正在重试下载 ComfyUI 输出…')
        view = await doView()
        if (view.ok) opts.onProgress?.('重试下载成功…')
      }
      if (!view.ok) {
        throw new Error(`[comfyui] /view 失败 ${view.status}`)
      }
      const blob = await view.blob()
      const name = fileMeta.filename.toLowerCase()
      const mime =
        blob.type ||
        (name.endsWith('.mp4')
          ? 'video/mp4'
          : name.endsWith('.webm')
            ? 'video/webm'
            : name.endsWith('.jpg') || name.endsWith('.jpeg')
              ? 'image/jpeg'
              : 'image/png')
      return { blob, mimeType: mime }
    }
    opts.onProgress?.('ComfyUI 生成中…')
  }
  throw new Error(opts.kind === 'video' ? '[comfyui] 等待结果超时（30 分钟）' : '[comfyui] 等待结果超时')
}

/** 对外入口：串行执行，避免并发提交压垮 ComfyUI。 */
export function comfyPromptGenerate(opts: Parameters<typeof doComfyPromptGenerate>[0]): Promise<{ blob: Blob; mimeType: string }> {
  return runComfySerial(() => doComfyPromptGenerate(opts))
}

export interface ConnectionTestResult {
  ok: boolean
  detail: string
}

/** 廉价连通性探测 */
export async function testEndpointConnection(
  kind: 'llm' | 'vision' | 'image' | 'tts' | 'video' | 'music',
  ep: EndpointLike
): Promise<ConnectionTestResult> {
  const base = trimSlash(ep.baseUrl || '')
  if (!base) return { ok: false, detail: '缺少接口地址' }

  try {
    if (kind === 'llm' || kind === 'vision') {
      const auth = buildAuthHeader(ep.apiKey || '', ep.adapter)
      const authValue = Object.values(auth)[0] || ''
      const modelsUrl = `${base}/models`
      // 1) 先试 /models（浏览器或本机无 CORS 时）
      try {
        const r = await fetch(modelsUrl, {
          headers: { Accept: 'application/json', ...auth },
          signal: timeoutSignal(12_000)
        })
        if (r.ok) return { ok: true, detail: `连通正常（GET ${modelsUrl} → ${r.status}）` }
        if (r.status === 401 || r.status === 403) {
          return { ok: false, detail: `地址可达但鉴权失败（${r.status}）` }
        }
      } catch {
        /* CORS / 网络：桌面端改走 llmFetch */
      }
      // 2) 桌面端：主进程 llmFetch 先 GET /models，失败再极小 chat/completions
      if (isDesktop()) {
        const api = desktop()
        if (typeof api.llmFetch !== 'function') {
          return { ok: false, detail: '桌面端缺少 llmFetch，请重启应用' }
        }
        try {
          const modelsRes = await api.llmFetch({
            url: modelsUrl,
            authorization: String(authValue || ''),
            body: '',
            timeoutMs: 15_000
          })
          if (modelsRes.ok) {
            return { ok: true, detail: `连通正常（GET /models → ${modelsRes.status}，经桌面通道探测 /models）` }
          }
        } catch {
          /* 旧主进程可能仍只允许 chat/completions，继续下面探测 */
        }
        const chatUrl = `${base}/chat/completions`
        try {
          const res = await api.llmFetch({
            url: chatUrl,
            authorization: String(authValue || ''),
            body: JSON.stringify({
              model: ep.model || 'gpt-4o-mini',
              messages: [{ role: 'user', content: 'ping' }],
              max_tokens: 1,
              temperature: 0
            }),
            timeoutMs: 25_000
          })
          if (res.ok) return { ok: true, detail: `连通正常（POST chat/completions → ${res.status}，经桌面通道）` }
          return {
            ok: false,
            detail: `chat/completions 返回 ${res.status} ${String(res.text || '').slice(0, 160)}`
          }
        } catch (e: any) {
          return { ok: false, detail: `桌面通道探测失败：${e?.message || e}` }
        }
      }
      return { ok: false, detail: `无法访问 ${modelsUrl}（可能被 CORS 拦截）。桌面端请用安装版以走主进程通道。` }
    }

    if (kind === 'image') {
      const adapterType = resolveImageAdapter(ep)
      if (adapterType === 'comfyui-prompt' || adapterType === 'comfyui-workflow') {
        const statsUrl = isAutodlHost(base)
          ? `${base.replace(/\/+$/, '')}/api/v1/comfyui/system_stats`.replace(
              /\/api\/v1\/comfyui\/api\/v1\/comfyui/,
              '/api/v1/comfyui'
            )
          : `${base}/system_stats`
        // autodl may not have system_stats — try and fall back
        const tryUrls = isAutodlHost(base)
          ? [`${trimSlash(base)}/api/v1/comfyui/system_stats`, `${trimSlash(base)}/`]
          : [`${base}/system_stats`, `${base}/object_info`, `${base}/`]
        for (const u of tryUrls) {
          try {
            const res = await providerHttp(u, {
              method: 'GET',
              headers: {
                Accept: 'application/json',
                ...buildAuthHeader(ep.apiKey || '', {
                  ...ep.adapter,
                  authPrefix: ep.adapter?.authPrefix ?? (isAutodlHost(base) ? '' : 'Bearer ')
                })
              },
              timeoutMs: 15_000
            })
            if (res.ok || res.status === 401 || res.status === 403) {
              return {
                ok: res.ok || res.status === 401 || res.status === 403,
                detail: res.ok
                  ? `连通正常（GET ${u} → ${res.status}）`
                  : `地址可达但鉴权失败（${res.status}），请检查 Token`
              }
            }
          } catch {
            /* try next */
          }
        }
        return { ok: false, detail: 'ComfyUI 探测失败：无法访问 system_stats / 根路径' }
      }
      const url = `${base}/models`
      try {
        const r = await fetch(url, {
          headers: {
            Accept: 'application/json',
            ...buildAuthHeader(ep.apiKey || '', ep.adapter)
          },
          signal: timeoutSignal(15_000)
        })
        if (r.ok) return { ok: true, detail: `连通正常（GET ${url} → ${r.status}）` }
        if (r.status === 401 || r.status === 403) {
          return { ok: false, detail: `地址可达但鉴权失败（${r.status}）` }
        }
        // 有的中转没有 /models，再试 OPTIONS/HEAD generations 不划算；当作「可能可用」
        return {
          ok: r.status < 500,
          detail: `/models 返回 ${r.status}，若接口无模型列表可忽略，直接试出图`
        }
      } catch (e: any) {
        return { ok: false, detail: `探测失败：${e?.message || e}` }
      }
    }

    if (kind === 'video') {
      const adapterType = resolveVideoAdapter(ep)
      if (adapterType === 'comfyui-prompt' || isLocalComfyHost(base)) {
        const res = await providerHttp(`${base}/system_stats`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...buildAuthHeader(ep.apiKey || '', ep.adapter)
          },
          timeoutMs: 15_000
        })
        if (res.ok) return { ok: true, detail: `连通正常（GET /system_stats → ${res.status}）` }
        return { ok: false, detail: `/system_stats 返回 ${res.status} ${await res.text().then((t) => t.slice(0, 120))}` }
      }
      // AutoDL 风格：用带鉴权的轻量请求；无公开 health 时验证 URL + Token 非空
      if (!ep.apiKey?.trim()) return { ok: false, detail: '缺少 AutoDL Token / API Key' }
      if (!ep.workflowId?.trim() && adapterType === 'comfyui-workflow') {
        return { ok: false, detail: '缺少工作流 ID（workflowId）' }
      }
      const root = isAutodlHost(base)
        ? `${trimSlash(base.replace(/\/api\/v1$/i, ''))}/api/v1/comfyui`
        : `${trimSlash(base)}/api/v1/comfyui`
      try {
        const res = await providerHttp(`${root}/system_stats`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...buildAuthHeader(ep.apiKey || '', {
              ...ep.adapter,
              authPrefix: ep.adapter?.authPrefix ?? ''
            })
          },
          timeoutMs: 15_000
        })
        if (res.ok) return { ok: true, detail: `连通正常（${res.status}）` }
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          return {
            ok: true,
            detail: `地址与鉴权通道可达（${res.status}）。AutoDL 若无 system_stats 属正常，配置已足够发起工作流。`
          }
        }
        return { ok: false, detail: `探测返回 ${res.status}` }
      } catch (e: any) {
        return {
          ok: Boolean(ep.apiKey && base),
          detail: `无法完成 HTTP 探测（${e?.message || e}）。已检查到地址与 Token 字段齐全。`
        }
      }
    }

    if (kind === 'tts' || kind === 'music') {
      if (!ep.apiKey?.trim()) return { ok: false, detail: '缺少 API Key' }
      return { ok: true, detail: '已检查地址与 Key 字段（该类型无统一廉价探测端点）' }
    }

    return { ok: false, detail: `不支持的类型 ${kind}` }
  } catch (e: any) {
    return { ok: false, detail: e?.message || String(e) }
  }
}

export function normalizeAdapterInput(raw: unknown): AdapterConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  const type = String(o.type || '').trim() as AdapterType
  const allowed: AdapterType[] = [
    'openai-compatible',
    'openai-images',
    'http-custom',
    'comfyui-workflow',
    'comfyui-prompt'
  ]
  const adapter: AdapterConfig = {}
  if (allowed.includes(type)) adapter.type = type
  if (o.path != null) adapter.path = String(o.path)
  if (o.pollPath != null) adapter.pollPath = String(o.pollPath)
  if (o.pollUrl != null) adapter.pollUrl = String(o.pollUrl)
  if (o.taskIdJsonPath != null) adapter.taskIdJsonPath = String(o.taskIdJsonPath)
  if (o.pollJsonPath != null) adapter.pollJsonPath = String(o.pollJsonPath)
  if (o.resultJsonPath != null) adapter.resultJsonPath = String(o.resultJsonPath)
  if (o.authHeader != null) adapter.authHeader = String(o.authHeader)
  if (o.authPrefix != null) adapter.authPrefix = String(o.authPrefix)
  if (o.workflowTemplate != null) adapter.workflowTemplate = String(o.workflowTemplate)
  const map = sanitizeInputMap(o.inputMap)
  if (map) adapter.inputMap = map
  if (o.headers && typeof o.headers === 'object') {
    adapter.headers = Object.fromEntries(
      Object.entries(o.headers as Record<string, unknown>).map(([k, v]) => [k, String(v)])
    )
  }
  return Object.keys(adapter).length ? adapter : undefined
}
