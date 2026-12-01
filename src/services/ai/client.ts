/**
 * AI 服务通用 client
 */

export type { AIMode } from '@/stores/settings'
export { getAIMode } from './runtime'

import { desktop, isDesktop } from '@/services/desktop'
import { parseJsonRobust } from '@/utils/jsonRepair'
import { finalAnswerText } from './finalAnswer'
import { mockLLM } from './mock'
import { getAIMode, getEffectiveReasoningEffort, getLlmConfig, getVisionConfig } from './runtime'

/** 统一输出上限：所有 LLM 请求固定发 32768，不再按调用场景压小。 */
const MAX_OUTPUT_TOKENS = 32_768

export type LLMContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | LLMContentPart[]
}

export interface LLMRequest {
  messages: LLMMessage[]
  provider?: 'llm' | 'vision'
  /** 覆盖设置页模型，例如视频复刻用 qwen3.8-max */
  model?: string
  temperature?: number
  maxTokens?: number
  /** 长文调用仍显式发送宽松输出上限：部分中继网关（如 Chat001）在请求未带 max_tokens 时默认只给 2000，推理模型会把预算全部花在思考上，返回空回复。 */
  useProviderOutputLimit?: boolean
  jsonMode?: boolean
  /** 豆包会先思考再回答。只要正文时关掉，直接返回文本。 */
  disableThinking?: boolean
  /** 抓包调试留档原始请求体（含思考等级参数），返回 { url, body } 供调用方原样显示/复制。 */
  onDebugRequest?: (info: { url: string; body: string }) => void
  /** 流式思考增量回调：web 走 SSE 实时逐块，桌面整包路径结束后一次性回调。 */
  onReasoning?: (chunk: string) => void
  /** 流式正文增量回调（提炼阶段的 JSON 等模型原始输出，仅供 UI 展示）。 */
  onContent?: (chunk: string) => void
  signal?: AbortSignal
  timeoutMs?: number
}

export interface LLMResponse {
  content: string
  model: string
  finishReason?: string
  /** 模型思考过程（正文外的 reasoning），不进 content。 */
  reasoning?: string
  /** 本次请求的兜底提示（例如网关不认思考等级参数、已自动去掉重试）。 */
  warning?: string
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
}

export function messageText(content: LLMMessage['content']): string {
  if (typeof content === 'string') return content
  return content
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map((p) => p.text)
    .join('\n')
}

function isValidJsonOutput(text: string): boolean {
  if (!text.trim()) return false
  try {
    parseJsonRobust(text)
    return true
  } catch {
    return false
  }
}

function hasImageParts(messages: LLMMessage[]): boolean {
  return messages.some(
    (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url')
  )
}

function isRetryableNetwork(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '')
  return /Failed to fetch|NetworkError|ERR_NETWORK|ERR_CONNECTION|ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|net::ERR|socket hang up|fetch failed|连不上语言模型/i.test(
    msg
  )
}

function shouldRetryHttp(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504
}

function llmHttpError(status: number, detail: string, baseUrl: string, provider?: string): Error {
  let host = baseUrl
  try { host = new URL(baseUrl).host } catch { /* keep configured URL */ }
  const source = provider === 'vision' ? '视觉模型' : '语言模型'
  if (status === 401) {
    return new Error(`[${source}] 401 鉴权失败（${host}）：当前 API Key 无效、已过期，或不属于这个接口地址。${detail ? `\n${detail}` : ''}`)
  }
  return new Error(`[LLM] ${status} ${detail}`)
}

function stripRemoteMethod(msg: string): string {
  return msg.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim()
}

function friendlyNetworkError(e: unknown): Error {
  const msg = stripRemoteMethod(e instanceof Error ? e.message : String(e ?? ''))
  if (/连不上语言模型/.test(msg)) return new Error(msg)
  return new Error('连不上语言模型（网络中断或被页面拦截）。请检查网络后点右侧重试。')
}

async function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new DOMException('任务已取消', 'AbortError')
  let onAbort: (() => void) | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        onAbort = () => reject(new DOMException('任务已取消', 'AbortError'))
        signal.addEventListener('abort', onAbort, { once: true })
      })
    ])
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort)
  }
}

type LlmHttpResult = {
  ok: boolean
  status: number
  errText: string
  json: () => Promise<any>
}

/** 把图片压成 JPEG data URL，避免多模态请求过大（最多约 1280 边） */
export async function blobToChatImageUrl(
  blob: Blob,
  maxEdge = 1280,
  quality = 0.82
): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法压缩产品图')
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', quality)
}

const llmSerialQueues = new Map<string, Promise<unknown>>()

