/**
 * 同源代理映射：vite dev/preview 与 Electron 主进程共用同一份，避免两处漂移。
 *
 * 浏览器/web 模式走 vite 的 server.proxy（见 vite.config.ts），用 /__proxy/<短名>/<原路径>
 * 同源代理绕开 CORS；桌面端打包后加载 aicut-app://app/index.html，没有 vite 服务，
 * 渲染层传入的相对地址需在主进程解析成真实绝对地址再发请求。
 */

export const CORS_PROXY_TARGETS: Record<string, string> = {
  '/__proxy/aigc': 'https://gate-sg.s1-stg.top',
  // ComfyUI 换用 gate 域名后，同样走同源代理绕开 CORS
  '/__proxy/gate': 'https://gate-sg.s1-stg.top',
  '/__proxy/ark': 'https://ark.cn-beijing.volces.com',
  '/__proxy/deepseek': 'https://api.deepseek.com',
  '/__proxy/dashscope': 'https://dashscope.aliyuncs.com',
  '/__proxy/minimax': 'https://api.minimaxi.com',
  '/__proxy/autodl': 'https://autodl.art',
  // /__proxy/magpie → http://127.0.0.1:3425；magpie 不给 OPTIONS 预检，浏览器直连必被 CORS 拦
  '/__proxy/magpie': 'http://127.0.0.1:3425'
}

/** aigc/gate 两个短名指向网关，网关把 ComfyUI 挂在 /aigc001 下，需兜底补全。 */
const AIGC_GATE_PREFIXES = new Set(['/__proxy/aigc', '/__proxy/gate'])

const ABSOLUTE_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i

/**
 * 把 /__proxy/<短名>/<原路径> 形式的相对地址解析成真实绝对地址。
 * 已是 http(s):// 等绝对地址的原样放行；非 /__proxy/ 前缀的相对路径不处理，返回原值。
 * 解析规则与 vite.config.ts 的 proxy rewrite 完全一致（含 aigc/gate 的 /aigc001 兜底补全）。
 */
export function resolveProxyUrl(raw: string): string {
  const url = (raw || '').trim()
  if (!url) return url
  if (ABSOLUTE_RE.test(url)) return url

  // 分离 query/hash，只对 pathname 做映射
  const m = url.match(/^([^?#]*)([?#].*)?$/)
  const pathPart = m?.[1] ?? url
  const suffix = m?.[2] ?? ''

  let matchedPrefix: string | undefined
  for (const prefix of Object.keys(CORS_PROXY_TARGETS)) {
    if (pathPart === prefix || pathPart.startsWith(prefix + '/')) {
      matchedPrefix = prefix
      break
    }
  }
  if (!matchedPrefix) return url

  const target = CORS_PROXY_TARGETS[matchedPrefix]
  let rest = pathPart.slice(matchedPrefix.length)
  if (rest === '') rest = '/'

  // 网关把 ComfyUI 挂在 /aigc001 下（旧 IP 与 gate 域名同源服务）。若前端 baseUrl
  // 丢了这段后缀（旧配置或注入时序问题），这里兜底补上，避免 /upload/image 打到根路径返回 403。
  if (AIGC_GATE_PREFIXES.has(matchedPrefix) && !/^\/aigc001(\/|$)/i.test(rest)) {
    rest = '/aigc001' + (rest === '/' ? '' : rest)
  }

  const base = target.replace(/\/+$/, '')
  return `${base}${rest}${suffix}`
}
