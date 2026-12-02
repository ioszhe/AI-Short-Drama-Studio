#!/usr/bin/env node
/**
 * import-rea-video.mjs — 从 REA-VIDEO 逆向报告目录生成剧流工作台项目
 * 用法：node tools/import-rea-video.mjs
 * 输出：/Users/seven/Documents/AI-Cut/<目录名>/（project.json + assets/ + manifest）
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// ---- 路径常量 ----
const HERE = '/Users/seven/Documents/tool/AI-Short-Drama-Studio/tools'

// H3 Image 英文静帧稿：由 tools/_h3img.mjs 生成，key = shot1..shot10（无则回退中文 image_prompt）
const H3_IMG = existsSync(join(HERE, 'prompts-h3img.json'))
  ? JSON.parse(readFileSync(join(HERE, 'prompts-h3img.json'), 'utf8'))
  : {}

const SRC = '/Users/seven/Documents/duanju/sangshi'
const CUT_ROOT = process.env.CUT_ROOT || '/Users/seven/Documents/AI-Cut'

// ---- 项目标识 ----
const PROJECT_NAME = '丧尸变异短剧复刻'
const PROJECT_ID = 'p_reasgs01'

// ---- 唯一说话人：台词全部出自 S2（男声 f0 116.8Hz，12.04–18.29s）----
// 原片证据链（2026-11-30 逐帧复核）：12.04–13.84「再不去找食物。」落在镜2 空镜上（画外音
// 领入），13.967 起画面切到「中年发福男子瘫躺沙发、握 Tiger 啤酒罐、嘴随台词开合」
// （shots/shot_003_first.jpg + 14.7s/16.6s 帧带字幕「你们那生病的老妈……怕是挨不过今晚」，
// report.md:593 表演表 #3 也写明「沙发上的中年男人｜嘴随台词开合」）。该角色被
// breakdown.whole_video_vlm.characters 漏收（VLM 只按角色出现次数归了 6 人），导致台词
// 一度被错绑到两位女角。main() 里补注这个合成角色（key G）。
// voiceover 写成「名字：台词」，app 的 speakerSubject / bindShotVoiceHints 靠这个标签
// 把音色绑到人物卡，没有标签声线就锁不住（nodePrompt.ts:126-158）。
const SPEAKER_NAME = '沙发上的中年发福男子'
const SPEAKER_VOICE = 'low, tired middle-aged American male voice, slow and slightly slurred, with a weary resigned tone'
// 台词说话人的角色 key（breakdown characters[].id）；Ref2VA 正文按 cast 位次给 (S1)
const SPEAKER_KEY = 'G'
// 台词后的嘴部收口动作句（欧美 spec：台词后必写嘴部收口；说话人为男性）
const SPEAKER_MOUTH = 'He presses his lips together and holds a tired, resigned gaze.'
// Ref2VA subject_definitions 人物英文身份短语（与 SUBJECT_LOOK_EN 同源、名词短语化）
const SUBJECT_DEF_EN = {
  A: 'a young Caucasian American woman with short blonde hair, wearing a white T-shirt with an "H" logo on the chest and dark shorts',
  B: 'a young Caucasian American woman with long brown hair, wearing a white tank top and dark shorts',
  C: 'an adult Caucasian American man, shirtless and muscular, with short brown hair',
  D: 'a young Caucasian American woman with short auburn hair and bare upper body, with bleeding wounds on her back and legs',
  E: 'a young Caucasian American woman with long blonde hair, wearing a white dress',
  F: 'a young Caucasian American woman with short dark hair and bare upper body, with blood on her chest and both eyes glowing red',
  G: 'a heavyset middle-aged Caucasian American man with thinning dark hair, a stained white T-shirt stretched over his belly and dark shorts, faint bruises on his face',
}
// detailed_description 开头的风格基准（欧美 spec §风格前置；16:9 不写画幅）
const STYLE_VIDEO = 'Live-action, dark supernatural streaming drama, cold overcast daylight, natural skin texture, gritty realistic detail.'

/** 与 electron/main.ts 目录名规则一致 */
function slugName(name, id) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').slice(0, 48) + '_' + id
}

const PROJECT_DIR = join(CUT_ROOT, slugName(PROJECT_NAME, PROJECT_ID))

// ---- 组装：主体/场景/道具/分镜/素材/剧本/时间线 ----
function buildAll(bd, remake) {
  const subjects = buildSubjects(bd)
  const scenes = buildScenes(bd)
  const props = buildProps(bd)
  const sceneForShot = new Map()
  const sceneFactsById = new Map()
  for (const sc of scenes) {
    for (const n of sc.__shots || []) sceneForShot.set(n, sc.id)
    const h3 = SCENE_H3[sc.name]
    if (h3) sceneFactsById.set(sc.id, { d: h3.d, a: h3.a, l: h3.l, subj: h3.subj })
  }
  // 镜3 的说话段（首 4 秒）在 S2 室内窗景房，VLM 把整镜归到 S3 街道；场景板以
  // 说话段所在房间为准（街道段在 videoPrompt 正文里用转场词带过，不占场景板）。
  const s2 = scenes.find((sc) => sc.name === 'S2')
  if (s2) sceneForShot.set(3, s2.id)
  const cleanScenes = scenes.map(({ __shots, ...rest }) => rest)
  const shots = buildShots(bd, subjects, sceneForShot, sceneFactsById)
  const assets = buildAssets(bd)
  const script = buildScript(bd)
  const timeline = buildTimeline(bd, shots)
  const clips = timeline.clips

  // 素材 id 回填到分镜：首帧/尾帧/中帧/视频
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
  }
  // remake.md 的 H3 生成单元（#8，首尾帧模式）覆盖对应分镜提示词
  if (remake && (remake.h3 || remake.frameFirst)) {
    const s8 = shots.find((s) => s.index + 1 === 8)
    if (s8) {
      if (remake.h3) s8.h3GenMode = 'fl2va'
      // 首尾帧都是静帧，必须走 H3 Image 英文稿；remake.md 中文原文里混着「4秒切…7秒切…」时间轴，不能直接用
      if (remake.frameFirst) s8.startFramePrompt = s8.imagePrompt || remake.frameFirst
      // 尾帧是图生图：输入首帧图，只改动作结束状态（阶段落幅那一瞬）
      s8.endFramePrompt = (H3_IMG.__endFrame || {}).prompt || remake.frameLast
      if (remake.h3) s8.videoPrompt = remake.h3
      s8.status = 'draft'
    }
  }
  // 界面「分镜视频」文本框绑的是 compiledVideoPrompt（实际发给出视频接口的全文），
  // 导入时必须与 videoPrompt 同步写入，否则打开项目点分镜视频看不到提示词（runner.ts:1271 也按此判空）。
  for (const s of shots) if ((s.videoPrompt || '').trim()) s.compiledVideoPrompt = s.videoPrompt
  const bgmAsset = assets.find((a) => a.asset.filename === 'stem_music')
  const project = {
    id: PROJECT_ID,
    name: PROJECT_NAME,
    script,
    chapters: [],
    selectedChapterIds: [],
    productionChapterIds: [],
    shots,
    subjects: subjects.map(({ __key, ...rest }) => rest),
    props,
    scenes: cleanScenes,
    timeline: clips,
    settings: buildSettings(),
    bgmAssetId: bgmAsset?.id,
    bgmClip: bgmAsset ? { assetId: bgmAsset.id, startTime: 0, sourceIn: 0, duration: 85.05, volume: 0.22 } : undefined,
    pipelineMode: 'remake',
    sourceVideoAssetId: byShot._whole?.video,
    canvas: { nodes: [], edges: [], groups: [], viewport: { x: 0, y: 0, zoom: 0.85 } },
    agentState: buildAgentState(bd),
    createdAt: NOW,
    updatedAt: NOW,
    folderPath: PROJECT_DIR,
  }
  return { project, assets, byShot }
}

