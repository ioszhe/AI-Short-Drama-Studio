#!/usr/bin/env node
/**
 * import-rea-cn-h3a.mjs — 成人参考模式：从 25 镜逆向报告生成严格 H3 格式工作台项目
 * 用法：/Users/seven/.nvm/versions/node/v24.20.0/bin/node tools/import-rea-cn-h3a.mjs
 * 输出：/Users/seven/Documents/AI-Cut/<目录名>/（project.json + assets/ + manifest）
 *
 * 与 import-rea-cn-h3.mjs 的区别：
 *  - 独立项目名/id，不覆盖已有 p_reacnh3 项目
 *  - 生成端走本地 10Eros-Max + HMNSFW LoRA 参考模式（MiniMaxH3ReferenceToVideo，不走 i2v）
 *  - 提示词正文为普通剧情/氛围/声景描述（H3 六段严格规范）；露骨正文由用户在本地管线填写
 *  - 中文原稿保留在 shot.sourceChinesePrompts，供核对，不进 H3 提交稿
 *  - 对白保留中文原文，写在 <d>[Chinese] ...</d>（H3 铁律：原语不翻译）
 *  - 素材复用同目录 rea1/1 的 10 镜抽取帧/片段，按 25→10 映射 + sourceIn 偏移
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// ---- 路径常量 ----
const SRC = '/Users/seven/Documents/duanju/1/rea1/1'
const REPORT_MD = '/Users/seven/Documents/duanju/1/report.md'
const CUT_ROOT = process.env.CUT_ROOT || '/Users/seven/Documents/AI-Cut'
const PROJECT_NAME = '丧尸危机H3参考版'
const PROJECT_ID = 'p_reacnh3a'
const EN_JSON_DIR = process.env.H3_EN_DIR || '/tmp'
const EN_PROMPTS = loadEnglishPrompts()
function loadEnglishPrompts() {
  const out = {}
  for (let i = 1; i <= 4; i++) {
    const f = join(EN_JSON_DIR, `h3_en_batch_${i}.json`)
    if (!existsSync(f)) throw new Error(`缺少英文提示词批次：${f}`)
    const batch = JSON.parse(readFileSync(f, 'utf8'))
    for (const [k, v] of Object.entries(batch)) out[+k] = v
  }
  return out
}

// 唯一说话人：帧证据 cn03_088.png + speakers S2 男声 f0 116.8Hz 锁定为沙发男
// （报告分镜表 #3「白T恤女子说台词」为 VLM 误标，已纠正）。
// voiceover 写「名字：台词」，工作台 bindShotVoiceHints 靠标签把音色绑到人物卡。
const SPEAKER_NAME = '沙发上的中年发福男子'
const SPEAKER_VOICE = '低沉疲惫的中年男声，语速偏慢，带抱怨与无奈，句尾下沉'
const SPEAKER_KEY = 'G'
const SPEAKER_MOUTH = '他抿紧嘴唇，眼神疲惫而无奈。'
// 中文风格基准（detailed_description 开头）
const STYLE_VIDEO = 'Live-action, high-budget post-apocalyptic streaming drama, 16:9, overcast blue-grey color grading, hard diffuse light, realistic skin texture and blood detail, natural performances, restrained shadows.'

function slugName(name, id) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').slice(0, 48) + '_' + id
}
const PROJECT_DIR = join(CUT_ROOT, slugName(PROJECT_NAME, PROJECT_ID))

// ---- 25 镜常量表（时间从 report.md details 头解析，此处写死供无报告时回退）----
// map = 对应 10 镜素材号；scene = 场景板；subs = 画面内人物（breakdown 中文名）；cam/size = 运镜/景别
const SHOTS25 = [
  { n: 1,  map: 1,  scene: 'S1', subs: ['赤裸上身男子', '躺地受伤女子'], cam: '推', size: '中景', story: '抓注意：一大群赤裸或半裸的人拼命攀爬高墙，像逃难或丧尸潮' },
  { n: 2,  map: 2,  scene: 'S2', subs: [],                                cam: '固定', size: '远景', story: '交代背景：透过窗框看外面城市升起黑烟，交代末日环境' },
  { n: 3,  map: 3,  scene: 'S2', subs: ['沙发上的中年发福男子'],          cam: '固定', size: '特写', story: '沙发上的中年发福男子握着啤酒罐说出「生病的老妈挨不过今晚」（帧证据纠正 VLM 误标）' },
  { n: 4,  map: 3,  scene: 'S3', subs: ['奔跑女子', '赤裸上身男子'],      cam: '平滑运镜', size: '全景', story: '交代背景：三名女子在挂临時休業和生物危害标志的街上奔跑' },
  { n: 5,  map: 3,  scene: 'S3', subs: ['赤裸上身男子', '奔跑女子'],      cam: '平滑运镜', size: '中景', story: '转折：过肩视角，赤裸男子背影失焦，三女奔跑远离' },
  { n: 6,  map: 4,  scene: 'S3', subs: ['白裙哭泣女子', '赤裸上身男子'],  cam: '平滑运镜', size: '中景', story: '转折：白裙女子惊讶，赤裸男子背向走来' },
  { n: 7,  map: 4,  scene: 'S3', subs: ['赤裸上身男子'],                  cam: '平滑运镜', size: '中景', story: '转折：第一人称视角，戴眼镜的肌肉怪物向镜头扑来' },
  { n: 8,  map: 4,  scene: 'S3', subs: ['赤裸上身男子'],                  cam: '手持晃动', size: '近景', story: '转折：赤裸男子被拳击中，面部后仰' },
  { n: 9,  map: 4,  scene: 'S4', subs: ['赤裸上身男子'],                  cam: '固定', size: '中景', story: '给证据：男子撞墙碎裂，上半身陷入墙洞' },
  { n: 10, map: 4,  scene: 'S4', subs: ['赤裸上身男子', '躺地受伤女子'],  cam: '平滑运镜', size: '中景', story: '给证据：男子俯身舔咬趴地女子肩颈' },
  { n: 11, map: 4,  scene: 'S4', subs: ['躺地受伤女子'],                  cam: '平滑运镜', size: '特写', story: '给证据：踩腰撕开牛仔短裤，露出臀部与血迹' },
  { n: 12, map: 5,  scene: 'S4', subs: ['赤裸上身男子', '躺地受伤女子'],  cam: '固定', size: '中景', story: '给证据：跪压持刀划背，随后舔舐手上鲜血' },
  { n: 13, map: 5,  scene: 'S4', subs: ['躺地受伤女子'],                  cam: '平滑运镜', size: '特写', story: '给证据：臀部特写，白色黏稠液体滴落血泊' },
  { n: 14, map: 5,  scene: 'S4', subs: ['躺地受伤女子'],                  cam: '平滑运镜', size: '近景', story: '给证据：短发女子趴伏湿地面，嘴角带血，镜头缓拉' },
  { n: 15, map: 6,  scene: 'S4', subs: ['白裙哭泣女子'],                  cam: '手持晃动', size: '特写', story: '给证据：竖屏特写，女子双手捂嘴痛哭' },
  { n: 16, map: 6,  scene: 'S4', subs: ['躺地受伤女子'],                  cam: '固定', size: '近景', story: '给证据：短发女子趴伏头贴地，嘴角血迹' },
  { n: 17, map: 7,  scene: 'S4', subs: ['赤裸上身男子', '躺地受伤女子'],  cam: '平滑运镜', size: '中景', story: '给证据：男子跪压，女子缓慢抬头转向镜头约四秒' },
  { n: 18, map: 7,  scene: 'S4', subs: ['赤裸上身男子', '躺地受伤女子'],  cam: '平滑运镜', size: '近景', story: '转折：男子从后方环抱压制，女子闭眼到张嘴喊叫' },
  { n: 19, map: 7,  scene: 'S4', subs: ['赤裸上身男子', '躺地受伤女子'],  cam: '平滑运镜', size: '中景', story: '渲染情绪：红比基尼女子跪趴，缓慢低头两秒' },
  { n: 20, map: 8,  scene: 'S4', subs: ['躺地受伤女子', '白裙哭泣女子'],  cam: '固定', size: '中景', story: '渲染情绪：前景红内衣俯卧女，中景白裙跪坐女移手摸脸' },
  { n: 21, map: 8,  scene: 'S4', subs: ['躺地受伤女子'],                  cam: '平滑运镜', size: '特写', story: '渲染情绪：臀部特写，白色黏稠液体缓慢滴落' },
  { n: 22, map: 8,  scene: 'S4', subs: ['红眼站立女子'],                  cam: '固定', size: '近景', story: '给证据：黑发女子侧躺血泊，前景一只手微动' },
  { n: 23, map: 9,  scene: 'S4', subs: ['躺地受伤女子', '白裙哭泣女子'],  cam: '平滑运镜', size: '特写', story: '给证据：竖屏俯拍转上摇推近，白裙女孩捂嘴惊恐' },
  { n: 24, map: 10, scene: 'S4', subs: ['红眼站立女子'],                  cam: '固定', size: '中景', story: '给结论：赤裸带血女子抬头，猛然扑向镜头嘶吼' },
]
// 回退时间（report.md 解析失败时使用）
const FALLBACK_TIME = {
  1:[0,10.1],2:[10.1,13.967],3:[13.967,18.067],4:[18.067,22.133],5:[22.133,23.233],
  6:[23.233,23.667],7:[23.667,25.7],8:[25.7,26.633],9:[26.633,28.467],10:[28.467,32.167],
  11:[32.167,36.1],12:[36.1,40.733],13:[40.733,41.667],14:[41.667,44.233],15:[44.233,45.467],
  16:[45.467,46.233],17:[46.233,53.767],18:[53.767,63.267],19:[63.267,64.367],20:[64.367,68.367],
  21:[68.367,71.4],22:[71.4,73.4],23:[73.4,78.233],24:[78.233,84.767],
}
const S10_START = { 1:0, 2:10.1, 3:13.967, 4:23.233, 5:36.1, 6:44.233, 7:46.233, 8:64.367, 9:73.4, 10:78.233 }
// ffprobe 实测 clip 时长（shot_004/007 实际比 breakdown 声明短：12.0s vs 12.867/18.134s）
// 25 镜切分比 10 镜更细，sourceIn 按此表 clamp，避免预览片段播空。
const CLIP_REAL = { 1:10.1, 2:3.9, 3:9.266666, 4:12.0, 5:8.133333, 6:2.0, 7:12.0, 8:9.033333, 9:4.833008, 10:6.766016 }

// ---- 解析 report.md：逐镜时间 + 三段中文提示词 + 中文画面描述 ----
function parseReport() {
  const out = {}
  const lines = readFileSync(REPORT_MD, 'utf8').split(/\r?\n/)
  let cur = null
  const headRe = /<details class="ref"><summary>#(\d+)\s+(\d+):(\d+\.\d+)[–-](\d+):(\d+\.\d+)/
  const promptRe = /^\s*-\s*(首帧生图提示词|图生视频动作提示词|完整视频提示词)：\s*(.+)$/
  const visualRe = /^\s*-\s*(画面|镜头内容|拍法\/打光)：\s*(.+)$/
  for (const line of lines) {
    const h = headRe.exec(line)
    if (h) {
      cur = +h[1]
      out[cur] = { start: +h[2] * 60 + +h[3], end: +h[4] * 60 + +h[5] }
      continue
    }
    if (!cur) continue
    const p = promptRe.exec(line)
    if (p) {
      out[cur][p[1]] = p[2].trim()
      continue
    }
    const v = visualRe.exec(line)
    if (v) {
      out[cur]._visual = out[cur]._visual || []
      out[cur]._visual.push(v[2].trim())
    }
  }
  for (const n of Object.keys(out)) {
    const vis = out[n]._visual || []
    vis.sort((a, b) => b.length - a.length)
    out[n].visual = vis[0] || ''
    delete out[n]._visual
  }
  return out
}

// ---- Dialogue: 3 Chinese source lines, kept verbatim in <d>[Chinese] ----
const VTT_LINES = [
  { t: 14.0, end: 13.84, text: '再不去找食物。' },
  { t: 14.31, end: 16.15, text: '你们那生病的老妈。' },
  { t: 16.45, end: 18.29, text: '怕是挨不过今晚。' },
]
function dialogueLang(text) {
  if (/[぀-ヿ]/.test(text)) return 'Japanese'
  if (/[가-힯]/.test(text)) return 'Korean'
  if (/[㐀-鿿]/.test(text)) return 'Chinese'
  return 'English'
}
function camMove(raw) {
  if (!raw) return 'static'
  if (raw.includes('推')) return 'push'
  if (raw.includes('拉')) return 'pull'
  if (raw.includes('摇') || raw.includes('移') || raw.includes('跟')) return 'pan'
  return 'static'
}

const NOW = Date.now()
function rid(prefix) {
  const a = Math.random().toString(36).slice(2, 8)
  const b = Math.random().toString(36).slice(2, 6)
  return `${prefix}_${a}_${b}`
}

// ---- 中文角色/场景/道具设定稿 ----
const SUBJECT_DEF_EN = {
  A: 'a young Asian woman with medium-length hair, wearing a white T-shirt with an H mark and dark shorts',
  B: 'a young Asian woman with long hair, wearing a white tank top and dark shorts, in a running posture',
  C: 'a muscular shirtless man with short hair and black gloves, an infected figure',
  D: 'a young Asian woman with short hair, shirtless, with bleeding wounds on her back and legs',
  E: 'a young Asian woman with long hair, wearing a white dress, kneeling and covering her face while crying',
  F: 'a young Asian woman with short hair, shirtless, blood on her chest and glowing red eyes',
  G: 'a middle-aged heavy-set man with a receding hairline, wearing a stained white T-shirt and dark shorts, with facial abrasions, reclining on a sofa with a beer can',
}
const SUBJECT_LOOK_EN = {
  A: 'young Asian woman, medium-length hair, white T-shirt with an H mark, dark shorts, weakened expression',
  B: 'young Asian woman, long hair, white tank top, dark shorts, running posture',
  C: 'adult man, shirtless, exaggerated musculature, short hair, black gloves, biting posture',
  D: 'young Asian woman, short hair, shirtless, bleeding wounds on back and legs, pained expression',
  E: 'young Asian woman, long hair, white dress, kneeling and covering her face while crying',
  F: 'young Asian woman, short hair, shirtless, blood on her chest, red glowing eyes, fierce expression',
  G: 'middle-aged heavy-set man, receding hairline, stained white T-shirt, dark shorts, facial abrasions, reclining on a grey sofa with a beer can',
}
const STYLE_STILL_TAIL = 'Live-action cinematic realism: natural skin texture, soft studio lighting, sharp focus, clean frame edges.'
function subjectSheetEn(id, name) {
  const look = SUBJECT_LOOK_EN[id]
  if (!look) return undefined
  return [
    '[16:9] A multi-view character styling board for ' + (name || id) + ', one complete widescreen plate on a seamless pure white background (#FFFFFF), thin light-grey divider lines (white lines are invisible on white), no text, no watermark, no logos.',
    'Layout: on the left, two side-by-side cells - full-body front view and full-body back view, both in a neutral standing posture, head to footwear fully in frame; in the center, one cell - a front facial close-up, front view at eye level, enlarged head and shoulders, slightly weathered look, focusing on the eyes and eyelashes, sharp facial features, visible skin texture and pores, crisp focus, no blur and no depth-of-field softness; on the right, a two-column by three-row grid of six detail close-ups (read row by row): row 1 left three-quarter face and right three-quarter face, row 2 bag and clasp plus boots and leg wraps, row 3 back-of-head hairstyle plus collar and wrist guards. Detail objects must come only from the clothing and accessories actually present in the identity description; add nothing invented.',
    'Identity: ' + look + '.',
    'Every cell must show the same person with the same makeup and hairstyle, the same outfit and accessories, and the same color palette; the face in the close-up and in every view is the same face. Lock the gender and age range to the identity description, never substitute them.',
    'Strictly exclude styling that contradicts the identity description: platinum or white-tailored gowns, hair crowns, long loose hair, jewelry, and any feminized or masculinized substitution; no prop breakdown diagrams, no unrelated figures.',
    'Live-action cinematic realism with natural skin texture and soft side lighting, sharp focus. ' + STYLE_STILL_TAIL,
  ].join('\n')
}

const SCENE_PLATE_EN = {
  S1: { name: 'S1', loc: 'a high concrete wall and platform crowded with people climbing and pressing forward in grey daylight', anchor: 'the concrete wall and platform edge crowded with climbers', light: 'overcast grey daylight', desc: 'high wall and platform crowded with climbers in grey daylight', a: 'the concrete wall crowded with climbers', l: 'overcast grey daylight', subj: 'the high wall and platform crowded with climbers' },
  S2: { name: 'S2', loc: 'an interior room by reinforced windows, with city buildings and black smoke outside', anchor: 'reinforced window frames facing the city skyline', light: 'diffuse daylight through the windows', desc: 'interior by reinforced windows, city buildings and black smoke outside', a: 'reinforced window frames facing the city skyline', l: 'diffuse daylight through the windows', subj: 'an interior room with reinforced window frames' },
  S3: { name: 'S3', loc: 'a city street with a temporary-closure sign and a biohazard symbol, pedestrians passing', anchor: 'the storefront frontage with signs', light: 'flat daytime daylight', desc: 'city street with a temporary-closure sign and biohazard symbol', a: 'the storefront frontage with signs', l: 'flat daytime daylight', subj: 'a city street with signs' },
  S4: { name: 'S4', loc: 'wet street ground marked by fighting, fallen bodies and blood stains', anchor: 'the patch of wet pavement where the fight happened', light: 'flat daytime daylight', desc: 'street ground with fighting, fallen bodies and blood stains', a: 'the wet pavement where the fight happened', l: 'flat daytime daylight', subj: 'street ground marked by fighting' },
}
function scenePlateEn(k) {
  const f = SCENE_PLATE_EN[k]
  if (!f) return undefined
  return [
    '[16:9] A single scene reference board for "' + f.name + '", arranged in four panels. Style: cinematic realism, clean location-design framing.',
    'Location: ' + f.loc + '.',
    'Four panels in strict left-to-right, top-to-bottom order:',
    '1. Wide establishing view of the location.',
    '2. Close-up of the main anchor object: ' + f.a + '.',
    '3. The ground or standing area where the characters will be placed.',
    '4. Light source or secondary anchor: ' + f.l + '.',
    '',
    'This is a location-anchoring board: all four panels show the same place, the same time, and the same materials.',
    'The frame contains architecture, structures, ground, doors, windows, the main anchor object, and light only.',
    'The four panels stay separate and never merge into one wide landscape.',
    STYLE_STILL_TAIL,
  ].join('\n')
}
const SCENE_H3_EN = SCENE_PLATE_EN
const PROP_SHEET_EN = {
  'H标志白T恤': 'A single prop reference sheet showing a white crew-neck T-shirt with a black letter H printed on the chest, laid flat on a pure white background, front and slight three-quarter views with visible fabric weave and print texture.',
  'NO SMOKING标志': 'A single prop reference sheet showing a standard NO SMOKING sign with a red circle and slash over a cigarette symbol, a small wall-mounted plaque, front view on a pure white background.',
  "日文'臨時休業'招牌": 'A single prop reference sheet showing a storefront hanging sign with a white face and black characters reading "臨時休業", front view on a pure white background.',
}
function propSheetEn(name) {
  const core = PROP_SHEET_EN[name]
  if (!core) return undefined
  return core + ' The frame shows the prop alone against the background. ' + STYLE_STILL_TAIL
}

// 重跑时按 name 恢复用户已生成的绑定，避免清空工作台成果（事故防护）。
let OLD_BINDINGS = null
function loadExistingBindings() {
  const pj = join(PROJECT_DIR, 'project.json')
  if (!existsSync(pj)) return null
  try {
    const old = JSON.parse(readFileSync(pj, 'utf8'))
    const pick = (arr, field) => new Map((arr || []).map((x) => [x.name, x[field]]).filter((x) => x[1]))
    const b = {
      subjects: pick(old.subjects, 'designSheetAssetId'),
      scenes: pick(old.scenes, 'plateAssetId'),
      props: pick(old.props, 'designSheetAssetId'),
    }
    if (!(b.subjects.size || b.scenes.size || b.props.size)) return null
    // 同时收集这些绑定 id 对应的 asset 记录，供 writeProject 补回 manifest
    const keepIds = new Set([...b.subjects.values(), ...b.scenes.values(), ...b.props.values()])
    b.keepAssets = []
    const mf = join(PROJECT_DIR, 'assets', 'manifest.json')
    if (existsSync(mf)) {
      try {
        const oldManifest = JSON.parse(readFileSync(mf, 'utf8'))
        b.keepAssets = oldManifest.filter((a) => keepIds.has(a.id))
      } catch {}
    }
    return b
  } catch { return null }
}

const PLACEHOLDER_SRC = join(SRC, 'shots', 'shot_001_first.jpg') // 现成图，仅占 blob 槽位
function makePlaceholderAssets(subjects, scenes, props) {
  const out = []
  const add = (target, field, label, bindingMap) => {
    const existing = bindingMap && bindingMap.get(target.name)
    if (existing) {
      // 保留用户已生成的图：沿用同一 id，重建 manifest 记录，物理文件原样保留不覆盖。
      // 工作台从 manifest 加载资产，缺记录会导致 getBlob 读不到。
      target[field] = existing
      const imgDir = join(PROJECT_DIR, 'assets', 'images')
      let ext = 'jpg'
      if (existsSync(join(imgDir, existing + '.png'))) ext = 'png'
      const file = join(imgDir, existing + '.' + ext)
      out.push({
        asset: {
          id: existing, kind: 'image', mimeType: ext === 'png' ? 'image/png' : 'image/jpeg',
          filename: `kept_${label}`, size: existsSync(file) ? statSync(file).size : 0,
          createdAt: NOW, source: 'extracted', projectId: PROJECT_ID,
          fileRelPath: `assets/images/${existing}.${ext}`, width: 1080, height: 608, placeholder: true,
        },
        srcFile: null, ext: null, id: existing,
      })
      return
    }
    const id = rid('image')
    const asset = {
      id, kind: 'image', mimeType: 'image/jpeg', filename: `placeholder_${label}`,
      size: statSync(PLACEHOLDER_SRC).size, createdAt: NOW, source: 'extracted',
      projectId: PROJECT_ID, fileRelPath: `assets/images/${id}.jpg`,
      width: 1080, height: 608, placeholder: true,
    }
    target[field] = id
    out.push({ asset, srcFile: PLACEHOLDER_SRC, ext: 'jpg', id })
  }
  subjects.forEach((s, i) => add(s, 'designSheetAssetId', `sub_${i + 1}`, OLD_BINDINGS?.subjects))
  scenes.forEach((s, i) => add(s, 'plateAssetId', `scene_${i + 1}`, OLD_BINDINGS?.scenes))
  props.forEach((p, i) => add(p, 'designSheetAssetId', `prop_${i + 1}`, OLD_BINDINGS?.props))
  return out
}

// ---- 工作台参考图打包模拟器（与 consistency.ts 纯函数逐字对齐）----
// 视频 packed = [keyframe, ...chars, ...props, scene]；静帧(remake) = [charOne, scene]。
// 占位后所有槽位都在，静态 <Picture N> 才能与运行时 blob 顺序一一对应。
const wfUniq = a => { const o = []; for (const x of a) if (x && !o.includes(x)) o.push(x); return o }
const wfKeys = s => wfUniq([s.id, s.name, s.role].map(x => String(x ?? '').trim()).filter(x => x.length >= 2))
const wfMatch = (token, S) => { const k = String(token ?? '').trim(); if (!k) return; const lo = k.toLowerCase(); return S.find(s => wfKeys(s).some(x => x === k || x.toLowerCase() === lo)) }
const wfInfer = (text, S) => { const t = String(text || ''); if (!t.trim()) return []; return S.filter(s => wfKeys(s).some(k => t.includes(k))) }
const wfCastText = s => [s.title, s.visualPrompt, s.videoPrompt, s.voiceover, s.blocking].map(x => String(x ?? '')).join('\n')
const wfBoundIds = (s, S) => wfUniq([...(s.subjectIds || []).map(t => wfMatch(String(t), S)?.id).filter(Boolean), ...wfInfer(wfCastText(s), S).map(x => x.id)])
const wfPropText = s => [s.title, s.visualPrompt, s.videoPrompt, s.propFocus, s.blocking, s.purpose].map(x => String(x ?? '')).join('\n')
const wfPropsForShot = (s, P) => (P || []).filter(p => p.name && wfPropText(s).includes(p.name))
const wfSceneFor = (s, scenes) => { const all = scenes || []; if (!all.length) return; const b = s.sceneId ? all.find(x => x.id === s.sceneId) : undefined; return b || all.find(x => wfCastText(s).includes(x.name)) || all[0] }
// 由 breakdown key 反查中文名->key（用于 subject_definitions 描述）
const NAME2KEY = { '白T恤短发女子': 'A', '奔跑女子': 'B', '赤裸上身男子': 'C', '躺地受伤女子': 'D', '白裙哭泣女子': 'E', '红眼站立女子': 'F', '沙发上的中年发福男子': 'G' }
const NAME_EN = { '白T恤短发女子': 'the woman in the white T-shirt', '奔跑女子': 'the running woman', '赤裸上身男子': 'the shirtless man', '躺地受伤女子': 'the injured woman on the ground', '白裙哭泣女子': 'the crying woman in white', '红眼站立女子': 'the standing woman with red eyes', '沙发上的中年发福男子': 'the middle-aged man on the sofa' }
const nameEn = n => NAME_EN[n] || String(n);
// 返回 {video:[{kind,sub|key,name}], still:[...]}。kind: keyframe/character/prop/scene
function wfPackedSlots(shotStub, subjects, scenes, props) {
  const speakerLabel = (shotStub.voiceover || '').match(/^([^：:\n]{1,12})[：:]/)?.[1]?.trim()
  const speaker = speakerLabel ? wfMatch(speakerLabel, subjects) : undefined
  const wanted = wfUniq([...(speaker ? [speaker.id] : []), ...wfBoundIds(shotStub, subjects)])
  const charSlots = wanted.map(id => subjects.find(s => s.id === id)).filter(Boolean).map(sub => ({
    kind: 'character', key: NAME2KEY[sub.name] || null, name: sub.name,
    isSpeaker: Boolean(speaker && speaker.id === sub.id),
  }))
  const propSlots = wfPropsForShot(shotStub, props).map(p => ({ kind: 'prop', name: p.name }))
  const sc = wfSceneFor(shotStub, scenes)
  const sceneSlot = sc ? [{ kind: 'scene', name: sc.name }] : []
  const hasKeyframe = Boolean(shotStub.imageAssetId)
  const video = [...(hasKeyframe ? [{ kind: 'keyframe' }] : []), ...charSlots, ...propSlots, ...sceneSlot].slice(0, 9)
  const still = [...charSlots.slice(0, 1), ...sceneSlot]
  return { video, still }
}

// ---- 中文 <Picture N> 锚定句（静帧：remake 分支只提交 charOne + 场景）----
function refAnchoringEn(stillSlots) {
  const slots = stillSlots || []
  if (!slots.length) return ''
  const parts = []
  slots.forEach((slot, i) => {
    const p = '<Picture ' + (i + 1) + '>'
    if (slot.kind === 'character') parts.push(p + ' (a multi-view character sheet used for identity and wardrobe continuity, separate from the final frame)')
    else if (slot.kind === 'scene') parts.push(p + ' (a scene plate locking the space, materials and light direction)')
    else parts.push(p + ' (a key-prop reference locking shape, material and color)')
  })
  return ' Reference continuity: ' + parts.join(', ') + '.'
}

// ---- Strict MiniMax H3 Ref2VA six-section prompt (English body) ----
function h3VideoPrompt(n, fullEn, motionEn, sound, lines, slots) {
  const defs = []
  const retents = []
  let cNo = 0
  ;(slots || []).forEach((slot, i) => {
    const pic = '<Picture ' + (i + 1) + '>'
    if (slot.kind === 'keyframe') {
      defs.push(pic + ' is a four-panel keyframe reference for this shot, used for action order and composition guidance only.')
      retents.push(pic + ' (four-panel keyframe): weak_reference - action order and composition guidance only; the final output remains one continuous shot.')
    } else if (slot.kind === 'character') {
      cNo += 1
      const desc = SUBJECT_DEF_EN[slot.key] || 'the described character'
      defs.push(pic + ' is a multi-view character sheet of <Subject ' + cNo + '> (' + nameEn(slot.name) + '), showing front, side and back views.')
      defs.push('<Subject ' + cNo + '> is ' + desc + ', as shown in ' + pic + '.')
      retents.push(pic + ' (multi-view character sheet): fully_preserved - identity reference for <Subject ' + cNo + '>.')
      retents.push('<Subject ' + cNo + '> (appears in [Shot 1]): fully_preserved - face, hairstyle, body proportions, age and wardrobe come from ' + pic + '.')
    } else if (slot.kind === 'prop') {
      defs.push(pic + ' is a multi-angle key-prop reference for ' + nameEn(slot.name) + ', locking shape, material and color.')
      retents.push(pic + ' (key prop): fully_preserved - shape, material and color reference.')
    } else if (slot.kind === 'scene') {
      defs.push(pic + ' is the scene plate for ' + nameEn(slot.name) + ', locking space, materials and lighting for the unified location.')
      retents.push(pic + ' (scene plate): fully_preserved - space, materials, weather and light reference.')
    }
  })
  let speakerSub = 0
  if (lines.length) {
    let c = 0
    for (const slot of slots || []) if (slot.kind === 'character') { c += 1; if (slot.isSpeaker) { speakerSub = c; break } }
  }
  const charCount = (slots || []).filter(x => x.kind === 'character').length
  const who = charCount ? 'the characters defined in subject_definitions' : 'the described scene'
  const scSlot = (slots || []).find(x => x.kind === 'scene')
  const where = scSlot ? nameEn(scSlot.name) : 'the described setting'
  let body = String(fullEn || '').trim()
  const motion = String(motionEn || '').trim()
  if (motion && !body.toLowerCase().includes(motion.slice(0, 20).toLowerCase())) body += ' ' + motion
  const dlg = (lines || []).map(l => l.text).join(' ')
  if (dlg) {
    const sub = '<Subject ' + (speakerSub || 1) + '> (S' + (speakerSub || 1) + ')'
    const speech = sub + ' says in a low, exhausted middle-aged male voice with complaint and resignation: <d>[' + dialogueLang(dlg) + '] ' + dlg + '</d> He presses his lips together and keeps his mouth closed after speaking; all other characters keep their mouths closed.'
    if (body.includes('</d>')) body += ' ' + speech.replace(/^.*?says /, 'Then ' + sub + ' says ')
    else body += ' ' + speech
  }
  const nShots = (body.match(/\[Shot \d+\]/g) || []).length || 1
  const span = nShots > 1 ? 'a continuous sequence from [Shot 1] to [Shot ' + nShots + ']' : 'a single continuous [Shot 1]'
  return [
    'subject_definitions:',
    defs.join('\n'),
    '',
    'summary:',
    '[reference generation] The target video is ' + span + ' showing ' + who + ' in ' + where + '. Character sheets preserve identity and wardrobe, scene plates preserve space and lighting, and the keyframe provides action-order guidance.',
    '',
    'retention_analysis:',
    retents.join('\n'),
    '',
    'detailed_description:',
    STYLE_VIDEO,
    body.includes('[Shot 1]') ? body : '[Shot 1] ' + body,
    '',
    'overall_soundscape: ' + String(sound || 'Natural diegetic sound from the visible actions.').trim(),
    'non_diegetic_music: N/A',
  ].join('\n')
}

// ---- 主体/场景/道具 ----
function buildSubjects(bd) {
  const chars = (bd.whole_video_vlm && bd.whole_video_vlm.characters) || []
  return chars.map((c) => {
    const n25 = (c.shots || []).flatMap((n10) => SHOTS25.filter((s) => s.map === n10).map((s) => s.n))
    const sub = {
      id: rid('sub'), name: c.name || c.id, kind: 'person',
      description: c.look || '', role: c.role || '', fromReference: true,
      voicePrompt: c.voice || undefined, sheetPrompt: subjectSheetEn(c.id, c.name), __key: c.id,
    }
    sub.description += `。出现分镜：第 ${[...new Set(n25)].sort((a, b) => a - b).join('、')} 镜`
    return sub
  })
}
function buildScenes() {
  return Object.keys(SCENE_PLATE_EN).map((id) => {
    const h3 = SCENE_H3_EN[id]
    return {
      id: rid('scn'), name: id, description: h3.desc, mainAnchor: h3.a, lighting: h3.l,
      platePrompt: scenePlateEn(id), __shots: SHOTS25.filter((s) => s.scene === id).map((s) => s.n),
    }
  })
}
function buildProps(bd) {
  const ps = (bd.whole_video_vlm && bd.whole_video_vlm.props) || []
  return ps.filter((p) => !/水印|logo|hddj|黄豆/i.test(p.name))
    .map((p) => ({ id: rid('prop'), name: p.name, description: p.note || '', sheetPrompt: propSheetEn(p.name), mentions: SHOTS25.filter((s) => s.map === 3).length }))
}

// ---- 环境声（中文 description 直接进声景）----
const SFX_BED = new Set(['other', 'impact', 'laugh'])
const SFX_DROP = new Set(['pop', 'ding', 'click'])
function enSound(s) {
  const map = {
    '人群嘈杂': 'a noisy crowd', '喘息': 'heavy breathing', '肢体撞击声': 'bodies striking the ground',
    '奔跑脚步': 'running footsteps', '纸张翻动': 'paper rustling', '扑击': 'a sudden lunge',
    '倒地撞击声': 'a body hitting the ground', '女子摔倒在地': 'a woman falling to the ground',
    '咬合': 'teeth closing', '啃咬与挣扎声': 'biting and struggling sounds', '女子哭泣声': 'a woman crying',
    '衣物摩擦': 'teeth and cloth scuffling', '挣扎': 'struggling sounds', '低语': 'low murmurs',
  }
  const parts = String(s || '').split(/[\/、，,;；]+/).map(x => x.trim()).filter(Boolean)
  const out = parts.map(t => map[t] || t.replace(/[\u4e00-\u9fff]/g, '').trim()).filter(Boolean)
  return out.join('; ') || 'diegetic ambient sound'
}
function sfxBed(list) {
  return (list || []).filter((x) => SFX_BED.has(x.type) || x.description).map((x) => x.description || x.type).filter(Boolean)
}

// ---- 分镜 ----
function buildShots(bd, subjects, scenes, props, sceneFactsById, meta) {
  const shotToSubs = new Map()
  ;(bd.whole_video_vlm.characters || []).forEach((c, ci) => {
    for (const n10 of c.shots || []) {
      for (const s of SHOTS25.filter((x) => x.map === n10)) {
        if (!shotToSubs.has(s.n)) shotToSubs.set(s.n, [])
        shotToSubs.get(s.n).push(subjects[ci]?.id)
      }
    }
  })
  const out = SHOTS25.map((s25) => {
    const n1 = s25.n
    const m = meta[n1] || {}
    const start = typeof m.start === 'number' ? m.start : FALLBACK_TIME[n1][0]
    const end = typeof m.end === 'number' ? m.end : FALLBACK_TIME[n1][1]
    const rep = (bd.shots[s25.map - 1] || {}).vlm?.replication || {}
    const firstZh = m['首帧生图提示词'] || rep.image_prompt || ''
    const motionZh = m['图生视频动作提示词'] || rep.motion_prompt || ''
    const fullZh = m['完整视频提示词'] || rep.video_prompt || firstZh
    const en = EN_PROMPTS[n1] || {}
    const firstEn = en.first || (firstZh ? '' : rep.image_prompt || '')
    const motionEn = en.motion || (motionZh ? '' : rep.motion_prompt_en || '')
    const fullEn = en.full || (fullZh ? '' : rep.video_prompt_en || '')
    const perf = ((bd.shots[s25.map - 1] || {}).vlm || {}).performance || {}
    const sfx = ((bd.audio_plan || {}).sfx_merged || []).filter((x) => x.t >= start && x.t < end)
    const lines = VTT_LINES.filter((l) => l.t >= start && l.t < end)
    const sfxDesc = sfxBed(sfx).filter((d) => !SFX_DROP.has(d)).join('；')
    const sfxEn = sfxBed(sfx).filter((d) => !SFX_DROP.has(d)).map(enSound).join('; ')
    // 预览片段 sourceIn clamp 到 clip 实测时长内：25 镜切分比 10 镜抽取片段更细，
    // 越界时贴到片尾（保证有画面），时间轴时长仍按报告原值（不影响导出节奏）。
    const rawIn = start - S10_START[s25.map]
    const maxIn = Math.max(0, CLIP_REAL[s25.map] - (end - start))
    const sourceIn = +Math.min(Math.max(0, rawIn), maxIn).toFixed(3)
    const clamped = Math.abs(rawIn - sourceIn) > 0.01
    // 画面内人物：IN_FRAME_SUBS 以帧为准整镜重绑（breakdown 的 VLM shots 有漏绑/误绑）
    const boundSubs = subjects.filter((sub) => s25.subs.includes(sub.name)).map((sub) => sub.id)
    const visualZh = m.visual || ((bd.shots[s25.map - 1] || {}).vlm || {}).description || s25.story
    const voiceText = lines.map((l) => `${SPEAKER_NAME}：${l.text}`).join(' ')
    const sceneReal = scenes.find((x) => x.name === s25.scene)
    const stub = {
      subjectIds: boundSubs, voiceover: voiceText, title: s25.story,
      visualPrompt: visualZh, videoPrompt: '', blocking: undefined, propFocus: undefined,
      purpose: s25.story, sceneId: sceneReal ? sceneReal.id : undefined, imageAssetId: 'pending',
    }
    const slots = wfPackedSlots(stub, subjects, scenes, props)
    const sound = n1 === 3 ? 'Low indoor murmur in the apartment, then running footsteps and paper rustling from the street.' : (sfxEn || 'Natural diegetic sound from the visible actions.')
    const imagePrompt = firstEn + refAnchoringEn(slots.still)
    const shot = {
      id: rid('shot'), index: n1 - 1, title: s25.story,
      visualPrompt: visualZh,
      imagePrompt,
      videoPrompt: h3VideoPrompt(n1, fullEn, motionEn, sound, lines, slots.video),
      audioDescription: [perf.emotion && 'Mood: ' + perf.emotion, sfxDesc].filter(Boolean).join('; '),
      voiceover: voiceText,
      speakerHint: lines.length ? SPEAKER_NAME : undefined,
      speakerVoice: lines.length ? SPEAKER_VOICE : undefined,
      captionText: lines.length ? lines.map((l) => l.text).join(' ') : undefined,
      duration: +(end - start).toFixed(3),
      cameraMovement: camMove(s25.cam), shotSize: s25.size, purpose: s25.story,
      subjectIds: boundSubs, sceneId: sceneReal ? sceneReal.id : undefined,
      notes: `Source: extracted shot ${s25.map}. Original time: ${start}-${end}s. Pipeline: report-derived H3 prompt. Prompt body is English per MiniMax H3 spec; original Chinese source prompts are preserved in sourceChinesePrompts.`,
      status: 'video-generated', audioMode: lines.length ? 'h3-dialogue' : 'none', h3GenMode: 'reference',
      sourceChinesePrompts: { first: firstZh, motion: motionZh, full: fullZh },
      imageHistoryIds: [], videoHistoryIds: [], audioHistoryIds: [],
      _map: s25.map, _start: start, _sourceIn: sourceIn, _slots: slots,
    }
    return shot
  })
  for (const s of out) if (!s.startFramePrompt) s.startFramePrompt = s.imagePrompt
  validatePictureRefs(out, subjects)
  return out
}

// ---- 铁律校验：<Picture N> 数量必须与提交参考图顺序一致 ----
function validatePictureRefs(shots, subjects) {
  const problems = []
  for (const s of shots) {
    const slots = s._slots || { video: [], still: [] }
    const videoSlots = slots.video || []
    // 视频提示词按 video slots 编号（含关键帧/角色/道具/场景）
    const vpics = [...new Set((String(s.videoPrompt || '').split('summary:')[0].match(/<Picture \d+>/g) || []))]
    const vExpected = Array.from({ length: videoSlots.length }, (_, i) => `<Picture ${i + 1}>`)
    if (vpics.length !== vExpected.length || vpics.some((p, i) => p !== vExpected[i])) {
      problems.push(`镜${s.index + 1} 视频: 期望 ${vExpected.length} 张 vs 引用 [${vpics.join(',') || '无'}]`)
    }
    // 静帧锚定句按 still slots 编号（remake: charOne + scene）
    const stillSlots = slots.still || []
    const spent = [...new Set((String(s.imagePrompt || '').match(/<Picture \d+>/g) || []))]
    const sExpected = Array.from({ length: stillSlots.length }, (_, i) => `<Picture ${i + 1}>`)
    if (spent.length !== sExpected.length || spent.some((p, i) => p !== sExpected[i])) {
      problems.push(`镜${s.index + 1} 静帧: 期望 ${sExpected.length} 张 vs 引用 [${spent.join(',') || '无'}]`)
    }
  }
  if (problems.length) throw new Error('Picture↔参考图对应校验失败:\n' + problems.join('\n'))
}

// ---- 素材清单 ----
const MIME = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', wav: 'audio/wav', vtt: 'text/vtt' }
const KIND_FOLDER = { image: 'images', video: 'videos', audio: 'audio' }
const SFX_DUR = { 1:0.65, 2:0.71, 3:1.5, 4:1.35, 5:0.65, 6:0.65, 7:0.65, 8:0.65, 9:1.0, 10:1.5, 11:0.65, 12:1.39 }
const STEMS = ['effects', 'music', 'original', 'vocals', 'voice_S2']
function buildAssets(bd) {
  const out = []
  const add = (kind, ext, filename, srcFile, extra) => {
    const id = rid(kind)
    const asset = {
      id, kind, mimeType: MIME[ext] || 'application/octet-stream', filename,
      size: statSync(srcFile).size, createdAt: NOW, source: 'extracted',
      projectId: PROJECT_ID, fileRelPath: `assets/${KIND_FOLDER[kind]}/${id}.${ext}`, ...extra,
    }
    out.push({ asset, srcFile, ext, id })
  }
  for (const s of SHOTS25) {
    const p = String(s.n).padStart(3, '0')
    const q = String(s.map).padStart(3, '0')
    add('image', 'jpg', `frame_first_${p}`, join(SRC, 'shots', `shot_${q}_first.jpg`), { width: 1080, height: 608 })
    add('image', 'jpg', `frame_last_${p}`, join(SRC, 'shots', `shot_${q}_last.jpg`), { width: 1080, height: 608 })
    add('image', 'jpg', `frame_mid_${p}`, join(SRC, 'shots', `shot_${q}.jpg`), { width: 720, height: 135 })
    const d10 = (bd.shots[s.map - 1] || {}).duration || 1
    add('video', 'mp4', `clip_${p}`, join(SRC, 'clips', `shot_${q}.mp4`), {
      width: 480, height: 270, duration: +d10.toFixed(3), fps: 30,
      hasAudio: s.map !== 1 && s.map !== 9 && s.map !== 10,
    })
  }
  for (let n = 1; n <= 12; n++) {
    add('audio', 'wav', `sfx_${String(n).padStart(2, '0')}`, join(SRC, 'sfx', `sfx_${String(n).padStart(2, '0')}.wav`), { duration: SFX_DUR[n] })
  }
  for (const s of STEMS) add('audio', 'wav', `stem_${s}`, join(SRC, 'stems', `${s}.wav`), { duration: 85.05 })
  add('video', 'mp4', 'whole_480p', join(SRC, 'clips', 'whole_480p.mp4'), { width: 480, height: 270, duration: 85, fps: 30, hasAudio: true })
  return out
}

function buildSettings() {
  return {
    aspectRatio: '16:9', width: 1920, height: 1080, fps: 30, defaultShotDuration: 8.5,
    captionStyle: { fontFamily: 'Noto Sans CJK SC', fontSizeRatio: 0.03, color: '#ffffff', strokeColor: '#000000', strokeWidth: 3, bgColor: '#000000', bgOpacity: 0.4, position: 'bottom', bold: true },
    defaultTransition: 'none', bgmVolume: 0.22, originalVolume: 0.55, keepAmbientAudio: true,
    captionBg: false, burnCaptions: true, defaultVideoResolution: '1080p',
    captionHighlight: false, captionHighlightColor: '#ffd84d', captionHighlightScale: 1.2, ttsVoice: 'longanhuan_v3.6',
  }
}
function buildScript(bd) {
  const w = bd.whole_video_vlm || {}
  return {
    id: rid('script'), topic: PROJECT_NAME,
    content: `${w.summary || '末日丧尸题材短剧，25 镜拆解。'}\n\nHook：${w.hook || 'Open on a dense crowd climbing a high wall for an immediate hook.'}`,
    keywords: ['zombie', 'mutation', 'apocalypse', 'H3 remake'], style: 'live-action cinematic', aspectRatio: '16:9', shotDuration: 8.5, createdAt: NOW,
  }
}
function buildTimeline(shots) {
  let t = 0
  const TRANSITIONS = { 2: ['dissolve', 0.3] } // 报告：镜2 入叠化 0.3s，其余硬切
  const clips = shots.map((s, i) => {
    const tr = TRANSITIONS[s.index + 1] || []
    const clip = {
      id: rid('clip'), shotId: s.id, startTime: +t.toFixed(3), duration: s.duration,
      sourceIn: s._sourceIn, transitionIn: tr[0] || 'none', transitionDuration: tr[1] || 0,
      speed: 1, volume: 1, enabled: true,
    }
    t += s.duration
    return clip
  })
  return { clips, audio: [] }
}
function buildAgentState(bd) {
  const msg = `Imported from report.md (25-shot Chinese reverse-engineering report): zombie crisis H3 remake, 24 shots (watermark-only #25 dropped), 16:9. Prompt bodies are strict English MiniMax H3; Chinese originals preserved in sourceChinesePrompts.`
  return { autonomy: 'gated', messages: [{ id: rid('msg'), role: 'system', content: msg, createdAt: NOW }], tasks: [], callBudget: 24 }
}

function buildAll(bd, meta) {
  const subjects = buildSubjects(bd)
  const scenes = buildScenes()
  const props = buildProps(bd)
  const sceneFactsById = new Map()
  for (const sc of scenes) sceneFactsById.set(sc.name, SCENE_H3_EN[sc.name])
  const shots = buildShots(bd, subjects, scenes, props, sceneFactsById, meta)
  let assets = buildAssets(bd)
  assets = assets.concat(makePlaceholderAssets(subjects, scenes, props))
  const script = buildScript(bd)
  const timeline = buildTimeline(shots)

  const byShot = {}
  for (const a of assets) {
    const m = /_(\d{3})$/.exec(a.asset.filename)
    if (m) byShot[+m[1]] = byShot[+m[1]] || {}
    if (!m && a.asset.kind === 'video') byShot._whole = byShot._whole || {}
  }
  for (const a of assets) {
    const m = /_(\d{3})$/.exec(a.asset.filename)
    const bucket = m ? byShot[+m[1]] : a.asset.kind === 'video' ? byShot._whole : null
    if (!bucket) continue
    if (a.asset.filename.startsWith('frame_first')) bucket.first = a.id
    if (a.asset.filename.startsWith('frame_last')) bucket.last = a.id
    if (a.asset.filename.startsWith('frame_mid')) bucket.mid = a.id
    if (a.asset.filename.startsWith('clip_') || a.asset.kind === 'video' && !m) bucket.video = a.id
  }
  for (const s of shots) {
    const b = byShot[s.index + 1] || {}
    s.firstFrameAssetId = b.first
    s.lastFrameAssetId = b.last
    s.imageAssetId = b.mid || b.first
    s.videoAssetId = b.video
    delete s._map; delete s._start; delete s._sourceIn
  }
  for (const s of shots) if ((s.videoPrompt || '').trim()) s.compiledVideoPrompt = s.videoPrompt
  const bgmAsset = assets.find((a) => a.asset.filename === 'stem_music')
  const project = {
    id: PROJECT_ID, name: PROJECT_NAME, script, chapters: [], selectedChapterIds: [], productionChapterIds: [],
    shots, subjects: subjects.map(({ __key, ...rest }) => rest), props,
    scenes: scenes.map(({ __shots, ...rest }) => rest), timeline: clips0(timeline),
    settings: buildSettings(), bgmAssetId: bgmAsset?.id,
    bgmClip: bgmAsset ? { assetId: bgmAsset.id, startTime: 0, sourceIn: 0, duration: 85.05, volume: 0.22 } : undefined,
    pipelineMode: 'remake', sourceVideoAssetId: byShot._whole?.video,
    canvas: { nodes: [], edges: [], groups: [], viewport: { x: 0, y: 0, zoom: 0.85 } },
    agentState: buildAgentState(bd), createdAt: NOW, updatedAt: NOW, folderPath: PROJECT_DIR,
  }
  return { project, assets }
}
function clips0(timeline) { return timeline.clips }

function writeProject(r) {
  const { project, assets } = r
  for (const sub of ['', 'assets/images', 'assets/videos', 'assets/audio']) mkdirSync(join(PROJECT_DIR, sub), { recursive: true })
  const manifest = []
  const have = new Set()
  for (const a of assets) {
    if (a.srcFile) copyFileSync(a.srcFile, join(PROJECT_DIR, a.asset.fileRelPath))
    manifest.push(a.asset); have.add(a.asset.id)
  }
  // 保留绑定的 asset 记录必须仍在 manifest 里（工作台从 manifest 加载，物理文件已在）
  for (const a of (OLD_BINDINGS?.keepAssets || [])) {
    if (!have.has(a.id)) { manifest.push(a); have.add(a.id) }
  }
  writeFileSync(join(PROJECT_DIR, 'assets', 'manifest.json'), JSON.stringify(manifest, null, 2))
  writeFileSync(join(PROJECT_DIR, 'project.json'), JSON.stringify(project, null, 2))
}

function main() {
  const bd = JSON.parse(readFileSync(join(SRC, 'breakdown.json'), 'utf8'))
  // 补注合成角色 G：报告角色表漏收沙发男（VLM 只按高频角色归了 6 人）
  bd.whole_video_vlm.characters = bd.whole_video_vlm.characters || []
  if (!bd.whole_video_vlm.characters.some((c) => c.id === SPEAKER_KEY)) {
    bd.whole_video_vlm.characters.push({
      id: SPEAKER_KEY, name: SPEAKER_NAME,
      role: '说话人（帧证据 + S2 男声锁定）',
      look: '中年发福男子，深色头发发际线后移，脏旧白T恤绷在肚子上，深色短裤，脸颊与眼周带擦伤红痕，瘫躺灰色布艺沙发，右手握一罐Tiger啤酒',
      voice: SPEAKER_VOICE, shots: [3],
    })
  }
  // 场景 shots 用 25 镜号重建（breakdown 原本是 10 镜号）
  for (const sc of bd.whole_video_vlm.scenes || []) {
    if (!sc.shots) continue
    sc.shots = [...new Set(sc.shots.flatMap((n10) => SHOTS25.filter((s) => s.map === n10).map((s) => s.n)))]
  }
  const meta = existsSync(REPORT_MD) ? parseReport() : {}
  const missing = SHOTS25.filter((s) => s.n !== 3 && !(meta[s.n] || {})['首帧生图提示词']).map((s) => s.n)
  if (missing.length) console.warn(' WARN 未解析到首帧提示词的镜号（回退 breakdown）：', missing.join(','))
  OLD_BINDINGS = loadExistingBindings()
  if (OLD_BINDINGS) console.log('   保留已生成绑定：角色', OLD_BINDINGS.subjects.size, '场景', OLD_BINDINGS.scenes.size, '道具', OLD_BINDINGS.props.size)
  if (process.env.REBUILD === '1' && existsSync(PROJECT_DIR)) rmSync(PROJECT_DIR, { recursive: true, force: true })
  const r = buildAll(bd, meta)
  writeProject(r)
  console.log('OK 项目目录 =', PROJECT_DIR)
  console.log('   分镜', r.project.shots.length, '| 主体', r.project.subjects.length, '| 场景', r.project.scenes.length,
    '| 道具', r.project.props.length, '| 时间线', r.project.timeline.length, '| 素材', r.assets.length)
  const dlg = r.project.shots.filter((s) => s.voiceover)
  console.log('   台词镜', dlg.map((s) => `#${s.index + 1}`).join(',') || '无', '| H3英文提示词',
    r.project.shots.filter((s) => s.videoPrompt.includes('subject_definitions:')).length, '镜 | 中文原稿留存',
    r.project.shots.filter((s) => (s.sourceChinesePrompts?.first || '').trim()).length, '镜')
}

main()
