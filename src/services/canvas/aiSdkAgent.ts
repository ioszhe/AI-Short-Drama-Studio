/**
 * 画布智能体的模型核心：Vercel AI SDK。
 * 规划、追问和失败恢复都走 OpenAI 兼容的 chat/completions 工具调用。
 * 工具只负责把动作交回来，真正改画布仍由 toolRegistry 执行。
 */
import { streamText, tool, type ModelMessage } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { z } from 'zod'
import { desktop, isDesktop } from '@/services/desktop'
import { resolveProxyUrl } from '../../../shared/proxyMap'
import { getLlmConfig } from '@/services/ai/runtime'
import { finalAnswerText } from '@/services/ai/finalAnswer'
import { canvasVisionReady } from './agentMedia'
import type { AgentToolName } from './toolRegistry'

const text = z.string().describe('故事原文、提示词、续写方向或要记住的话')
const shotId = z.string().describe('分镜 id，例如 shot_xxx')
const subjectId = z.string().describe('人物 id')
const sceneId = z.string().describe('场景 id')
const nodeId = z.string().describe('画布节点 id')
const sourceNodeId = z.string().describe('上游节点 id。给某个节点往下接时必填')
const targetNodeId = z.string().describe('下游节点 id')
const nodeLabel = z.string().describe('节点显示名')
const visualPrompt = z.string().describe('静帧画面')
const imagePrompt = z.string().describe('实际出图提示词')
const videoPrompt = z.string().describe('视频动态提示词：起幅、动作、运镜、落幅')
const voiceover = z.string().describe('口播，写成「人物名：台词」')
const duration = z.number().describe('秒数')
const cameraMovement = z.enum(['static', 'push', 'pull', 'pan', 'tilt', 'orbit']).describe('运镜')
const extractStage = z.enum(['subjects', 'scenes', 'shots']).describe('只提炼这一步')
const regenerate = z.boolean().optional().describe('用户明确要求重做已有素材时为 true；默认仅补缺。不得为依赖补齐开启重做')

function canvasTool(description: string, shape: Record<string, z.ZodType>) {
  return tool({
    description,
    inputSchema: z.object(shape)
  })
}

