export function normalizeRouterBaseUrl(value: string): string {
  const raw = value.trim()
  // 同源代理相对地址（/__proxy/<短名>/...）直接放行：web 模式浏览器同源 fetch 可用，
  // 桌面端由主进程 resolveProxyUrl 解析成真实地址。与绝对地址一样清掉尾斜杠和多余端点后缀。
  if (/^\/__proxy\//i.test(raw)) {
    return raw.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/i, '')
  }
  let url: URL
  try { url = new URL(raw) } catch { throw new Error('请输入完整的 Base URL，例如 https://api.example.com/v1') }
  if (url.username || url.password || url.search || url.hash) throw new Error('Base URL 不应包含账号、密钥、查询参数或片段')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/i.test(url.hostname))) {
    throw new Error('远程接口请使用 HTTPS；本机接口可使用 HTTP')
  }
  const path = url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/i, '')
  return url.origin + (path || '/v1')
}