// ---- 项目设置：16:9 1920×1080 30fps ----
function buildSettings() {
  return {
    aspectRatio: '16:9', width: 1920, height: 1080, fps: 30, defaultShotDuration: 8.5,
    captionStyle: { fontFamily: 'Noto Sans CJK SC', fontSizeRatio: 0.03, color: '#ffffff', strokeColor: '#000000', strokeWidth: 3, bgColor: '#000000', bgOpacity: 0.4, position: 'bottom', bold: true },
    defaultTransition: 'none', bgmVolume: 0.22, originalVolume: 0.55, keepAmbientAudio: true,
    captionBg: false, burnCaptions: true, defaultVideoResolution: '1080p',
    captionHighlight: false, captionHighlightColor: '#ffd84d', captionHighlightScale: 1.2, ttsVoice: 'longanhuan_v3.6',
  }
}

const REMAKE_MD = join(SRC, 'video', 'remake.md')

// ---- 通用：随机 ID（对齐工作台 id 风格：kind_xxxxxx_yyyy）----
function rid(prefix) {
  const a = Math.random().toString(36).slice(2, 8)
  const b = Math.random().toString(36).slice(2, 6)
  return `${prefix}_${a}_${b}`
}

// ---- 素材实测时长（秒），来自 breakdown 的 shot start/end 与 sfx 清单 ----
const CLIP_DUR = { 1: 10.1, 2: 3.9, 3: 9.2667, 4: 12, 5: 8.1333, 6: 2, 7: 12, 8: 9.0333, 9: 4.833, 10: 6.766 }
const SFX_DUR = { 1: 0.65, 2: 0.71, 3: 1.5, 4: 1.35, 5: 0.65, 6: 0.65, 7: 0.65, 8: 0.65, 9: 1.0, 10: 1.5, 11: 0.65, 12: 1.39 }
// 报告里 5 条中文环境声 ↔ 抽出的 12 条 sfx 素材的对应关系（按 t 排序后的序号）
const SFX_INDEX = {
  '人群嘈杂、喘息、肢体撞击声': 1,
  '扑击/倒地撞击声': 2,
  '女子摔倒在地': 3,
  '咬合/啃咬与挣扎声': 4,
  '女子哭泣声': 5,
}
const STEMS = ['effects', 'music', 'original', 'vocals', 'voice_S2'] // 确认导入的 5 个 stems
const NOW = Date.now()

// ---- 台词（video/transcript.vtt，说话人 S2）按时间戳归属到分镜 ----
// 台词并镜：原片 12.04–18.29s 是同一人（S2）的连续语音，却被镜2/镜3 边界（13.967）
// 切开——两镜各自 TTS，同一角色音色会漂。把首句时间戳挪进镜3 窗口，让同一说话人的
// 台词集中在一个分镜里出声；镜2 变纯空镜（画外音叙事不受影响）。
// 欧美版：台词全部英文（面向欧美用户，TTS 出英文口音）；音色描述也用英文。
const VTT_LINES = [
  { t: 14.0, end: 13.84, text: 'If we don\u2019t find food soon\u2026' },
  { t: 14.31, end: 16.15, text: 'your sick mother back home\u2026' },
  { t: 16.45, end: 18.29, text: 'I\u2019m afraid she won\u2019t last the night.' },
]

/** 台词语言标签：与 src/services/ai/h3Prompt.ts detectDialogueLanguage 同规则 */
function dialogueLang(text) {
  if (/[぀-ヿ]/.test(text)) return 'Japanese'
  if (/[가-힯]/.test(text)) return 'Korean'
  if (/[㐀-鿿]/.test(text)) return 'Chinese'
  return 'English'
}

/** 欧美版清洗：报告英文稿里残留的地域/人种/招牌描述统一改写（面向欧美用户重制） */
function westernize(text) {
  return String(text || '')
    .replace(/Japanese city street/gi, 'American city street')
    .replace(/\bJapanese\b/gi, 'American')
    .replace(/臨時休業/g, 'CLOSED')
    .replace(/\bAsian\b/gi, 'Caucasian')
    .replace(/\bChinese\b/gi, 'American')
}

// ---- 运镜中文 → 枚举 push|pull|pan|tilt|static|orbit ----
function camMove(raw) {
  if (!raw) return 'static'
  if (raw.includes('推')) return 'push'
  if (raw.includes('拉')) return 'pull'
  if (raw.includes('摇') || raw.includes('移')) return 'pan'
  return 'static'
}

// ---- 主体：whole_video_vlm.characters → Subject[]（characters 顺序与 subjects 一致）----
function buildSubjects(bd) {
  const chars = (bd.whole_video_vlm && bd.whole_video_vlm.characters) || []
  return chars.map((c) => {
    const sub = {
      id: rid('sub'),
      name: c.name || c.id,
      kind: 'person',
      description: c.look || '',
      role: c.role || '',
      fromReference: true,
      voicePrompt: c.voice || undefined,
      sheetPrompt: subjectSheetEn(c.id),
      // __key 供 Ref2VA subject_definitions 取英文短标签，写盘前剥离
      __key: c.id,
    }
    const shots0 = (c.shots || []).map((n) => n - 1)
    sub.description += `。出现分镜：第 ${shots0.map((n) => n + 1).join('、')} 镜`
    return sub
  })
}