export const studioAgentTools = {
  seed_script: canvasTool('把用户这几轮的故事原文写入剧本草稿。新故事必须先走这一步。', { text }),
  generate_play: canvasTool('根据草稿写完整 Markdown 剧本。不要同时提炼人物或分镜。', { text: text.optional() }),
  continue_play: canvasTool('在已有剧本后面续写，保留已有场次。', { text: text.optional() }),
  extract_cast: canvasTool('从剧本提取人物、场景或分镜文本，不画图。只有明确重新提取才指定 extractStage；重画图片禁止使用。', { extractStage: extractStage.optional() }),
  set_visual_style: canvasTool('修改当前项目全局画风，后续人物、场景和分镜沿用。text 只写用户确认的新画风；不改剧本、不自动生成素材。', { text }),
  generate_storyboard: canvasTool('兼容旧工具名：实际写完整剧本，不拆节点。提炼请用 extract_cast。', {}),
  approve_play: canvasTool('用户确认剧本通过后，打开下游生成。', {}),
  revise_shot: canvasTool('修改某一个分镜的画面、视频提示词、口播或时长。', {
    shotId,
    visualPrompt: visualPrompt.optional(),
    imagePrompt: imagePrompt.optional(),
    videoPrompt: videoPrompt.optional(),
    voiceover: voiceover.optional(),
    duration: duration.optional(),
    cameraMovement: cameraMovement.optional()
  }),
  generate_sheet: canvasTool('给一个人物出设计图。', { subjectId }),
  generate_all_sheets: canvasTool('补齐人物设计图；用户要求重画现有人物图时传 regenerate:true。', { regenerate }),
  generate_scene: canvasTool('给一个场景出锚点图。', { sceneId }),
  generate_all_scenes: canvasTool('补齐场景锚点图；用户要求重画现有场景图时传 regenerate:true。', { regenerate }),
  generate_shot_board: canvasTool('给一个分镜出故事看板。', { shotId, regenerate }),
  generate_all_boards: canvasTool('补齐缺少的故事看板。', { regenerate }),
  generate_shot_image: canvasTool('给一个分镜出关键帧。', { shotId, regenerate }),
  generate_all_images: canvasTool('补齐缺少的分镜关键帧。', { regenerate }),
  generate_shot_frames: canvasTool('给一个分镜画起始帧和结束帧。', { shotId, regenerate }),
  generate_all_frames: canvasTool('补齐所有需要首尾帧的镜头。', { regenerate }),
  generate_video: canvasTool('给一个分镜出视频。', { shotId, regenerate }),
  generate_all_videos: canvasTool('补齐还没有视频的分镜。', { regenerate }),
  generate_audio: canvasTool('给一个分镜出口播。', { shotId, regenerate }),
  generate_all_audio: canvasTool('补齐还没有口播的分镜。', { regenerate }),
  sync_canvas: canvasTool('按当前剧本把画布节点对齐。', {}),
  focus_node: canvasTool('把画布视野移到某个节点。', { nodeId }),
  create_image_node: canvasTool('新建一个自由图片节点。要接在某个节点后面时带上 sourceNodeId。', {
    text,
    sourceNodeId: sourceNodeId.optional()
  }),
  create_video_node: canvasTool('新建一个自由视频节点。要接在某个节点后面时带上 sourceNodeId。', {
    text,
    duration: duration.optional(),
    sourceNodeId: sourceNodeId.optional()
  }),
  connect_nodes: canvasTool('把两个已有节点连起来，上游产出作为下游参考。', { sourceNodeId, targetNodeId }),
  delete_node: canvasTool('删除一个自由图片或视频节点。', { nodeId }),
  arrange_canvas: canvasTool('重新整理画布布局。', {}),
  check_project: canvasTool('检查项目缺了什么，不生成新内容。', {}),
  update_node: canvasTool('修改图片/视频节点；也支持 subject:人物id、scene:场景id 的完整图片提示词(text)。修改后用 run_node 生成，不要重新提取剧本。', {
    nodeId,
    text: text.optional(),
    nodeLabel: nodeLabel.optional(),
    duration: duration.optional()
  }),
  run_node: canvasTool('运行画布上已有的节点。新建节点要等下一轮拿到真实 id 再运行。', { nodeId }),
  optimize_node_prompt: canvasTool('优化一个自由节点的提示词，不直接出图。', {
    nodeId,
    text: text.optional()
  }),
  inspect_canvas_image: canvasTool('只读查看画布节点的真实图片。不确定某张图画了什么、能否和角色资料对应时调用；指定 referenceIndex=1 表示参考图1，不填则看节点当前图片。先看图，再根据返回证据安排修改，不得猜身份。', {
    nodeId, referenceIndex: z.number().int().positive().optional(), text: text.optional()
  }),
  continue_from_video_tail: canvasTool('从已生成视频的实际最后一帧续拍：创建一个相连的视频节点、带上末帧并写续拍提示词，不提交生成。只在用户明确说用尾帧继续拍时调用。', { nodeId, text: text.optional() }),
  remember: canvasTool('记下用户说的长期偏好。', { text }),
  forget: canvasTool('忘掉一条记忆。', { text })
}

const TOOL_NAMES = new Set<string>(Object.keys(studioAgentTools))

function studioChatModel() {
  const { baseUrl, apiKey, model } = getLlmConfig()
  if (!baseUrl || !apiKey || !model) {
    throw new Error('还没配语言模型的地址、密钥或模型名，请到设置里补上')
  }
  // AI SDK 内部用 new URL(baseURL + path) 构造请求，相对 baseURL 会抛 Invalid URL。
  // 桌面端直接解析成真实绝对地址（与主进程共用 shared/proxyMap 同一份映射）；
  // web 端补 location.origin 走同源 vite 代理。
  const raw = baseUrl.replace(/\/+$/, '')
  const baseURL = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)
    ? raw
    : isDesktop()
      ? resolveProxyUrl(raw)
      : `${location.origin}${raw}`
  const provider = createOpenAICompatible({
    name: 'studio',
    baseURL,
    apiKey,
    fetch: studioLlmFetch
  })
  return provider.chatModel(model)
}

