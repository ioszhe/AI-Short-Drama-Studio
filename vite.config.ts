import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import path from 'node:path'
import electron from 'vite-plugin-electron/simple'

/** Packaged builds must not inline this machine's .env keys or endpoints. */
const packEnvDir = path.join(__dirname, 'scripts/pack-env')

function stripMachineEnvOnPack(): Plugin {
  return {
    name: 'strip-machine-env-on-pack',
    configResolved(config) {
      if (config.command !== 'build') return
      for (const key of Object.keys(config.env)) {
        if (key.startsWith('VITE_')) config.env[key] = ''
      }
    }
  }
}

// Web 模式浏览器直连外部 AI 服务会撞 CORS；统一走 vite 服务端同源反向代理。
// 代理路径 /__proxy/<短名>/<原路径> → target/<原路径>，rewrite 只去掉短名前缀。
const CORS_PROXY_TARGETS: Record<string, string> = {
  '/__proxy/aigc': 'http://8.219.59.82',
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
const corsProxy = Object.fromEntries(
  Object.entries(CORS_PROXY_TARGETS).map(([prefix, target]) => [
    prefix,
    {
      target,
      changeOrigin: true,
      secure: false,
      rewrite: (p: string) => {
        let rest = p.replace(prefix, '') || '/'
        // 网关把 ComfyUI 挂在 /aigc001 下（旧 IP 与 gate 域名同源服务）。若前端 baseUrl
        // 丢了这段后缀（旧配置或注入时序问题），这里兜底补上，避免 /upload/image 打到根路径返回 403。
        if (
          (prefix === '/__proxy/aigc' || prefix === '/__proxy/gate') &&
          !/^\/aigc001(\/|$)/i.test(rest)
        ) {
          rest = '/aigc001' + (rest === '/' ? '' : rest)
        }
        return rest
      }
    }
  ])
)

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => ({
  base: './',
  envDir: command === 'build' ? packEnvDir : __dirname,
  build: {
    sourcemap: false
  },
  plugins: [
    stripMachineEnvOnPack(),
    vue(),
    // Web 模式只起纯前端，不需要 Electron；否则下载二进制并启动主进程会把 Vite 拖挂
    ...(mode === 'web' ? [] : [electron({
      main: {
        entry: 'electron/main.ts',
        vite: {
          build: {
            rollupOptions: {
              external: ['node:sqlite']
            }
          }
        }
      },
      preload: {
        input: path.join(__dirname, 'electron/preload.ts'),
        vite: {
          build: {
            rollupOptions: {
              output: {
                format: 'cjs',
                entryFileNames: 'preload.cjs',
                inlineDynamicImports: true
              }
            }
          }
        }
      }
    })])
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    // FFmpeg.wasm 需要 cross-origin isolation 启用 SharedArrayBuffer
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    },
    fs: {
      // 允许 serve public/ 目录
      strict: false
    },
    proxy: corsProxy
  },
  preview: {
    port: 4173,
    host: '0.0.0.0',
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    },
    proxy: corsProxy
  },
  // FFmpeg core 的 wasm 不应该被 Vite 拦截处理
  assetsInclude: ['**/*.wasm'],
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', '@ffmpeg/core']
  }
  // ⚠️ 不要设置 worker.format='es'：ffmpeg-core UMD 用 importScripts 加载，
  //    module worker 不支持，会导致 core 永远加载不出来。
}))