// ---- 烘焙提示词：显示框=提交原文，运行时零拼装 ----
// 工作台 promptDraft(存稿, 运行时拼稿)：存稿为空就现拼中文模板（nodePrompt.ts:214-232）。
// 这里把三类出图框的最终英文全文直接写进存稿字段（Subject.sheetPrompt / Scene.platePrompt /
// StoryProp.sheetPrompt），显示框里是什么提交的就是什么，不再有中文组合。
// 注意：场景锚点英文头不含「场景锚点图 / 四宫格」中文字样，避开 nodePrompt.ts:216 的中文头护栏。
const STYLE_TAIL = 'Cinematic style (movie still / film photography): teal-orange or warm-cool contrast grading, soft film grain, restrained highlights, clean shadows, cinematic composition. Professional finish: cinematic color grading and lighting ratio, clear depth-of-field layering; no flat illustration, no watermark, no text labels.'
const SCENE_PLATE_EN = {
  S1: { name: 'S1', loc: 'Dense crowd packed against a platform and wall, dim grey daylight', anchor: 'The platform and wall the crowd presses against', light: 'Daytime, overcast grey light' },
  S2: { name: 'S2', loc: 'Interior room window looking out over the city, black smoke beyond the skyline', anchor: 'The window frame facing the city skyline', light: 'Daytime, hazy daylight through the window' },
  S3: { name: 'S3', loc: 'Urban street with a NO SMOKING sign, a Japanese temporary-closure sign, and pedestrians', anchor: 'The storefront frontage with its signs', light: 'Daytime, flat daylight' },
  S4: { name: 'S4', loc: 'Street ground level with a struggle, a fallen body, and blood on the pavement', anchor: 'The pavement where the struggle takes place', light: 'Daytime, flat daylight' },
}
function scenePlateEn(k) {
  const f = SCENE_PLATE_EN[k]
  if (!f) return undefined
  return [
    `[16:9] "${f.name}" scene anchor sheet / four-grid plate. Style: cinematic photorealism. Clean, like a movie location design sheet.`,
    `Location: ${f.loc}.`,
    'Exactly four cells, reading left to right, top to bottom:',
    `1. Wide establishing shot of the location (recognizably "${f.name}")`,
    `2. Close-up of the main anchor: ${f.anchor}`,
    '3. Ground / standing area where people will be placed later',
    `4. Light source or secondary anchor: ${f.light}`,
    '',
    'This is an anchor sheet, not a final frame: all four cells show the same place, the same time of day, the same materials.',
    'Absolutely no people: no humans, faces, hands, silhouettes, models, mannequins, passers-by, crowds, reflections of people in mirrors or glass, or human statues.',
    'Draw only architecture, structures, ground, doors and windows, main anchor objects and light. No living creatures.',
    'Never merge the four cells into one wide landscape.',
    STYLE_TAIL,
  ].join('\n')
}
const SUBJECT_LOOK_EN = {
  A: 'Young Caucasian American woman, short blonde hair, white T-shirt with an "H" logo on the chest, dark shorts, anxious expression',
  B: 'Young Caucasian American woman, long brown hair, white tank top, dark shorts, mid-run posture',
  C: 'Adult Caucasian American man, shirtless, muscular build, short brown hair, blood on his hands, climbing and biting',
  D: 'Young Caucasian American woman, short auburn hair, bare upper body, bleeding wounds on her back and legs, lying on the ground',
  E: 'Young Caucasian American woman, long blonde hair, white dress, kneeling and covering her face while crying',
  F: 'Young Caucasian American woman, short dark hair, bare upper body, blood on her chest, both eyes glowing red',
  G: 'Heavyset middle-aged Caucasian American man, thinning dark hair, stained white T-shirt, dark shorts, faint bruises on his face, slumped on a sofa holding a beer can',
}
function subjectSheetEn(id) {
  const look = SUBJECT_LOOK_EN[id]
  if (!look) return undefined
  return [
    '[16:9] A multi-view character styling board: one complete widescreen plate on a seamless pure white background (#FFFFFF), thin light-grey divider lines (white lines are invisible on white), no text, no watermark, no logos.',
    'Layout: on the left, two side-by-side cells - full-body front view and full-body back view, both in a neutral standing posture, head to footwear fully in frame; in the center, one cell - a front facial close-up, front view at eye level, enlarged head and shoulders, slightly weathered look, focusing on the eyes and eyelashes, sharp facial features, visible skin texture and pores, crisp focus, no blur and no depth-of-field softness; on the right, a two-column by three-row grid of six detail close-ups (read row by row): row 1 left three-quarter face and right three-quarter face, row 2 bag and clasp plus boots and leg wraps, row 3 back-of-head hairstyle plus collar and wrist guards. Detail objects must come only from the clothing and accessories actually present in the identity description; add nothing invented.',
    `Identity: ${look}.`,
    'Every cell must show the same person with the same makeup and hairstyle, the same outfit and accessories, and the same color palette; the face in the close-up and in every view is the same face. Lock the gender and age range to the identity description, never substitute them.',
    'Strictly exclude styling that contradicts the identity description: platinum or white-tailored gowns, hair crowns, long loose hair, jewelry, and any feminized or masculinized substitution; no prop breakdown diagrams, no unrelated figures.',
    `Photorealistic cinematic style: natural skin texture, soft side lighting, sharp focus. ${STYLE_TAIL}`,
  ].join('\n')
}
const PROP_SHEET_EN = {
  'H标志白T恤': 'Prop design sheet: a white crew-neck T-shirt with a single black letter "H" printed on the chest, laid flat on a plain pure white background, front view plus a slight three-quarter view, fabric weave and print texture visible.',
  'NO SMOKING标志': 'Prop design sheet: a standard "NO SMOKING" pictogram sign, red circle with a diagonal slash over a cigarette icon, mounted as a small wall sign, shown straight-on on a plain pure white background.',
  "日文'臨時休業'招牌": 'Prop design sheet: a storefront hanging sign board reading "CLOSED" in plain capitals, vertical white board with dark brush-style lettering, shown straight-on on a plain pure white background.',
}
function propSheetEn(name) {
  const core = PROP_SHEET_EN[name]
  if (!core) return undefined
  return `${core} Object only, no people, no scene. ${STYLE_TAIL}`
}

// ---- 场景：whole_video_vlm.scenes → Scene[]（__shots 供分镜回挂，导出前剥离）----
// 场景卡三字段一律中文（锚点图提示词显示框=提交原文，中文卡显示干净）。
// H3 视频需要英文场景事实：不改工作台逻辑（h3Prompt.ts:1715 englishOrOmit 对中文
// 场景字段只会得到 'from director notes'），改为在导入时把英文事实烘进每镜
// videoPrompt 正文（SCENE_EN），显示框里是什么提交的就是什么。
const SCENE_H3 = {
  S1: { zh: '平台与墙边，人群密集攀爬挤压，白天灰暗', aZh: '人群攀爬挤压的墙头与平台', lZh: '白天，阴沉灰光', d: 'Dense crowd packed against a platform and wall, dim grey daylight', l: 'Daytime, overcast grey light', a: 'The platform and wall the crowd presses against', subj: 'the crowded concrete platform and stepped wall' },
  S2: { zh: '室内窗前，窗外城市建筑与黑烟，白天', aZh: '面向城市天际线的窗框', lZh: '白天，窗外漫射光', d: 'Interior room window looking out over the city, black smoke beyond the skyline', l: 'Daytime, hazy daylight through the window', a: 'The window frame facing the city skyline', subj: 'the interior room with a large window facing the city skyline' },
  S3: { zh: '城市街道，街边有 NO SMOKING 标志与 CLOSED 招牌，行人往来，白天', aZh: '带招牌的临街店面正面', lZh: '白天，平光', d: 'Urban street with a NO SMOKING sign, a hanging "CLOSED" sign, and pedestrians', l: 'Daytime, flat daylight', a: 'The storefront frontage with its signs', subj: 'the urban street storefront frontage' },
  S4: { zh: '街道地面，打斗、倒地与地面血迹，白天', aZh: '发生搏斗的那片路面', lZh: '白天，平光', d: 'Street ground level with a struggle, a fallen body, and blood on the pavement', l: 'Daytime, flat daylight', a: 'The pavement where the struggle takes place', subj: 'the street ground level where the struggle takes place' }
}
function buildScenes(bd) {
  const scs = (bd.whole_video_vlm && bd.whole_video_vlm.scenes) || []
  return scs.map((s) => {
    const h3 = SCENE_H3[s.id] || {}
    const shots1 = s.shots || []
    return {
      id: rid('scn'),
      name: s.id || s.name || '场景',
      description: h3.zh || [s.where, s.when, s.look].filter(Boolean).join('；'),
      mainAnchor: h3.aZh || s.main_anchor || '场景主锚物件',
      lighting: h3.lZh || [s.when, s.light].filter(Boolean).join('，') || '与画面匹配的主光源',
      platePrompt: scenePlateEn(s.id),
      __shots: shots1,
    }
  })
}

