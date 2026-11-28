import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import './style.css'

function boot() {
  const app = createApp(App)
  app.use(createPinia())
  app.use(router) // install 会启动首次导航；必须先 use 再等 isReady，否则永远等不到
  // 等首次导航解析完再挂载，避免 route 未解析时先渲染出经典步骤壳（闪一下）。
  // 兜底：守卫异常或超时也要挂载，不能把用户卡在空白页。
  Promise.race([
    router.isReady(),
    new Promise<void>((r) => setTimeout(r, 5000))
  ])
    .catch(() => undefined)
    .then(() => app.mount('#app'))
}
// Web 模式首次启动：把桌面版导出的配置恢复到当前 origin 的 localStorage。
// localStorage 按 origin 隔离，所以每个 origin 各自导入一次；
// 用标记位避免以后刷新覆盖用户自己的修改。
async function bootstrap() {
  try {
    // 凭据修复：ComfyUI 接入必须带 Basic 凭据，否则 /prompt 会被 nginx 401。
    // 老版本只写过无凭据的配置，用 v2 标记强制重新导入一次。
    const MIGRATION_FLAG = 'ai-cut:desktop-migrated-v2'
    if (!localStorage.getItem(MIGRATION_FLAG)) {
      console.log('[剧流迁移] 开始从桌面版导入配置，origin =', location.origin)
      const res = await fetch('/juliu-desktop-settings.json')
      console.log('[剧流迁移] fetch 结果:', res.status, res.ok)
      if (res.ok) {
        const text = await res.text()
        if (text.trim().startsWith('{')) {
          localStorage.setItem('ai-cut:settings', text)
          localStorage.setItem(MIGRATION_FLAG, '1')
          try {
            const cfg = JSON.parse(text)
            console.log('[剧流迁移] 导入成功 ✅', {
              LLM: cfg.llm?.model,
              LLM配置数: cfg.llms?.length,
              生图配置数: cfg.images?.length,
              生视频配置数: cfg.videos?.length,
              当前origin: location.origin,
            })
          } catch {
            console.log('[剧流迁移] 导入成功（JSON 解析日志失败，不影响）✅')
          }
        } else {
          console.warn('[剧流迁移] 返回内容不是 JSON，跳过', text.slice(0, 80))
        }
      } else {
        console.warn('[剧流迁移] 配置文件读取失败，保持默认配置')
      }
    } else {
      console.log('[剧流迁移] 配置已迁移过，跳过')
    }
  } catch (e) {
    console.warn('[剧流迁移] 配置迁移异常，不影响启动:', e)
  }

  // Web 模式：把外部 AI 服务的 baseUrl 重写为 vite 同源代理路径，绕开浏览器 CORS。
  // 一次性的，用标记位避免覆盖用户之后的手动改动。
  try {
    if (!localStorage.getItem('ai-cut:cors-proxy-rewritten-v2')) {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const REWRITE: Record<string, string> = {
          'https://ark.cn-beijing.volces.com': '/__proxy/ark',
          'https://api.deepseek.com': '/__proxy/deepseek',
          'https://dashscope.aliyuncs.com': '/__proxy/dashscope',
          'https://api.minimaxi.com': '/__proxy/minimax',
          'https://autodl.art': '/__proxy/autodl',
          'http://8.219.59.82': '/__proxy/aigc',
          // ComfyUI 新域名同样走同源代理，避免浏览器直连跨域
          'https://gate-sg.s1-stg.top': '/__proxy/gate',
          'http://127.0.0.1:3425': '/__proxy/magpie',
          'http://localhost:3425': '/__proxy/magpie'
        }
        let changed = false
        const rewrite = (v: unknown): unknown => {
          if (typeof v === 'string') {
            for (const [from, to] of Object.entries(REWRITE)) {
              if (v.startsWith(from)) {
                changed = true
                // 用绝对同源地址：LLM 的 new URL() 校验要求 http(s) 绝对 URL，
                // 相对路径会抛 Invalid URL；location.origin 对浏览器仍是同源，无 CORS。
                return location.origin + to + v.slice(from.length)
              }
            }
            return v
          }
          if (Array.isArray(v)) return v.map(rewrite)
          if (v && typeof v === 'object') {
            for (const k of Object.keys(v)) (v as any)[k] = rewrite((v as any)[k])
          }
          return v
        }
        const cfg = JSON.parse(raw)
        rewrite(cfg)
        if (changed) {
          localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
          console.log('[剧流迁移] 外部地址已改写为同源代理 ✅')
        }
        localStorage.setItem('ai-cut:cors-proxy-rewritten', '1')
        localStorage.setItem('ai-cut:cors-proxy-rewritten-v2', '1')
      }
    } else {
      console.log('[剧流迁移] CORS 代理改写已应用过，跳过')
    }
  } catch (e) {
    console.warn('[剧流迁移] CORS 代理改写异常，不影响启动:', e)
  }

  // 注入 7 个 H3 r2i 参考图档位 profile（1~7 张参考图各一个）
  try {
    if (!localStorage.getItem('ai-cut:r2i-7api-injected')) {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const cfg = JSON.parse(raw)
        const res = await fetch('/juliu-r2i-7api.json')
        if (res.ok) {
          let profiles = await res.json()
          // 复用现有 h3-image-r2i profile 的 baseUrl（它已经过 CORS 代理改写），
          // 保证新档位跟原 profile 走完全相同的地址，避免代理路径拼错。
          const baseProfile = (cfg.images || []).find(
            (x: any) => x?.id === 'svc_mwuh7ce2_htup'
          )
          const effectiveBase = baseProfile?.baseUrl || 'http://8.219.59.82/aigc001'
          profiles = profiles.map((p: any) => ({
            ...p,
            baseUrl: p.baseUrl === '__AIGC_BASE__' ? effectiveBase : p.baseUrl
          }))
          const images = Array.isArray(cfg.images) ? [...cfg.images] : []
          // 按 id 去重，重复注入也不叠加。
          const ids = new Set(images.map((x: any) => x?.id))
          let added = 0
          for (const p of profiles) {
            if (!ids.has(p.id)) { images.push(p); ids.add(p.id); added++ }
          }
          cfg.images = images
          localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
          localStorage.setItem('ai-cut:r2i-7api-injected', '1')
          console.log('[剧流迁移] H3 r2i 7 档 profile 注入成功 ✅ 新增', added, '个，当前生图配置', images.length)
        } else {
          console.warn('[剧流迁移] r2i profile 文件读取失败:', res.status)
        }
      }
    } else {
      console.log('[剧流迁移] r2i 7 档 profile 已注入过，跳过')
    }
  } catch (e) {
    console.warn('[剧流迁移] r2i profile 注入异常，不影响启动:', e)
  }

  // 注入 7 个 H3 r2v 参考图档位 profile（1~7 张参考图各一个，图生视频）
  try {
    if (!localStorage.getItem('ai-cut:r2v-7api-injected')) {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const cfg = JSON.parse(raw)
        const res = await fetch('/juliu-r2v-7api.json')
        if (res.ok) {
          let profiles = await res.json()
          // 复用现有 h3-r2v profile 的 baseUrl（含 CORS 代理改写），避免代理路径拼错。
          const baseProfile = (cfg.videos || []).find(
            (x: any) => x?.id === 'vid_mwugcz70_xuwh'
          )
          const effectiveBase = baseProfile?.baseUrl || 'http://8.219.59.82/aigc001'
          profiles = profiles.map((p: any) => ({
            ...p,
            baseUrl: p.baseUrl === '__AIGC_BASE__' ? effectiveBase : p.baseUrl
          }))
          const videos = Array.isArray(cfg.videos) ? [...cfg.videos] : []
          const ids = new Set(videos.map((x: any) => x?.id))
          let added = 0
          for (const p of profiles) {
            if (!ids.has(p.id)) { videos.push(p); ids.add(p.id); added++ }
          }
          cfg.videos = videos
          localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
          localStorage.setItem('ai-cut:r2v-7api-injected', '1')
          console.log('[剧流迁移] H3 r2v 7 档 profile 注入成功 ✅ 新增', added, '个，当前视频配置', videos.length)
        } else {
          console.warn('[剧流迁移] r2v profile 文件读取失败:', res.status)
        }
      }
    } else {
      console.log('[剧流迁移] r2v 7 档 profile 已注入过，跳过')
    }
  } catch (e) {
    console.warn('[剧流迁移] r2v profile 注入异常，不影响启动:', e)
  }

  // 兜底修复：ComfyUI 接入缺凭据（apiKey 为空）会导致 /prompt 被 nginx 401。
  // 桌面端若拉取的是旧构建产物（档位 profile 缺失或为空 key），上面的注入不会生效，
  // 这里直接在本地补齐：所有指向 aigc001 网关的接入都必须带 Basic 凭据。
  try {
    if (!localStorage.getItem('ai-cut:comfy-auth-backfilled')) {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const COMFY_AUTH =
          'Basic __REPLACE_WITH_COMFYUI_AUTH__'
        const cfg = JSON.parse(raw)
        let filled = 0
        const patch = (list: any[] | undefined) => {
          for (const ep of list || []) {
            const base = String(ep?.baseUrl || '')
            if (!/aigc001/i.test(base)) continue
            if (ep.adapter?.type && !/^comfyui/i.test(String(ep.adapter.type))) continue
            if (ep.apiKey !== COMFY_AUTH) {
              ep.apiKey = COMFY_AUTH
              filled++
            }
            ep.adapter = { ...(ep.adapter || {}), authPrefix: '' }
          }
        }
        patch(cfg.images)
        patch(cfg.videos)
        localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
        localStorage.setItem('ai-cut:comfy-auth-backfilled', '1')
        console.log('[剧流迁移] 已补齐 ComfyUI 接入凭据 ✅ 修正', filled, '个')
      }
    }
  } catch (e) {
    console.warn('[剧流迁移] ComfyUI 凭据补齐异常，不影响启动:', e)
  }

  // 一次性修复：补正历史残留的 aigc 代理地址（早期注入曾丢掉 /aigc001 后缀，导致上传 403）
  try {
    if (!localStorage.getItem('ai-cut:aigc-path-fixed')) {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const cfg = JSON.parse(raw)
        let fixed = 0
        const fixBase = (v: unknown): unknown => {
          if (typeof v !== 'string') return v
          // 匹配 .../__proxy/aigc 结尾，或后面直接跟 /upload 等而非 /aigc001
          const m = v.match(/^(https?:\/\/[^/]+__proxy\/aigc)(\/.*)?$/i)
          if (m && !/^\/aigc001(\/|$)/i.test(m[2] || '')) {
            fixed++
            return m[1] + '/aigc001' + (m[2] || '')
          }
          return v
        }
        for (const key of ['image', 'images', 'video', 'videos']) {
          if (Array.isArray(cfg[key])) cfg[key] = cfg[key].map((p: any) => {
            if (p && typeof p.baseUrl === 'string') p.baseUrl = fixBase(p.baseUrl)
            return p
          })
          else if (cfg[key] && typeof cfg[key].baseUrl === 'string') cfg[key].baseUrl = fixBase(cfg[key].baseUrl)
        }
        if (fixed) localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
        localStorage.setItem('ai-cut:aigc-path-fixed', '1')
        console.log('[剧流迁移] aigc 代理路径补正 ✅', fixed, '处')
      }
    }
  } catch (e) {
    console.warn('[剧流迁移] aigc 路径补正异常，不影响启动:', e)
  }

  // 一次性修复：把指向本机代理的同源绝对 baseUrl 归一化为相对路径。
  // 页面可能开在 localhost 或 127.0.0.1（不同 origin 的 localStorage 相互隔离，两边都可能存了绝对地址）。
  // 绝对地址在"页面 origin ≠ baseUrl origin"时是跨站请求，上游 WAF 会按 Sec-Fetch-Site: cross-site 403；
  // 相对路径 fetch 永远同源，从数据层根治。只归一化 /__proxy/ 开头的本机代理地址，外部直连地址不动。
  try {
    if (localStorage.getItem('ai-cut:proxy-base-relative') !== '2') {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const cfg = JSON.parse(raw)
        let fixed = 0
        const fixBase = (v: unknown): unknown => {
          if (typeof v !== 'string') return v
          const m = v.match(/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/__proxy\/.*)$/i)
          if (m) {
            fixed++
            return m[1]
          }
          return v
        }
        for (const key of Object.keys(cfg)) {
          if (Array.isArray(cfg[key])) cfg[key] = cfg[key].map((p: any) => {
            if (p && typeof p.baseUrl === 'string') p.baseUrl = fixBase(p.baseUrl)
            return p
          })
          else if (cfg[key] && typeof cfg[key] === 'object' && typeof cfg[key].baseUrl === 'string') cfg[key].baseUrl = fixBase(cfg[key].baseUrl)
        }
        if (fixed) localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
        localStorage.setItem('ai-cut:proxy-base-relative', '2')
        console.log('[剧流迁移] 同源代理地址归一化为相对路径 ✅', fixed, '处')
      }
    }
  } catch (e) {
    console.warn('[剧流迁移] 相对路径归一化异常，不影响启动:', e)
  }

  // 一次性修复：给历史已注入的 r2v 7 档补时长入口（老档位 inputMap 缺 length 绑定）
  try {
    if (!localStorage.getItem('ai-cut:r2v-length-fixed')) {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const cfg = JSON.parse(raw)
        let fixed = 0
        const videos = Array.isArray(cfg.videos) ? cfg.videos : []
        for (const v of videos) {
          if (v?.id && /^vid_h3_r2v_\dimg$/.test(v.id)) {
            const im = v.adapter?.inputMap
            if (im && Array.isArray(im.bindings) && !im.bindings.some((b: any) => b?.role === 'length')) {
              im.bindings.push({ role: 'length', nodeId: '108', field: 'value', durationUnit: 'seconds' })
              fixed++
            }
          }
        }
        localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
        localStorage.setItem('ai-cut:r2v-length-fixed', '1')
        console.log('[剧流迁移] r2v 时长绑定修复 ✅', fixed, '个档位')
      }
    }
  } catch (e) {
    console.warn('[剧流迁移] r2v 时长绑定修复异常，不影响启动:', e)
  }

  // 一次性修复：把历史已注入的 14 档工作流输出改到 juliu-output/ 子目录，方便整目录清理
  try {
    if (!localStorage.getItem('ai-cut:output-dir-fixed')) {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const cfg = JSON.parse(raw)
        let fixed = 0
        const fixOutput = (profile: any) => {
          const wt = profile?.adapter?.workflowTemplate
          if (!wt || typeof wt !== 'string') return
          try {
            const w = JSON.parse(wt)
            const P = w.prompt || w
            for (const v of Object.values(P) as any[]) {
              const fp = v?.inputs?.filename_prefix
              if (typeof fp !== 'string' || fp.startsWith('juliu-output/')) continue
              if (v.class_type === 'SaveImage') {
                v.inputs.filename_prefix = 'juliu-output/' + fp
                fixed++
              } else if (v.class_type === 'SaveVideo' || /VideoCombine/i.test(v.class_type || '')) {
                v.inputs.filename_prefix = 'juliu-output/' + fp
                fixed++
              }
            }
            profile.adapter.workflowTemplate = JSON.stringify(w)
          } catch { /* 单条解析失败跳过，不影响其它档位 */ }
        }
        for (const key of ['images', 'videos']) {
          if (Array.isArray(cfg[key])) cfg[key].forEach(fixOutput)
        }
        localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
        localStorage.setItem('ai-cut:output-dir-fixed', '1')
        console.log('[剧流迁移] 输出目录修复 ✅', fixed, '个输出节点 → juliu-output/')
      }
    }
  } catch (e) {
    console.warn('[剧流迁移] 输出目录修复异常，不影响启动:', e)
  }

  // 一次性修复：给带 ResolutionSelector 的工作流补 aspect_ratio 输入绑定。
  // 之前只注入 megapixels（像素量），比例字段停在写死值，工作台选 4:3 时算出的宽高跑偏。
  try {
    if (!localStorage.getItem('ai-cut:aspect-ratio-bound')) {
      const raw = localStorage.getItem('ai-cut:settings')
      if (raw) {
        const cfg = JSON.parse(raw)
        let fixed = 0
        const fixBindings = (profile: any) => {
          const adapter = profile?.adapter
          if (!adapter?.workflowTemplate || typeof adapter.workflowTemplate !== 'string') return
          try {
            const w = JSON.parse(adapter.workflowTemplate)
            const P = w.prompt || w
            // 找到 ResolutionSelector 节点（有 aspect_ratio 字符串字段）
            let selectorId = ''
            for (const [id, node] of Object.entries(P) as any) {
              if (node?.class_type === 'ResolutionSelector' && typeof node?.inputs?.aspect_ratio === 'string') {
                selectorId = id
                break
              }
            }
            if (!selectorId) return
            const im = adapter.inputMap
            if (!im || !Array.isArray(im.bindings)) return
            if (im.bindings.some((b: any) => b?.role === 'aspect_ratio' || b?.field === 'aspect_ratio')) return
            im.bindings.push({ role: 'aspect_ratio', nodeId: selectorId, field: 'aspect_ratio' })
            fixed++
          } catch { /* 单条解析失败跳过 */ }
        }
        for (const key of ['images', 'videos']) {
          if (Array.isArray(cfg[key])) cfg[key].forEach(fixBindings)
        }
        localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
        localStorage.setItem('ai-cut:aspect-ratio-bound', '1')
        console.log('[剧流迁移] 画面比例绑定修复 ✅', fixed, '个工作流 → ResolutionSelector.aspect_ratio')
      }
    }
  } catch (e) {
    console.warn('[剧流迁移] 画面比例绑定修复异常，不影响启动:', e)
  }

  // 修复：h3-image-r2i 宽高改为节点32 数值注入（去掉 GetImageSize 节点67），与 t2i/默认生图一致。
  // 历史已注入的 7 档 profile 仍存旧模板，localStorage 不会因 public JSON 更新而自动刷新。
  // 数据驱动 + 幂等：每次启动按实际模板判断是否旧版，只修旧模板，修好后不再写；不用标记位，避免标记位已置却没修到。
  try {
    const raw = localStorage.getItem('ai-cut:settings')
    if (raw) {
      const cfg = JSON.parse(raw)
      let fixed = 0
      const fixProfile = (profile: any) => {
        const adapter = profile?.adapter
        if (!adapter || typeof adapter.workflowTemplate !== 'string') return
        let w: any
        try { w = JSON.parse(adapter.workflowTemplate) } catch { return }
        const P = w.prompt || w
        const n32 = P?.['32']?.inputs
        if (!n32) return
        const oldWidth = Array.isArray(n32.width) && n32.width[0] === '67'
        const oldHeight = Array.isArray(n32.height) && n32.height[0] === '67'
        // 多余的空提示词节点68「H3 prompt · Who to replace」只在 r2i 里出现且 value 为空；
        // Character Swap 系列同名节点有实际 prompt，不能删。故以 value 为空串判定。
        const n68 = P['68']
        const empty68 = Boolean(
          n68 && (n68?._meta?.title || '').includes('Who to replace') && (n68?.inputs?.value === '')
        )
        if (!oldWidth && !oldHeight && !P['67'] && !empty68) return
        if (oldWidth) n32.width = 480
        if (oldHeight) n32.height = 736
        if (P['67']) delete P['67']
        if (empty68) delete P['68']
        for (const node of Object.values(P) as any[]) {
          for (const [k, v] of Object.entries(node?.inputs || {})) {
            if (Array.isArray(v) && (v[0] === '67' || (empty68 && v[0] === '68'))) node.inputs[k] = null
          }
        }
        adapter.workflowTemplate = JSON.stringify(w)
        const bs = adapter.inputMap?.bindings
        if (Array.isArray(bs)) {
          const after = bs.findIndex((b: any) => b?.role === 'prompt')
          const at = after >= 0 ? after + 1 : bs.length
          let off = 0
          for (const role of ['width', 'height'] as const) {
            if (!bs.some((b: any) => b?.role === role)) {
              bs.splice(at + off++, 0, { role, nodeId: '32', field: role })
            }
          }
        }
        fixed++
      }
      for (const key of ['image', 'images']) {
        if (Array.isArray(cfg[key])) cfg[key].forEach(fixProfile)
        else if (cfg[key]) fixProfile(cfg[key])
      }
      if (fixed) {
        localStorage.setItem('ai-cut:settings', JSON.stringify(cfg))
        console.log('[剧流迁移] r2i 宽高注入修复 ✅', fixed, '个 profile → 节点32 width/height=480/736')
      }
    }
  } catch (e) {
    console.warn('[剧流迁移] r2i 宽高注入修复异常，不影响启动:', e)
  }

  // 项目/素材/剧本迁移（写 IndexedDB，独立于配置）
  try {
    const { migrateDesktopProjects } = await import('@/services/migration')
    await migrateDesktopProjects()
  } catch (e) {
    console.warn('[剧流迁移] 项目迁移模块异常，不影响启动:', e)
  }

  boot()
}

void bootstrap()