/** 设置里选了思考等级（low/high/max）时，作为 reasoning_effort 发给 OpenAI 兼容网关；default/off 不传档位。 */
function reasoningEffortOptions(): { providerOptions?: Record<string, { reasoningEffort: string }> } {
  const { reasoningEffort } = getLlmConfig()
  return reasoningEffort === 'low' || reasoningEffort === 'high' || reasoningEffort === 'max'
    ? { providerOptions: { openaiCompatible: { reasoningEffort } } }
    : {}
}

/** Off（关闭思考）：给请求体注入 chat_template_kwargs.enable_thinking=false（vLLM + Qwen3 系模板的标准关法）。 */
function applyThinkingGate(body: string): string {
  if (getLlmConfig().reasoningEffort !== 'off') return body
  try {
    const obj = JSON.parse(body) as Record<string, unknown> | null
    if (obj && Array.isArray(obj.messages)) {
      obj.chat_template_kwargs = { ...(obj.chat_template_kwargs as object | undefined), enable_thinking: false }
      return JSON.stringify(obj)
    }
  } catch {}
  return body
}

async function studioLlmFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init)
  if (request.signal.aborted) throw new DOMException('任务已取消', 'AbortError')
  const body = request.method === 'GET' ? '' : applyThinkingGate(await request.text())
  if (!isDesktop() || typeof desktop().llmFetch !== 'function') {
    // Web 直连：Off 档注入后的 body 也要发出去，原样透传会丢掉 chat_template_kwargs
    return fetch(
      new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: body || undefined,
        signal: request.signal
      })
    )
  }
  const res = await desktop().llmFetch({
    url: request.url,
    authorization: request.headers.get('authorization') || '',
    body,
    timeoutMs: 3_600_000
  })
  if (request.signal.aborted) throw new DOMException('任务已取消', 'AbortError')
  return new Response(res.text, {
    status: res.status,
    headers: { 'content-type': 'application/json' }
  })
}

function jsonPlan(textValue: string): { say: string; actions: Record<string, unknown>[] } {
  const start = textValue.indexOf('{')
  const end = textValue.lastIndexOf('}')
  if (start < 0 || end <= start) return { say: textValue.trim(), actions: [] }
  try {
    const obj = JSON.parse(textValue.slice(start, end + 1)) as { say?: unknown; actions?: unknown }
    const actions = Array.isArray(obj.actions)
      ? obj.actions.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      : []
    return { say: String(obj.say || textValue.trim() || ''), actions }
  } catch {
    return { say: textValue.trim(), actions: [] }
  }
}

const THINK_TAG_OPEN = /<(think|thinking|reasoning|analysis)\b[^>]*>/i

/**
 * 流式切分正文与思考内容：模型常把推理过程包在 <think>…</think> 里混进正文
 * （语义与 finalAnswerText 的剥离规则一致，未闭合的标签视为全思考）。
 * 分块到达时可能把标签切成几段，用缓冲 + 回吐处理边界。
 */