// ---- 道具：只导入出现 ≥2 次的（水印 10 镜），其余并入场景 notes ----
function buildProps(bd) {
  const ps = (bd.whole_video_vlm && bd.whole_video_vlm.props) || []
  // 水印/Logo 属于后期包装层，不进项目道具
  return ps
    .filter((p) => !/水印|logo|hddj|黄豆/i.test(p.name))
    .map((p) => ({ id: rid('prop'), name: p.name, description: p.note || '', sheetPrompt: propSheetEn(p.name), mentions: (p.shots || []).length }))
}

// ---- 分镜：breakdown.shots → Shot[] ----
// 本镜真正要用的音效：sfx_merged 已带 on/group 字段，
// 落在台词区间内的条目是人声，剔掉，剩下的才是画面内音效。
function sfxOnTimeline(sfx, lines) {
  return (sfx || [])
    .filter((x) => !(lines || []).some((l) => x.t >= l.t && x.t < l.t + 2))
    .map((x) => ({ label: x.description || x.type, clip: x.clip }))
}

// ---- 音频轨：环境声按分镜起点入轨 ----
// 每镜一条 sfx 轨（assetId 指 sfx_01..12），startTime 用该镜在时间线上的起点，
// 让环境声随镜头落回原位；台词不建轨，走 h3-dialogue。
// ---- H3 标准视频提示词格式（integrated_multimodal_description 三字段，英文 + Acting 块）----
const SFX_EN = {
  '人群嘈杂、喘息、肢体撞击声': 'crowd murmur, heavy breathing, bodies slamming against each other',
  '扑击/倒地撞击声': 'a sudden pounce and a body hitting the ground',
  '女子摔倒在地': 'a woman crashing down onto the pavement',
  '咬合/啃咬与挣扎声': 'biting, chewing and struggling sounds',
  '女子哭泣声': 'a woman crying and sobbing',
}
const SFX_DROP = new Set(['pop', 'ding', 'click'])
// sfx_merged 里 37/42 条是包装文字/标题出现音（on.what 写明「文字标注/花字/字幕」），
// 是原片的 UI 音，不是画面内声；真正的环境声只有 other/impact/laugh 三类。
const SFX_BED = new Set(['other', 'impact', 'laugh'])

// sfx_merged 是按「文字标注/花字/标题出现」对齐的 UI 音采集，type 只有 pop/ding/click 的是
// 包装音；other/impact/laugh 才可能是画面内环境声。中文 description 只挂在环境声条目上，
// 所以 audioDescription 只取「有 description 或 type∈SFX_BED」的条目。
function sfxBed(list) {
  return (list || [])
    .filter((x) => SFX_BED.has(x.type) || x.description)
    .map((x) => x.description || x.type)
    .filter(Boolean)
}

function sfxEn(list) {
  const parts = (list || [])
    .filter((x) => !SFX_DROP.has(x.type))
    .map((x) => (x.description && SFX_EN[x.description]) || '')
    .filter(Boolean)
  return [...new Set(parts)].join(', ')
}

/** 参考锚定句：videoPrompt 也要按画布提交顺序（char1→char2→scene）用 <Picture N> 锁参考。
 * nChars = 绑定的人物参考数；场景板永远是最后一张。 */
function refAnchoring(nChars) {
  if (nChars <= 0) return ' Match the location, set dressing and light direction to <Picture 1> (scene plate).'
  const pics = Array.from({ length: nChars }, (_, i) => `<Picture ${i + 1}>`)
  const chars = nChars === 1 ? `${pics[0]} (character design sheet)` : `${pics.slice(0, -1).join(', ')} and ${pics[nChars - 1]} (character design sheets, in cast order)`
  const scene = `<Picture ${nChars + 1}> (scene plate)`
  return ` Lock identity and outfit to ${chars}; match the location, set dressing and light direction to ${scene}.`
}

function h3VideoPrompt(n, descEn, motionEn, sound, lines, refs) {
  const chars = (refs && refs.chars) || []
  const sc = refs && refs.scene
  const defs = []
  const retents = []
  chars.forEach((key, i) => {
    const si = i + 1
    // 多格角色设定图必须单独声明 <Picture N> 行（通用 spec 5.2 / 欧美 spec 3.1）
    defs.push(`<Picture ${si}> is the multi-view character sheet of <Subject ${si}>, showing the front, side and back views.`)
    defs.push(`<Subject ${si}> is ${SUBJECT_DEF_EN[key] || 'the referenced character'} in <Picture ${si}>. Lock face, hair, body, age and outfit. Identity reference only, not the first frame.`)
    retents.push(`<Picture ${si}> (multi-view character sheet): fully_preserved - identity features referenced for <Subject ${si}>.`)
    retents.push(`<Subject ${si}> (appears in [Shot 1]): fully_preserved - face, hair, body, age and outfit from <Picture ${si}>.`)
  })
  const scSi = chars.length + 1
  if (sc) {
    defs.push(`<Picture ${scSi}> is the location plate of <Subject ${scSi}>.`)
    defs.push(`<Subject ${scSi}> is ${sc.subj} in <Picture ${scSi}>, a unified location with ${String(sc.l || '').toLowerCase()}.`)
    retents.push(`<Picture ${scSi}> (location plate): fully_preserved - space and light referenced for <Subject ${scSi}>.`)
    retents.push(`<Subject ${scSi}> (appears in [Shot 1]): fully_preserved - space, materials, weather and light from <Picture ${scSi}>.`)
  }
  const who = chars.length ? chars.map((_, i) => `<Subject ${i + 1}>`).join(' and ') : ''
  const where = sc ? `<Subject ${scSi}>` : 'the referenced location'
  const ofWhat = who ? `of ${who} in ${where}` : `of ${where}`
  const dlg = (lines || []).map((l) => l.text).join(' ')
  // 说话人 = 台词角色在画面内 cast 的位次（欧美 spec：先称谓+音色后开口 + 嘴部收口动作；
  // 不发声的角色不分配 (Sx)，ID 只在正文首次发声处建立）
  const speakerSub = (refs && refs.speakerSub) || 1
  const speech = dlg
    ? ` <Subject ${speakerSub}> (S1) says in ${SPEAKER_VOICE}: <d>[${dialogueLang(dlg)}] ${dlg}</d> ${SPEAKER_MOUTH} Only (S1) speaks in this shot.`
    : ''
  let body = VIDEO_BODY_EN[n] || cleanVideoBody(descEn)
  if (!VIDEO_BODY_EN[n] && motionEn) {
    const m = cleanVideoBody(motionEn)
    if (m) body += (/[.!?…]$/.test(body) ? ' ' : '. ') + m.charAt(0).toUpperCase() + m.slice(1) + '.'
  }
  // 正文里的 {{SPEECH}} 占位符 = 台词插在正文中间（镜3 台词属于沙发男室内段，
  // 声音在切到街道前结束）；没有占位符则照旧追加在正文末尾。
  if (speech && body.includes('{{SPEECH}}')) body = body.replace('{{SPEECH}}', speech.trim())
  else body += speech
  if (refs && typeof refs.nRefs === 'number') body += refAnchoring(refs.nRefs)
  // 镜内切镜：正文自带 [Shot 2]/[Shot 3] At MM:SS.mmm 严格递增时间戳（通用 spec 4.1.2）；
  // 单镜正文才补 [Shot 1] 前缀；summary 的镜头跨度随之变化
  const nShots = (body.match(/\[Shot \d+\]/g) || []).length || 1
  const shotSpan = nShots > 1 ? `a [Shot 1]–[Shot ${nShots}] sequence` : 'one continuous [Shot 1]'
  return [
    'subject_definitions:',
    defs.join('\n'),
    '',
    'summary:',
    `[reference generation] The target video is ${shotSpan} ${ofWhat}. Character sheets lock identity only. The location plate locks space and light only.`,
    '',
    'retention_analysis:',
    retents.join('\n'),
    '',
    'detailed_description:',
    STYLE_VIDEO,
    body.includes('[Shot 1]') ? body : `[Shot 1] ${body}`,
    '',
    `overall_soundscape: ${cap(sound || 'Only the natural sounds of the actions on screen.')}`,
    'non_diegetic_music: N/A',
  ].join('\n')
}

