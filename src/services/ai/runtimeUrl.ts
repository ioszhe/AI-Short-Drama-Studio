import { isDesktop } from '@/services/desktop'
import { resolveProxyUrl } from '../../../shared/proxyMap'

/**
 * 把配置里的 /__proxy/ 相对地址解析成当前端可直接 fetch 的地址：
 * - web：保持相对（浏览器同源 fetch 命中 vite /__proxy 代理）
 * - 桌面端：解析为真实绝对地址（渲染进程直接 fetch 相对地址会落到 aicut-app:// 协议）
 * 绝对地址原样返回。
 */
export function resolveRuntimeUrl(url: string): string {
  const raw = (url || '').trim()
  if (!/^\/__proxy\//i.test(raw)) return raw
  return isDesktop() ? resolveProxyUrl(raw) : raw
}