export function createThinkSplitter(
  onAnswer: (chunk: string) => void,
  onReasoning?: (chunk: string) => void
) {
  let buf = ''
  let inTag: string | null = null
  const emitAnswer = (chunk: string) => { if (chunk) onAnswer(chunk) }
  const emitReasoning = (chunk: string) => { if (chunk) onReasoning?.(chunk) }

  function feed(chunk: string) {
    buf += chunk
    for (;;) {
      if (inTag) {
        const close = buf.indexOf(`</${inTag}`)
        if (close >= 0) {
          const end = buf.indexOf('>', close)
          if (end < 0) break // 闭合标签只到了一半，等下一个分块
          emitReasoning(buf.slice(0, close))
          buf = buf.slice(end + 1)
          inTag = null
          continue
        }
        // 可能是半个 </thi…，先扣住再等
        const hold = buf.lastIndexOf('</')
        if (hold >= 0 && buf.length - hold < 24) {
          emitReasoning(buf.slice(0, hold))
          buf = buf.slice(hold)
          break
        }
        emitReasoning(buf)
        buf = ''
        break
      }
      const open = buf.match(THINK_TAG_OPEN)
      if (open && open.index !== undefined) {
        emitAnswer(buf.slice(0, open.index))
        buf = buf.slice(open.index + open[0].length)
        inTag = open[1].toLowerCase()
        continue
      }
      // 可能是半个 <thi…，先扣住再等
      const hold = buf.lastIndexOf('<')
      if (hold >= 0 && buf.length - hold < 24) {
        emitAnswer(buf.slice(0, hold))
        buf = buf.slice(hold)
        break
      }
      emitAnswer(buf)
      buf = ''
      break
    }
  }

  function flush() {
    if (!buf) return
    if (inTag) emitReasoning(buf)
    else emitAnswer(buf)
    buf = ''
  }

  return { feed, flush }
}

export async function planStudioActions(options: {
  system: string
  messages: ModelMessage[]
  temperature?: number
  maxOutputTokens?: number
  timeoutMs?: number
  signal?: AbortSignal
  /** 问答时关掉工具，只返回正文。 */
  tools?: boolean
  onlyInspect?: boolean
  /** 正文增量回调：流式返回文本时逐段触发（传了才算流式消费）。 */
  onDelta?: (chunk: string) => void
  /** 思考内容增量回调：模型 reasoning 分量或正文里的 <think>…</think>。 */
  onReasoning?: (chunk: string) => void
}): Promise<{ say: string; actions: Record<string, unknown>[]; done: boolean }> {
  const available = options.onlyInspect ? ['inspect_canvas_image'] : [...TOOL_NAMES]
  const useTools = options.tools !== false
  const enabled = new Set(useTools ? available.filter(name => name !== 'inspect_canvas_image' || canvasVisionReady()) : [])
  const tools = Object.fromEntries(Object.entries(studioAgentTools).filter(([name]) => enabled.has(name)))
  const result = streamText({
    model: studioChatModel(),
    ...reasoningEffortOptions(),
    system: options.system,
    messages: options.messages,
    ...(enabled.size ? { tools, toolChoice: 'auto' as const } : {}),
    temperature: options.temperature ?? 0.2,
    maxOutputTokens: options.maxOutputTokens ?? 32768,
    abortSignal: options.signal,
    timeout: options.timeoutMs ?? 3_600_000,
    maxRetries: 1
  })

  // 消费流：边收边把增量抛给调用方，流结束后再取工具调用
  // 只传 onReasoning（干活路径规划时不流式上屏 JSON 正文）也要消费 fullStream，
  // 否则原生 reasoning 分量会被 consumeStream() 吞掉
  if (options.onDelta || options.onReasoning) {
    const splitter = options.onDelta ? createThinkSplitter(options.onDelta, options.onReasoning) : null
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') splitter?.feed(part.text)
      else if (part.type === 'reasoning-delta') options.onReasoning?.(part.text)
    }
    splitter?.flush()
  } else {
    await result.consumeStream()
  }

  const answer = finalAnswerText(await result.text)
  const calls = (await result.toolCalls).filter(
    (call) => enabled.has(call.toolName) && !(call as { invalid?: boolean }).invalid
  )
  if (!calls.length) {
    if (!answer) throw new Error('语言模型未返回正式回答或有效工具调用，思考过程不会用于执行任务。请重试或切换模型。')
    const parsed = jsonPlan(answer)
    const known = parsed.actions.filter((action) => enabled.has(String(action.tool || '')))
    return {
      say: (known.length ? parsed.say : answer).trim(),
      actions: known,
      done: known.length === 0
    }
  }
  return {
    say: answer || '好的，我来做。',
    actions: calls.map((call) => {
      const input = call.input && typeof call.input === 'object' ? (call.input as Record<string, unknown>) : {}
      return { tool: call.toolName as AgentToolName, ...input }
    }),
    done: false
  }
}