function cap(s) {
  const t = String(s || '').trim()
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t
}

// 个别分镜的报告英文稿需要按原片证据整段重写（key = 1 起分镜号）。镜内切镜按
// 通用 spec 4.1.2 写 [Shot N] At MM:SS.mmm 严格递增时间戳 + the camera cuts to，
// 每个镜头单套连贯运镜；正文单次时间轴叙述，不复述两遍（报告稿 desc+motion 重复）。
// {{SPEECH}} 让台词落在镜3 室内段；切点取自原片取证（镜3 说话段≈3.5s，17.5s 全局切街道）。
const VIDEO_BODY_EN = {
  1: '[Shot 1] Over-the-shoulder medium shot: a blurred figure in a white hoodie fills the lower-left foreground seen from behind, mid-ground a short-haired woman lying face-down on grey concrete with blood at her lips and across her back, a muscular naked man straddling her back pressing slightly forward as she lifts her head to look up toward the white-clad figure with a pained expression, white crosswalk paint and a spreading blood pool around her. [Shot 2] At 00:03.500, the camera cuts to a tall concrete stepped wall where dozens of naked men climb upward in coordinated motion, bodies stacked layer upon layer. [Shot 3] At 00:08.000, the camera cuts to a dark glass window with a black smoke column rising into the overcast sky and faint city-building silhouettes on the horizon, the camera pushing in with small amplitude at slow speed while the smoke slowly disperses. Cold grey overcast lighting with smooth stabilized camera movement throughout.',
  2: '[Shot 1] Static wide empty shot through a window boarded up with two diagonal wooden planks; the boarded window, the overcast city rooftops and the distant chimney stay anchored in place. Motion comes only from secondary physics: the translucent white sheer curtains on both sides swaying slowly in the wind, black smoke from the chimney continuously rising and dispersing, rain droplets holding still on the glass, and a very slow subtle push-in with small amplitude at slow speed. Cold low-saturation overcast mood, ending with the curtains still gently moving and the smoke still rising.',
  3: '[Shot 1] In a dim living room the camera holds a static medium shot: a heavyset middle-aged man in a stained white T-shirt and dark shorts slumped on a grey fabric sofa, a beer can held loosely in his right hand, faint bruises on his face, eyes half closed and brow furrowed, his mouth moving slowly with the words while his head and shoulders barely rise with his breathing.{{SPEECH}} [Shot 2] At 00:04.000, the camera cuts to three young women sprinting toward the lens down an abandoned city street beneath a hanging "CLOSED" banner and a NO ENTRY sign, papers scattering on the empty asphalt. [Shot 3] At 00:08.000, the camera cuts to an over-the-shoulder view past a shirtless man with stitched scars on his back, watching the women run away into the distance.',
  4: '[Shot 1] A muscular shirtless man with a vertical stitched scar on his back turns from facing away, leaps forward with arms outstretched and mouth wide open roaring, slams into a concrete wall and cracks it, then crouches over a person in black clothing on the ground biting at their head, debris shifting and fabric tearing while blood seeps out, the camera tracking him from behind to a front medium shot. [Shot 2] At 00:07.000, the camera cuts to a close-up of his bare foot stomping down on the person\'s torn black shorts, skin and blood exposed under the sole, urban ruined street with glass buildings and abandoned cars out of focus behind. Overcast cold diffused lighting with a sense of weight and impact in every movement.',
  5: '[Shot 1] A muscular shirtless man kneels on a crosswalk, gripping and tearing the orange-striped black long-sleeved top of a woman lying on her back, his fingers gradually getting bloodied, jaw clenched and brows furrowed with effort while her body shifts slightly with the pulling, blurred pedestrians moving slowly in the background. [Shot 2] At 00:04.000, the camera cuts to a close-up of the woman\'s face, cheek pressed to the ground, blood dripping from the corner of her mouth, eyes wide open toward the camera in pain and fear, hair spread on the wet pavement with a slight wet sheen, the camera holding a static shot.',
  6: '[Shot 1] A close-up of a young woman\'s face, both hands pressed over her mouth as she sobs, tears streaming down her cheeks, brows tightly furrowed and shoulders trembling, loose hair strands swaying in a light breeze under outdoor natural light from the front left with a blurred city bokeh background. [Shot 2] At 00:01.300, the camera cuts to the same woman lying face-down on the rough ground, head turned to the side, mouth slightly open and gasping, dark red blood at her lips dripping onto the ground to form a small dark pool, eyes darting sideways in pain, chest rising and falling with her breath, slight handheld shake with shallow depth of field.',
  7: '[Shot 1] Medium shot from a slight high angle with a mostly static camera and subtle handheld shake: a shirtless muscular man kneels on a crosswalk, hands pressing down on a nude short-haired woman lying face-down with a heart-shaped wound bleeding dark red and spreading outward along her back, a blurred figure in a white hoodie remaining still in the foreground. The woman first lies still with her eyes closed, then slowly lifts her head and turns toward the camera, her eyes opening from pained to alert, after which the man leans forward bringing his mouth close to her face and neck in a slow kiss-like bite motion while she tilts her head back and closes her eyes; hair strands drift slightly and blood keeps seeping from the wound.',
  9: '[Shot 1] Camera starts at a high angle looking down at the grey tiled ground with the prone woman\'s wounded back in the foreground (out of focus), her left hand in a black fingerless glove braced on the tiles, then slowly tilts up and pushes in with small amplitude at slow speed to reveal the kneeling woman in the white puff-sleeve dress. She keeps a forward-leaning kneeling posture, right hand reaching toward the prone figure and left hand covering her mouth, her expression intensifying from tension to fearful tears with brows locked. The prone woman stays motionless with the torn wound and blood on her back, and the spreading bloodstains on the ground hold static. Smooth stable camera movement, ending on a close-up of the kneeling woman\'s face.',
  10: '[Shot 1] Static over-the-shoulder medium shot on an overcast American city street, grey buildings, a traffic-signal pole and white asphalt markings behind with blurred distant cars. The short-haired woman starts head-bowed with dark hair covering her face, blood dripping steadily from below her torso. She slowly straightens up, hair parting to both sides to reveal a blood-smeared face with wide staring eyes, her gaze hardening from dazed to fierce as she stares toward the camera, then her mouth opens in a roar, both arms thrust forward as her body lunges aggressively toward the lens, hair whipping forward with momentum. The foreground head stays blurred and stationary; the camera holds fixed while the subject moves toward it, creating a slight perspective enlargement. Overcast diffuse light with still air and a static street background.',
}

