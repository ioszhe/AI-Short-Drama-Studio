import { build } from 'esbuild'
import { fileURLToPath } from 'url'
import path from 'path'
const root = '/Users/seven/Documents/tool/AI-Short-Drama-Studio'
const out = '/tmp/consistency.bundle.mjs'
await build({
  entryPoints: [path.join(root, 'src/utils/consistency.ts')],
  bundle: true, format: 'esm', outfile: out, platform: 'node',
  alias: { '@': path.join(root, 'src') },
  loader: { '.wasm': 'file', '.png': 'file', '.jpg': 'file', '.svg': 'file' },
  external: ['vue', 'pinia', '@/services/ffmpeg/client'],
})
const m = await import(out)
const proj = JSON.parse((await import('fs')).readFileSync(process.argv[2], 'utf8'))
for (const s of proj.shots) {
  const vid = m.collectShotVideoRefIds(s, proj)
  const still = m.collectShotRefIds(s, proj)
  const picVid = [...new Set((s.compiledVideoPrompt||'').split('summary:')[0].match(/<Picture \d+>/g)||[])]
  const picStill = [...new Set((s.imagePrompt||'').match(/<Picture \d+>/g)||[])]
  console.log(`shot${s.index+1} video refs=${vid.ids.length} pic=${picVid.length} ${vid.ids.length===picVid.length?'OK':'MISMATCH'} | still refs=${still.ids.length} pic=${picStill.length} ${still.ids.length===picStill.length?'OK':'MISMATCH'}`)
  if (vid.ids.length!==picVid.length||still.ids.length!==picStill.length){
    console.log('  vidIds:',vid.ids,'\n  stillIds:',still.ids)
  }
}