/** chat/xx（Chat001 中继）与远端 vLLM 单模型（huihui-27b/heretic-9b）不支持并发：同模型请求串行排队执行，其他模型不受影响。 */
const SERIAL_MODEL_RE = /^chat\/|^(huihui-27b|heretic-9b)$/

/** 思考等级参数被网关拒绝且去掉重发仍失败时，在报错里点名原因，免得用户以为请求参数写错了。 */
function effortAwareError(err: unknown, note?: string): unknown {
  if (!note || !(err instanceof Error)) return err
  err.message = `${err.message}（${note}）`
  return err
}

export function callLLM(req: LLMRequest): Promise<LLMResponse> {
  const model = req.model?.trim() || (req.provider === 'vision' ? getVisionConfig() : getLlmConfig()).model
  if (!SERIAL_MODEL_RE.test(model)) return callLLMOnce(req)
  const prev = llmSerialQueues.get(model) ?? Promise.resolve()
  const next = prev.then(() => callLLMOnce(req), () => callLLMOnce(req))
  llmSerialQueues.set(model, next.then(() => undefined, () => undefined))
  return next
}

async function callLLMOnce(req: LLMRequest): Promise<LLMResponse> {
  if (getAIMode() === 'mock') {
    return mockLLM(req)
  }

  const { abortableDelay, controlledSignal, isAbortError, llmAbortError, throwIfAborted } =
    await import('./abort')
  const timeoutMs = req.timeoutMs ?? 3_600_000
  const control = controlledSignal(req.signal, timeoutMs)
  const { baseUrl, apiKey, model: cfgModel } =
    req.provider === 'vision' ? getVisionConfig() : getLlmConfig()
  // 思考等级只对语言模型生效（视觉接入走自己的配置，读不到该字段）。
  const reasoningEffort = req.provider === 'vision' ? undefined : getEffectiveReasoningEffort()
  const model = req.model?.trim() || cfgModel

  if (!baseUrl || !apiKey) {
    const label = req.provider === 'vision' ? '视觉模型' : 'LLM'
    throw new Error(`[AI] 真实模式但没配 ${label} 地址或密钥，请到设置页配置`)
  }

  const withImages = hasImageParts(req.messages)
  const body: Record<string, unknown> = {
    model,
    messages: req.messages,
    temperature: req.temperature ?? 0.7
  }
  /** 输出上限统一放开为 32768：不再按调用场景压小，防止推理模型把预算花在思考上或长文被截断。网关拒绝过大值时自动减半重试。 */
  body.max_tokens = MAX_OUTPUT_TOKENS
  // 流式请求：长思考时非流式整包等待容易被网关/代理掐断；SSE 持续有数据可保活。
  // 响应在 postOnce 里聚合回伪 JSON，后续解析代码零改动。
  body.stream = true
  if (req.jsonMode) {
    body.response_format = { type: 'json_object' }
  }
  if (req.disableThinking && /volces\.com|doubao/i.test(`${baseUrl} ${model}`)) {
    body.thinking = { type: 'disabled' }
  }
  // 思考等级：与画布智能体同语义。low/high/max 发 reasoning_effort；off 关闭思考（Qwen3 系模板）；
  // default/缺省不传，模型自己决定。视觉接入走自己的配置，没有该字段时等于 default。
  if (reasoningEffort === 'low' || reasoningEffort === 'high' || reasoningEffort === 'max') {
    body.reasoning_effort = reasoningEffort
  } else if (reasoningEffort === 'off') {
    body.chat_template_kwargs = { enable_thinking: false }
  }

  /** 思考等级参数被网关拒绝后的提示，返回给上层用于提示用户。 */
  let effortRejectNote: string | undefined

  const url = `${String(baseUrl).replace(/\/+$/, '')}/chat/completions`

  /** SSE 聚合器：逐行喂 delta，拼出伪 JSON（{choices:[{message:{content},finish_reason}],model,usage,reasoning}），
   *  让非流式解析代码原样复用；reasoning_content/reasoning 增量聚合并经 onReasoning 实时回调，不混进正文。 */
  const createSseAgg = (onReasoning?: (chunk: string) => void, onContent?: (chunk: string) => void) => {
    let content = ''
    let reasoning = ''
    let finish: string | undefined
    let aggModel: string | undefined
    let usage: unknown
    const feed = (line: string) => {
      const t = line.trim()
      if (!t.startsWith('data:')) return
      const chunk = t.slice(5).trim()
      if (!chunk || chunk === '[DONE]') return
      try {
        const j = JSON.parse(chunk) as {
          model?: string
          usage?: unknown
          choices?: Array<{ delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown }; finish_reason?: string }>
        }
        aggModel = aggModel || j.model
        usage = j.usage || usage
        const choice = j.choices?.[0]
        const delta = choice?.delta
        if (typeof delta?.content === 'string') {
          content += delta.content
          if (onContent) onContent(delta.content)
        }
        const r = typeof delta?.reasoning_content === 'string' ? delta.reasoning_content : typeof delta?.reasoning === 'string' ? delta.reasoning : ''
        if (r && onReasoning) onReasoning(r)
        if (r) reasoning += r
        if (choice?.finish_reason) finish = choice.finish_reason
      } catch {
        // 非 JSON 行（注释/空行）跳过
      }
    }
    const result = (): Record<string, unknown> => ({
      model: aggModel,
      usage,
      reasoning,
      choices: [{ message: { content }, finish_reason: finish }]
    })
    return { feed, result }
  }

  /** 整包 SSE 文本一次性聚合（桌面 llmFetch 路径）；onReasoning/onContent 结束后回调全量。 */
  const sseAggregate = (
    text: string,
    onReasoning?: (chunk: string) => void,
    onContent?: (chunk: string) => void
  ): Record<string, unknown> => {
    const agg = createSseAgg(onReasoning, onContent)
    for (const line of text.split('\n')) agg.feed(line)
    return agg.result()
  }

  /** 思考等级相关字段：本网关实际发出去的那几个 key，用于失败时判断是不是档位参数不被认。 */
  const effortKeysIn = (payload: Record<string, unknown>) =>
    ['reasoning_effort', 'chat_template_kwargs', 'thinking'].filter((k) => k in payload)

  /** 思考等级参数被网关拒绝（400/422 且报错点名这些字段）时，去掉参数重发一次：
   *  非推理模型 / 老版中继不认 reasoning_effort、返回 {"error":"Unsupported param: none"} 之类不会让整次调用失败。 */
  const isEffortReject = (status: number, errText: string, payload: Record<string, unknown>) =>
    (status === 400 || status === 422 || status === 500) &&
    effortKeysIn(payload).length > 0 &&
    /reasoning|reasoning_effort|effort|thinking|chat_template|unsupported|not supported|unknown|unexpected param|invalid value|extra field|unrecognized/i.test(
      errText
    )

  const postOnce = async (
    payload: Record<string, unknown>,
    signal = control.signal,
    onReasoning?: (chunk: string) => void,
    onContent?: (chunk: string) => void
  ): Promise<LlmHttpResult> => {
    const payloadBody = JSON.stringify(payload)
    if (req.onDebugRequest) {
      try {
        req.onDebugRequest({ url, body: payloadBody })
      } catch {
        // 调试回调异常不影响主流程
      }
    }
    const authorization = `Bearer ${apiKey}`
    if (isDesktop() && typeof desktop().llmFetch === 'function') {
      const res = await withAbort(
        desktop().llmFetch({
          url,
          authorization,
          body: payloadBody,
          timeoutMs
        }),
        signal
      )
      return {
        ok: res.ok,
        status: res.status,
        errText: res.ok ? '' : res.text,
        json: async () =>
          payload.stream
            ? sseAggregate(res.text || '', onReasoning, onContent)
            : JSON.parse(res.text || '{}')
      }
    }
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorization
      },
      body: payloadBody,
      signal
    })
    const errText = resp.ok ? '' : await resp.text()
    // web 流式路径：带 onReasoning/onContent 时逐块读 SSE，思考与正文增量实时回调（连接持续有数据，天然保活）。
    if (payload.stream && resp.ok && (onReasoning || onContent) && resp.body) {
      const agg = createSseAgg(onReasoning, onContent)
      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          const lines = buf.split('\n')
          buf = lines.pop() ?? ''
          for (const line of lines) agg.feed(line)
        }
        if (buf) agg.feed(buf)
      } catch (e) {
        // 读流中断交给上层按网络错误重试
        throw e
      }
      return { ok: true, status: resp.status, errText: '', json: async () => agg.result() }
    }
    return {
      ok: resp.ok,
      status: resp.status,
      errText,
      json: () => (payload.stream && resp.ok ? resp.text().then((t) => sseAggregate(t, onReasoning, onContent)) : resp.json())
    }
  }

  const post = async (
    payload: Record<string, unknown>,
    signal = control.signal
  ): Promise<LlmHttpResult> => {
    let last: unknown
    for (let attempt = 0; attempt < 3; attempt++) {
      throwIfAborted(signal)
      try {
        const result = await postOnce(payload, signal, req.onReasoning, req.onContent)
        if (result.ok || !shouldRetryHttp(result.status) || attempt === 2) return result
        last = new Error(`[LLM] ${result.status} ${result.errText}`)
      } catch (e) {
        last = e
        if (isAbortError(e) || !isRetryableNetwork(e) || attempt === 2) throw e
      }
      await abortableDelay(700 * (attempt + 1), signal)
    }
    throw last instanceof Error ? last : new Error(String(last ?? '语言模型请求失败'))
  }

  try {
    let { ok, status, errText, json } = await post(body)
    // 思考等级参数兜底：网关嫌弃 reasoning_effort / chat_template_kwargs 时去掉再发，别让整次对话挂掉。
    if (!ok && isEffortReject(status, errText, body)) {
      const degraded = effortKeysIn(body).join('、')
      delete body.reasoning_effort
      delete body.chat_template_kwargs
      delete body.thinking
      effortRejectNote = `网关不认思考等级参数（${degraded}），已去掉后重试`
      ;({ ok, status, errText, json } = await post(body))
    }
    // 网关拒绝过大的 max_tokens 时自动减半重试（32768 → 16384 → 8192）。
    while (!ok && Number(body.max_tokens) > 8192 && /max.?tokens|context.?length|too.?large|exceed/i.test(errText)) {
      body.max_tokens = Math.floor(Number(body.max_tokens) / 2)
      ;({ ok, status, errText, json } = await post(body))
    }
    if (
      !ok &&
      body.response_format &&
      (/response_format|json_object/i.test(errText) ||
        (req.provider === 'vision' && withImages && status === 400))
    ) {
      delete body.response_format
      ;({ ok, status, errText, json } = await post(body))
    }
    if (
      !ok &&
      req.provider === 'vision' &&
      withImages &&
      /Unexpected item type in content|does not support.*image|image.*not supported/i.test(errText)
    ) {
      throw new Error(
        `当前视觉模型不支持看图。请到设置页把「视觉理解」换成能看图的模型。`
      )
    }
    if (!ok && body.thinking && /thinking|unknown|unexpected|extra|invalid/i.test(errText)) {
      delete body.thinking
      ;({ ok, status, errText, json } = await post(body))
    }
    if (!ok) throw effortAwareError(llmHttpError(status, errText, baseUrl, req.provider), effortRejectNote)
    let data = await json()
    let content = finalAnswerText(data.choices?.[0]?.message?.content)
    if (!content.trim() && body.response_format) {
      delete body.response_format
      ;({ ok, status, errText, json } = await post(body))
      if (!ok) throw effortAwareError(llmHttpError(status, errText, baseUrl, req.provider), effortRejectNote)
      data = await json()
      content = finalAnswerText(data.choices?.[0]?.message?.content)
    }
    if (req.jsonMode && !isValidJsonOutput(content)) {
      const followControl = controlledSignal(req.signal, timeoutMs)
      try {
        const follow = {
          ...body,
          temperature: 0,
          messages: [
            ...req.messages,
            ...(content.trim() ? ([{ role: 'assistant', content }] as LLMMessage[]) : []),
            {
              role: 'user',
              content:
                '上一次只写了思考过程，没有 JSON。现在从第一个字符开始只输出一个 JSON 对象，禁止解释、禁止思考过程。必须以 { 开头、以 } 结尾。'
            }
          ]
        }
        ;({ ok, status, errText, json } = await post(follow, followControl.signal))
        if (ok) {
          data = await json()
          const next = finalAnswerText(data.choices?.[0]?.message?.content)
          if (next.trim()) content = next
        }
      } finally {
        followControl.cleanup()
      }
    }
    if (!content) throw new Error(data.choices?.[0]?.finish_reason === 'length'
      ? '模型用完了输出额度，但未返回正式答案。请提高网关的输出额度或换用模型。'
      : '模型未返回正式答案；思考过程不会作为正文使用。请重试或切换模型。')
    const reasoningText = String(
      data.reasoning ??
        data.choices?.[0]?.message?.reasoning_content ??
        data.choices?.[0]?.message?.reasoning ??
        ''
    ).trim()
    return {
      content,
      model: data.model ?? model,
      finishReason: data.choices?.[0]?.finish_reason ?? undefined,
      reasoning: reasoningText || undefined,
      warning: effortRejectNote,
      usage: data.usage
        ? {
            promptTokens: data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens
          }
        : undefined
    }
  } catch (e) {
    if (control.signal.aborted || isAbortError(e)) {
      throw llmAbortError(e, control.signal, timeoutMs)
    }
    if (isRetryableNetwork(e)) throw friendlyNetworkError(e)
    const stripped = stripRemoteMethod(e instanceof Error ? e.message : String(e ?? ''))
    if (e instanceof Error && stripped !== e.message) throw new Error(stripped)
    throw e
  } finally {
    control.cleanup()
  }
}