// 镜3 标题：breakdown.narrative 是 VLM 误标（把整镜归给街道女角）；原片证据
// （shots/shot_003_first.jpg、report.md:593 表演表 #3、speakers S2 男声）确认
// 首段是沙发男说话 → 标题与 purpose 按原片重写。
const TITLE_FIX = {
  3: '沙发上的中年发福男子握着啤酒罐说出「生病的老妈挨不过今晚」，随后切到街道三女奔跑与赤膊男过肩目送',
}

// overall_soundscape 逐镜覆盖（key = 1 起分镜号）：report 的 t=23 扑击撞击声按
// 时间窗 [13.967, 23.233) 落进了分镜3，但扑击动作属于分镜4 的画面（t=23 撞击
// 比镜边界早 0.23s，VLM 打点误差）→ 分镜4 已有自己的落地声稿，这里把分镜3
// 改写为本镜真实声景：室内低语 + 切街道后的奔跑脚步与纸张声。
const SOUNDSCAPE_EN = {
  3: 'A quiet dim room tone with the low mumble of a tired man, then pounding footsteps and rustling papers as the scene cuts to the street',
}

/** 报告英文稿 → 官方六段正文：分镜标记统一 [Shot 1]、运镜官方措辞、清负向清单词 */function cleanVideoBody(text) {
  return String(text || '')
    .replace(/\[Shot\s*\d+\]/gi, '')
    .replace(/Camera smoothly pushes in\s*\/\s*cuts to/gi, 'The camera pushes in smoothly, then the shot cuts to')
    .replace(/approximately \d+% push-in zoom/gi, 'a push-in with small amplitude at slow speed')
    .replace(/pushes in approximately \d+%/gi, 'pushes in with small amplitude at slow speed')
    .replace(/pushes in about \d+%/gi, 'pushes in with small amplitude at slow speed')
    .replace(/a very slight slow push\/pull of about \d+%/gi, 'a very slow subtle push-in with small amplitude at slow speed')
    .replace(/\(about \d+%\)/gi, 'with small amplitude at slow speed')
    .replace(/slow push\/pull of about \d+%/gi, 'slow subtle push-in with small amplitude at slow speed')
    .replace(/Camera stays fixed, no push or pull/gi, 'The camera holds a static shot')
    .replace(/smooth stabilized camera, no handheld shake/gi, 'smooth stabilized camera movement')
    .replace(/, no handheld shake/gi, ', smooth stabilized camera movement')
    .replace(/, no wind, static street background/gi, ' with still air and a static street background')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function buildShots(bd, subjects, sceneForShot, sceneFactsById) {
  const shotToSubs = new Map()
  ;(bd.whole_video_vlm.characters || []).forEach((c, ci) => {
    for (const n of c.shots || []) {
      if (!shotToSubs.has(n)) shotToSubs.set(n, [])
      shotToSubs.get(n).push(subjects[ci]?.id)
    }
  })
  const out = (bd.shots || []).map((s) => {
    const n1 = s.index
    const v = s.vlm || {}
    const perf = v.performance || {}
    const rep = v.replication || {}
    const nar = s.narrative || {}
    const sfx = ((bd.audio_plan || {}).sfx_merged || []).filter((x) => x.t >= s.start && x.t < s.end)
    const lines = VTT_LINES.filter((l) => l.t >= s.start && l.t < s.end)
    const sfxOn = sfxOnTimeline(sfx, lines)
    const sfxDesc = sfxBed(sfx).join('；')
    const desc = v.description || ''
    // 参考绑定先算好：videoPrompt 的 <Picture N> 锚定句必须与 boundSubjectIds+scene 的
    // 提交顺序一致（IN_FRAME_SUBS 过滤后为准）
    const boundSubs = applyInFrame(n1, (shotToSubs.get(n1) || []).filter(Boolean), subjects)
    const scId = sceneForShot.get(n1)
    // Ref2VA 六段式需要的引用上下文：画面内 cast（英文 key）、说话人位次、场景事实
    const castKeys = boundSubs.map((id) => (subjects.find((x) => x.id === id) || {}).__key).filter(Boolean)
    const speakerIdx = lines.length ? castKeys.indexOf(SPEAKER_KEY) : -1
    const refs = {
      chars: castKeys,
      speakerSub: speakerIdx >= 0 ? speakerIdx + 1 : 1,
      nRefs: boundSubs.length,
      scene: sceneFactsById.get(scId),
    }
    return {
      id: rid('shot'),
      index: n1 - 1,
      title: TITLE_FIX[n1] || (nar.point || desc).split(/[。；\n]/)[0].slice(0, 40),
      visualPrompt: desc,
      // H3 Image 只吃英文单张静帧稿（120-220 词，禁时间轴/声音/视频标签）；无稿才回退报告中文原文
      imagePrompt: (H3_IMG[`shot${n1}`] || {}).prompt || rep.image_prompt || '',
      videoPrompt: h3VideoPrompt(n1, westernize(rep.video_prompt_en || rep.video_prompt || desc), rep.motion_prompt_en, SOUNDSCAPE_EN[n1] || sfxEn(sfx), lines, refs),
      audioDescription: [perf.emotion && `情绪：${perf.emotion}`, perf.voice || '', sfxDesc].filter(Boolean).join('；'),
      voiceover: lines.map((l) => `${SPEAKER_NAME}：${l.text}`).join(' '),
      speakerHint: lines.length ? SPEAKER_NAME : undefined,
      speakerVoice: lines.length ? SPEAKER_VOICE : undefined,
      // voiceover 带「名字：」是为了锁音色，烧字幕用这句去掉标签
      captionText: lines.length ? lines.map((l) => l.text).join(' ') : undefined,
      // 原片字幕是包装水印（黄豆短剧 / 短链），不是台词，不进字幕轨：
      // 导出时 subtitle 来自 shot.voiceover、有 captionSrt 就按它烧录（exportFinal.ts:76-78）。
      // 这里两者都不写，避免把水印原样复刻成字幕。
      duration: +(s.end - s.start).toFixed(3),
      cameraMovement: camMove(v.camera_move),
      shotSize: v.shot_size || '',
      purpose: TITLE_FIX[n1] || nar.point || '',
      // breakdown 的 characters[].shots 是 VLM 推断，会把不在画面里的人物也绑上
      // （本剧镜6 背部伤口特写绑了裸男、画面只有躺地受伤女子）；IN_FRAME_SUBS 以帧为准修正。
      subjectIds: boundSubs,
      sceneId: scId,
      notes: [s.base?.label_zh && `素材判定：${s.base.label_zh}`, s.verdict && `结论：${s.verdict}`, `原始时间：${s.start}–${s.end}s`].filter(Boolean).join('\n'),
      status: 'video-generated',
      audioMode: lines.length ? 'h3-dialogue' : 'none',
      h3GenMode: 'reference',
      imageHistoryIds: [], videoHistoryIds: [], audioHistoryIds: [],
    }
  })
  // 首帧存稿落盘：存稿为空时生成端会现拼中文默认稿（nodePrompt.ts promptDraft），
  // 骨架里也看不到 <Picture N> 引用；首帧画面=本镜静帧画面，直接复用 imagePrompt。
  // （镜8 的 remake fl2va 覆盖在本函数返回后执行，仍会按 remake 原稿生效。）
  for (const s of out) if (!s.startFramePrompt) s.startFramePrompt = s.imagePrompt
  validatePictureRefs(out, subjects)
  return out
}

// ---- 画面内人物人工核对表（key = 分镜号，1 起，对应 shots/shot_NNN.jpg）----
// breakdown 的 whole_video_vlm.characters[].shots 是 VLM 推断，会把不在画面里的人物也
// 绑上（本剧镜6 背部伤口特写绑了「赤裸上身男子」，画面只有躺地受伤女子）；以帧为准
// 修正。值 = 允许绑定的角色名（characters[].name）白名单。
const IN_FRAME_SUBS = {
  1: ['赤裸上身男子', '躺地受伤女子'],
  3: ['沙发上的中年发福男子'],
  4: ['赤裸上身男子', '白裙哭泣女子'],
  6: ['白裙哭泣女子'],
  9: ['躺地受伤女子', '白裙哭泣女子'],
}

function applyInFrame(n1, ids, subjects) {
  const allow = IN_FRAME_SUBS[n1]
  // 替换语义：取证帧画面为准，出现白名单即整镜按白名单重绑
  //（breakdown 的 characters[].shots 漏收/误绑都由此覆盖，如镜1 的 C/D 不在其 shots 里）
  if (!allow) return ids
  return subjects.filter((s) => allow.includes(s.name)).map((s) => s.id)
}

// ---- 铁律校验：imagePrompt 的 <Picture N> 必须与画布参考提交顺序一一对应 ----
// 顺序 = speaker（voiceover 前缀名，可不在画面，提示词正文需声明「身份卡、不出现
// 人物」）→ subjectIds（画面内人物，char1/char2）→ scene。多引/漏引都会被 app 的
// h3ImagePrompt.ts:66-72 校验拒绝；fl2va 镜参考走 shotFrames，同序同数。
function validatePictureRefs(shots, subjects) {
  const problems = []
  for (const s of shots) {
    const ids = []
    if (s.speakerHint) {
      const sp = subjects.find((x) => x.name === s.speakerHint)
      if (sp) ids.push(sp.id)
    }
    for (const id of s.subjectIds) if (!ids.includes(id)) ids.push(id)
    const n = ids.length + (s.sceneId ? 1 : 0)
    const src = s.h3GenMode === 'fl2va' ? s.startFramePrompt || s.imagePrompt : s.imagePrompt
    const pics = [...new Set((src || '').match(/<Picture \d+>/g) || [])]
    const expected = Array.from({ length: n }, (_, i) => `<Picture ${i + 1}>`)
    if (pics.length !== n || pics.some((p, i) => p !== expected[i])) {
      problems.push(`镜${s.index + 1}: 参考图 ${n} 张（char=${ids.length} scene=${s.sceneId ? 1 : 0}）vs 引用 [${pics.join(',') || '无'}]`)
    }
    // app 还会按 subject.name 文本匹配补绑（inferSubjectsFromText 扫 title/visualPrompt/
    // videoPrompt/voiceover）：正文出现未绑定角色名会在生成端多挂一张参考图 → 引用数
    // 错位。写静帧稿时避开未绑定角色的全名。
    const text = [s.title, s.visualPrompt, s.compiledVideoPrompt || s.videoPrompt, s.voiceover].join('\n')
    for (const sub of subjects) {
      if (ids.includes(sub.id)) continue
      if (text.includes(sub.name)) {
        problems.push(`镜${s.index + 1}: 正文含未绑定角色「${sub.name}」，app 文本推断会额外补绑 → 改措辞或补进 IN_FRAME_SUBS`)
      }
    }
  }
  if (problems.length) throw new Error('Picture↔参考图对应校验失败:\n' + problems.join('\n'))
}

// ---- 素材清单：{ asset, srcFile, fileRelPath }，由 writeAndCopy 落盘 ----
const MIME = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', wav: 'audio/wav', vtt: 'text/vtt' }
const KIND_FOLDER = { image: 'images', video: 'videos', audio: 'audio' }

function buildAssets(bd) {
  const out = []
  const add = (kind, ext, filename, srcFile, extra) => {
    const id = rid(kind)
    const asset = {
      id, kind, mimeType: MIME[ext] || 'application/octet-stream', filename,
      size: statSync(srcFile).size, createdAt: NOW, source: 'extracted',
      projectId: PROJECT_ID, fileRelPath: `assets/${KIND_FOLDER[kind]}/${id}.${ext}`, ...extra,
    }
    out.push({ asset, srcFile: srcFile, ext, id })
  }
  for (let n = 1; n <= 10; n++) {
    const p = String(n).padStart(3, '0')
    add('image', 'jpg', `frame_first_${p}`, join(SRC, 'shots', `shot_${p}_first.jpg`), { width: 1080, height: 608 })
    add('image', 'jpg', `frame_last_${p}`, join(SRC, 'shots', `shot_${p}_last.jpg`), { width: 1080, height: 608 })
    add('image', 'jpg', `frame_mid_${p}`, join(SRC, 'shots', `shot_${p}.jpg`), { width: 720, height: 135 })
    add('video', 'mp4', `clip_${p}`, join(SRC, 'clips', `shot_${p}.mp4`), { width: 480, height: 270, duration: CLIP_DUR[n], fps: 30, hasAudio: n !== 1 && n !== 9 && n !== 10 })
  }
  for (let n = 1; n <= 12; n++) {
    const p = String(n).padStart(2, '0')
    add('audio', 'wav', `sfx_${p}`, join(SRC, 'sfx', `sfx_${p}.wav`), { duration: SFX_DUR[n] })
  }
  for (const s of STEMS) add('audio', 'wav', `stem_${s}`, join(SRC, 'stems', `${s}.wav`), { duration: 85.05 })
  add('video', 'mp4', 'whole_480p', join(SRC, 'clips', 'whole_480p.mp4'), { width: 480, height: 270, duration: 85, fps: 30, hasAudio: true })
  return out
}

// ---- 剧本 ----
function buildScript(bd) {
  const w = bd.whole_video_vlm || {}
  return {
    id: rid('script'),
    topic: PROJECT_NAME,
    content: `${w.summary || ''}\n\nHook：${w.hook || ''}`,
    keywords: ['丧尸', '变异', '末日', '剧情'],
    style: 'cinematic',
    aspectRatio: '16:9',
    shotDuration: 8.5,
    createdAt: NOW,
  }
}

// ---- 时间线：按分镜原始时间顺序排 ----
function buildTimeline(bd, shots) {
  let t = 0
  // 段落切换转场（真实合成在 ffmpeg 导出层，不写进 H3 提示词避免双重淡入淡出）：
  // 1 起分镜号 → [transitionIn, 时长秒]。镜1 开场淡入；镜2→3 是同一公寓内
  // 空镜→沙发男的硬切（原片即为 cut，不叠 fade）；镜7→8 高潮进哭泣（fl2va）、
  // 镜9→10 进红眼女收尾，两处 fade-black 隔段。
  const TRANSITIONS = { 1: ['fade-black', 0.5], 8: ['fade-black', 0.4], 10: ['fade-black', 0.4] }
  const clips = (bd.shots || []).map((s, i) => {
    const d = +(s.end - s.start).toFixed(3)
    const tr = TRANSITIONS[s.index] || []
    const clip = { id: rid('clip'), shotId: shots[i].id, startTime: +t.toFixed(3), duration: d, sourceIn: 0, transitionIn: tr[0] || 'none', transitionDuration: tr[1] || 0, speed: 1, volume: 1, enabled: true }
    t += d
    return clip
  })
  // 环境声不单独成轨：项目里 timeline 就是「画面轨」，混进音频条目会让导出的
  // mediaMap 按 shotId 去重后错位（exportFinal.ts:31-41）。环境声只留作分镜的
  // audioDescription（进 H3 声景），素材本身以 sfx_/stem_ 进资源库供人工取用。
  return { clips, audio: [] }
}

// ---- 智能体会话初始消息 ----
function buildAgentState(bd) {
  const msg = `从 REA-VIDEO 逆向报告导入：1.mp4（1:25 横屏 16:9，10 镜，丧尸/变异题材，混合制作）。判定：${(bd.summary?.verdict || '').slice(0, 400)}`
  return {
    autonomy: 'gated',
    messages: [{ id: rid('msg'), role: 'system', content: msg, createdAt: NOW }],
    tasks: [],
    callBudget: 24,
  }
}

// ---- 落盘：建目录、拷贝媒体、写 manifest 与 project.json ----
function writeProject(r) {
  const { project, assets } = r
  for (const sub of ['', 'assets/images', 'assets/videos', 'assets/audio']) {
    mkdirSync(join(PROJECT_DIR, sub), { recursive: true })
  }
  const manifest = []
  for (const a of assets) {
    const dest = join(PROJECT_DIR, a.asset.fileRelPath)
    copyFileSync(a.srcFile, dest)
    manifest.push(a.asset)
  }
  writeFileSync(join(PROJECT_DIR, 'assets', 'manifest.json'), JSON.stringify(manifest, null, 2))
  writeFileSync(join(PROJECT_DIR, 'project.json'), JSON.stringify(project, null, 2))
}

// ---- 解析 remake.md：#8 首/尾帧图片提示词 + H3 视频提示词块 ----
function parseRemake(md) {
  const out = { frameFirst: null, frameLast: null, h3: null }
  const lines = md.split('\n').map((l) => l.replace(/\r$/, ''))
  // 首/尾帧各对应「#N 首帧图」/「#N 尾帧图」小节下的一条「- 图片提示词：…」
  const promptAt = (headRe) => {
    const h = lines.findIndex((l) => headRe.test(l))
    if (h < 0) return null
    for (let i = h; i < Math.min(h + 5, lines.length); i++) {
      const k = lines[i].indexOf('图片提示词')
      if (k >= 0) return lines[i].slice(k + 5).replace(/^[：:]\s*/, '').trim() || null
    }
    return null
  }
  out.frameFirst = promptAt(/#\d+\s*首帧图/)
  out.frameLast = promptAt(/#\d+\s*尾帧图/)
  const m = md.replace(/\r\n/g, '\n').match(/```\s*text\n([\s\S]*?)```/)
  if (m && m[1].includes('integrated_multimodal_description')) out.h3 = m[1].trim()
  return out
}

function main() {
  const bd = JSON.parse(readFileSync(join(SRC, 'breakdown.json'), 'utf8'))
  // breakdown 的 characters 漏收镜3 的沙发男（VLM 只按高频角色归了 6 人）——
  // 台词说话人 S2（男声 f0 116.8Hz）就是他（report.md:593「沙发上的中年男人｜嘴随
  // 台词开合」）。补一个合成角色：buildSubjects 会给他出设定图稿并参与镜3 Ref2VA 绑定。
  bd.whole_video_vlm.characters = bd.whole_video_vlm.characters || []
  if (!bd.whole_video_vlm.characters.some((c) => c.id === 'G')) {
    bd.whole_video_vlm.characters.push({
      id: 'G',
      name: '沙发上的中年发福男子',
      role: '说话人（原片 12.04–18.29s 台词，S2 男声）',
      look: '中年发福男子，深色头发发际线后移，脏旧白T恤绷在肚子上，深色短裤，脸颊与眼周带擦伤红痕，瘫躺灰色布艺沙发，右手握一罐Tiger啤酒',
      voice: '低沉疲惫的中年男声，语速中等偏慢，带抱怨与无奈，句尾下沉',
      shots: [3],
    })
  }
  const remake = existsSync(REMAKE_MD) ? parseRemake(readFileSync(REMAKE_MD, 'utf8')) : null
  if (existsSync(join(PROJECT_DIR, 'project.json'))) {
    rmSync(PROJECT_DIR, { recursive: true, force: true })
  }
  const r = buildAll(bd, remake)
  writeProject(r)
  console.log('OK 项目目录 =', PROJECT_DIR)
  console.log('   分镜', r.project.shots.length, '| 主体', r.project.subjects.length, '| 场景', r.project.scenes.length, '| 时间线', r.project.timeline.length, '| 素材', r.assets.length)
  console.log('   H3提示词 =', remake && remake.h3 ? '已写入第8镜' : '未找到')
}

main()
