#!/usr/bin/env node
/**
 * import-rea-sang1.mjs — 从 11 镜 REA 报告（out/1）生成中文六段式 MiniMax H3 工作台项目
 * 用法：node tools/import-rea-sang1.mjs
 * 输出：/Users/seven/Documents/AI-Cut/<目录名>/（project.json + assets/ + manifest）
 *
 * 分支：中文原文版（报告里逐镜三段中文提示词原样落盘，不翻译）
 *  - 提示词：中文正文 + 英文六段段头（subject_definitions / summary / retention_analysis /
 *    detailed_description / overall_soundscape / non_diegetic_music）
 *  - 粒度：报告原分镜 11 镜
 *  - 无台词：全片没有人声台词（人声为 TTS 旁白，字幕是导流网址，属包装层）
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// ---- 路径常量 ----
const SRC = '/Users/seven/Documents/rea-video/out/1'
const REPORT_MD = join(SRC, 'report.md')
const CUT_ROOT = process.env.CUT_ROOT || '/Users/seven/Documents/AI-Cut'
const PROJECT_NAME = '街角施暴AI短剧复刻'
const PROJECT_ID = 'p_reasang1'

const NOW = Date.now()
function rid(prefix) {
  const a = Math.random().toString(36).slice(2, 8)
  const b = Math.random().toString(36).slice(2, 6)
  return `${prefix}_${a}_${b}`
}
function slugName(name, id) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').slice(0, 48) + '_' + id
}
const PROJECT_DIR = join(CUT_ROOT, slugName(PROJECT_NAME, PROJECT_ID))

// 中文风格基准（detailed_description 开头）
const STYLE_VIDEO = '写实电影质感，AI 生成短剧影像：照片级质感、非插画非卡通，湿沥青与皮肤的材质真实可信，夜间低光冷灰蓝调、高反差，暗部压实、亮部集中在人脸与肩背，浅景深，背景严重虚化。'
const STYLE_STILL_TAIL = '电影写实风格：自然皮肤纹理，柔和布光，清晰焦点；非插画，无水印，无文字标签。'

// ---- 逐镜表：报告原分镜 11 镜 ----
// subs = 画面内人物（中文名）；cam = cameraMovement；size = 景别；story = 标题/叙事点
// prop = 本镜道具焦点（决定 propsForShot 命中）；sound = 逐镜声景（覆盖音效打点误差）
const SHOTS = [
  { n: 1, subs: ['男性施暴者', '女性受害者'], cam: 'static', size: '中景', prop: '', story: '暴力压制开场，建立受害处境', sound: '湿沥青上身体压实的闷响与衣物摩擦声，远处城市夜间的低频底噪' },
  { n: 2, subs: ['男性施暴者'], cam: 'tilt', size: '极近特写', prop: '', story: '身体特写强化压迫感', sound: '皮肤与镜头移动的细微摩擦声，背景街道低频底噪' },
  { n: 3, subs: ['男性施暴者'], cam: 'tilt', size: '极近特写', prop: '', story: '划像转场带入下一机位', sound: '延续的细微摩擦声，末尾转场的短促空气声' },
  { n: 4, subs: ['男性施暴者', '女性受害者'], cam: 'tilt', size: '中景', prop: '血迹', story: '沾血的手强化事件性质', sound: '双手在皮肤上涂抹的湿黏摩擦声，背景远处行人脚步声' },
  { n: 5, subs: ['男性施暴者', '女性受害者'], cam: 'tilt', size: '紧特写', prop: '血迹', story: '崩坏手部细节制造不适', sound: '手部按压的黏腻闷响，极近景下细微的呼吸声' },
  { n: 6, subs: ['女性受害者'], cam: 'static', size: '特写', prop: '', story: '贴地含泪特写传递无助', sound: '近距离的急促呼吸与发丝擦过湿地面的轻响' },
  { n: 7, subs: ['女性受害者'], cam: 'static', size: '特写', prop: '', story: '捂嘴惊恐反应拉满情绪', sound: '压抑的抽泣与急促呼吸，手指颤抖带起的细微响动' },
  { n: 8, subs: ['女性受害者', '男性施暴者'], cam: 'static', size: '极近特写', prop: '', story: '极近特写强化绝望压迫', sound: '极近景下几乎听不见的呼吸与地面摩擦声' },
  { n: 9, subs: ['男性施暴者', '女性受害者'], cam: 'pan', size: '俯拍全景', prop: '血迹', story: '俯拍全景交代位置关系', sound: '湿沥青上的身体移动声与积水被压开的轻响，远处车流底噪' },
  { n: 10, subs: ['男性施暴者', '女性受害者'], cam: 'push', size: '中近景', prop: '', story: '贴身环抱，冲突升级', sound: '衣物被拉紧的摩擦声，挣扎时的急促呼吸与闷哼' },
  { n: 11, subs: ['女性受害者', '男性施暴者'], cam: 'static', size: '中景', prop: '血迹', story: '回头回望定格收尾', sound: '手掌撑地起身的摩擦声，末尾定格时环境声逐渐稀薄' },
]
const FALLBACK_TIME = {
  1: [0, 3.667], 2: [3.667, 6.134], 3: [6.134, 7.601], 4: [7.601, 12.234], 5: [12.234, 13.168],
  6: [13.168, 15.734], 7: [15.734, 16.968], 8: [16.968, 17.735], 9: [17.735, 25.268],
  10: [25.268, 34.769], 11: [34.769, 35.82],
}
const TRANSITIONS = { 1: ['fade', 0.5], 3: ['fade', 0.2] }

// ---- 解析 report.md：逐镜时间 + 三段中文提示词 + 画面描述 ----
function parseReport() {
  const out = {}
  const lines = readFileSync(REPORT_MD, 'utf8').split(/\r?\n/)
  let cur = null
  const headRe = /<details class="ref"><summary>#(\d+)\s+(\d+):(\d+\.\d+)[–-](\d+):(\d+\.\d+)/
  const promptRe = /^\s*-\s*(首帧生图提示词|图生视频动作提示词|完整视频提示词)：\s*(.+)$/
  const visualRe = /^\s*-\s*画面：\s*(.+)$/
  for (const line of lines) {
    const h = headRe.exec(line)
    if (h) {
      cur = +h[1]
      out[cur] = { start: +h[2] * 60 + +h[3], end: +h[4] * 60 + +h[5] }
      continue
    }
    if (!cur) continue
    const p = promptRe.exec(line)
    if (p) { out[cur][p[1]] = p[2].trim(); continue }
    const v = visualRe.exec(line)
    if (v) { out[cur]._visual = out[cur]._visual || []; out[cur]._visual.push(v[1].trim()) }
  }
  for (const n of Object.keys(out)) {
    const vis = out[n]._visual || []
    vis.sort((a, b) => b.length - a.length)
    out[n].visual = vis[0] || ''
    delete out[n]._visual
  }
  return out
}

// ---- 角色/场景/道具设定稿（中文）----
const SUBJECT_DEF_ZH = {
  A: '一名成年男性，寸头偏黑，赤裸上身，肩背宽阔、肌肉线条明显，下身黑色长裤，手上与胸腹沾满深红色血渍，面部轮廓硬朗、表情凶狠',
  B: '一名成年女性，长发深棕黑且发丝散乱，穿黑色短款上衣与深色短裤，腿部裸露，戴黑色手套与腕饰，眼角含泪',
}
const SUBJECT_LOOK_ZH = {
  A: '成年男性，寸头偏黑，赤裸上身，肩背宽阔、肌肉线条明显，下身黑色长裤，手上与胸腹沾满深红血迹，面部轮廓硬朗、表情凶狠或狞笑',
  B: '成年女性，长发深棕黑且发丝散乱，穿黑色短款上衣与深色短裤，腿部裸露，戴黑色手套与腕饰，眼角含泪，神情惊恐',
}
function subjectSheetZh(id, name) {
  const look = SUBJECT_LOOK_ZH[id]
  if (!look) return undefined
  return [
    `【16:9】「${name || id}」角色设定图，从左到右两部分，纯白无缝背景（#FFFFFF），无道具、无场景、无文字。`,
    '左半幅——面部特写：正面平视，占画面左半幅约一半宽度，头部与肩部放大，对焦眼睛与睫毛，五官锐利清晰，皮肤纹理与毛孔可见，绝无虚化或景深模糊。',
    '右半幅——全身三视图：全身正面、全身侧面、全身背面三格并排，共占右半幅，中性站姿。',
    `身份：${look}。`,
    '所有视图必须是同一人：面部、发型、服装、体态、配色完全一致；脸格与三视图的脸是同一张脸。',
    `写实电影质感，自然皮肤纹理，柔和棚拍光。${STYLE_STILL_TAIL}`,
  ].join('\n')
}
const SCENE_PLATE_ZH = {
  S1: {
    name: 'S1',
    loc: '夜里的城市街道斑马线，湿沥青路面反着冷灰光，横道线清晰，背景是虚化的城市建筑与行人剪影',
    anchor: '湿沥青上的斑马线横道线与积水反光',
    light: '夜间低光的冷灰蓝环境光，暗部压实、亮部集中在人脸与肩背',
    desc: '夜里的城市街道斑马线，湿沥青反冷灰光，横道线清晰，背景虚化的城市建筑与行人剪影，整体低饱和冷灰蓝调',
    aZh: '湿沥青上的斑马线横道线与积水反光',
    lZh: '夜间低光的冷灰蓝环境光',
    subj: '夜里的城市街道斑马线',
  },
}
function scenePlateZh(k) {
  const f = SCENE_PLATE_ZH[k]
  if (!f) return undefined
  return [
    `[16:9] "${f.name}" 场景参考板，四格并排。风格：电影写实，干净的取景设计稿。`,
    `地点：${f.loc}。`,
    '严格四格，从左到右、从上到下：',
    '1. 地点全景（可辨认的同一处街道路面）',
    `2. 主锚物件特写：${f.anchor}`,
    '3. 人物将要躺卧与跪伏的地面／站位区域',
    `4. 光源或次级锚点：${f.light}`,
    '',
    '这是场景锚定板，不是最终画面：四格必须是同一地点、同一时间、同一材质。',
    '画面中绝对不要出现人物：不要人、脸、手、剪影、人形、路人、玻璃中的人影。',
    '只画建筑、结构、地面、门窗与主锚物件和光。',
    '四格永不合并成一张宽幅风景。',
    STYLE_STILL_TAIL,
  ].join('\n')
}
const PROP_SHEET_ZH = {
  '血迹': '道具设定图：一摊深红色的血迹，边缘不规则、带有湿润的反光与拖抹纹理，铺在深灰沥青表面上，纯白背景上单独展示，正面俯视视角。',
}
function propSheetZh(name) {
  const core = PROP_SHEET_ZH[name]
  if (!core) return undefined
  return `${core} 仅道具，无人物，无场景。${STYLE_STILL_TAIL}`
}

// ---- 工作台参考图打包模拟器（与 consistency.ts 纯函数逐字对齐）----
// 视频 packed = [keyframe, ...chars, ...props, scene]；静帧(remake) = [charOne, scene]。
const wfUniq = a => { const o = []; for (const x of a) if (x && !o.includes(x)) o.push(x); return o }
const wfKeys = s => wfUniq([s.id, s.name, s.role].map(x => String(x ?? '').trim()).filter(x => x.length >= 2))
const wfMatch = (token, S) => { const k = String(token ?? '').trim(); if (!k) return; const lo = k.toLowerCase(); return S.find(s => wfKeys(s).some(x => x === k || x.toLowerCase() === lo)) }
const wfInfer = (text, S) => { const t = String(text || ''); if (!t.trim()) return []; return S.filter(s => wfKeys(s).some(k => t.includes(k))) }
const wfCastText = s => [s.title, s.visualPrompt, s.videoPrompt, s.voiceover, s.blocking].map(x => String(x ?? '')).join('\n')
const wfBoundIds = (s, S) => wfUniq([...(s.subjectIds || []).map(t => wfMatch(String(t), S)?.id).filter(Boolean), ...wfInfer(wfCastText(s), S).map(x => x.id)])
const wfPropText = s => [s.title, s.visualPrompt, s.videoPrompt, s.propFocus, s.blocking, s.purpose].map(x => String(x ?? '')).join('\n')
const wfPropsForShot = (s, P) => (P || []).filter(p => p.name && wfPropText(s).includes(p.name))
const wfSceneFor = (s, scenes) => { const all = scenes || []; if (!all.length) return; const b = s.sceneId ? all.find(x => x.id === s.sceneId) : undefined; return b || all.find(x => wfCastText(s).includes(x.name)) || all[0] }
const NAME2KEY = { '男性施暴者': 'A', '女性受害者': 'B' }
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

// ---- 中文六段式视频提示词（按工作台 packed 真实顺序编号）----
function h3VideoPrompt(fullZh, motionZh, sound, slots) {
  const defs = []
  const retents = []
  let cNo = 0
  ;(slots || []).forEach((slot, i) => {
    const pic = i + 1
    if (slot.kind === 'keyframe') {
      defs.push(`<Picture ${pic}> 是本镜关键帧：只作动作先后与构图参考，禁止把画面、边框或多个画面画进成片。`)
      retents.push(`<Picture ${pic}>（关键帧）：仅参考动作顺序与构图，成片始终是同一个连续镜头。`)
    } else if (slot.kind === 'character') {
      cNo += 1
      const desc = SUBJECT_DEF_ZH[slot.key] || '参考角色'
      defs.push(`<Picture ${pic}> 是 <Subject ${cNo}>（${slot.name}）的多视角角色设定图，含正面、侧面、背面三视图。`)
      defs.push(`<Subject ${cNo}> 是${desc}，见 <Picture ${pic}>。锁定面部、发型、体态、年龄与服装；仅作身份参照，不作为首帧画面。`)
      retents.push(`<Picture ${pic}>（多视角角色设定图）：fully_preserved —— <Subject ${cNo}> 的身份特征参照。`)
      retents.push(`<Subject ${cNo}>（出现在 [Shot 1]）：fully_preserved —— 面部、发型、体态、年龄与服装取自 <Picture ${pic}>。`)
    } else if (slot.kind === 'prop') {
      defs.push(`<Picture ${pic}> 是关键道具「${slot.name}」的多角度图，锁定形状、材质与颜色；仅作道具参照，不作为首帧画面。`)
      retents.push(`<Picture ${pic}>（关键道具）：fully_preserved —— 道具形状、材质与颜色参照。`)
    } else if (slot.kind === 'scene') {
      defs.push(`<Picture ${pic}> 是场景板「${slot.name}」，锁定空间、材质与光线；全片使用同一个统一场景。`)
      retents.push(`<Picture ${pic}>（场景板）：fully_preserved —— 空间、材质、天气与光线参照。`)
    }
  })
  const charSlots = (slots || []).filter(x => x.kind === 'character')
  const who = charSlots.map((_, i) => `<Subject ${i + 1}>`).join('与')
  const scSlot = (slots || []).find(x => x.kind === 'scene')
  const where = scSlot ? `场景「${scSlot.name}」` : '参考场景'
  const ofWhat = who ? `${who}在${where}` : where
  let body = String(fullZh || '').trim()
  const motion = String(motionZh || '').trim()
  if (motion && !body.includes(motion.slice(0, 12))) body += ` ${motion}`
  const nShots = (body.match(/\[Shot \d+\]/g) || []).length || 1
  const shotSpan = nShots > 1 ? `一段 [Shot 1]–[Shot ${nShots}] 连续镜头` : '一个连续的 [Shot 1] 镜头'
  return [
    'subject_definitions:',
    defs.join('\n'),
    '',
    'summary:',
    `[参考图生成] 目标视频是${shotSpan}，主体是${ofWhat}。关键帧仅锁动作顺序与构图，角色设定图仅锁身份，场景板仅锁空间与光线。`,
    '',
    'retention_analysis:',
    retents.join('\n'),
    '',
    'detailed_description:',
    STYLE_VIDEO,
    body.includes('[Shot 1]') ? body : `[Shot 1] ${body}`,
    '',
    `overall_soundscape: ${String(sound || '仅画面内动作的自然声。').trim()}`,
    'non_diegetic_music: N/A',
  ].join('\n')
}

// ---- 静帧锚定句（remake 分支静帧只提交 charOne + 场景）----
function refAnchoringZh(stillSlots) {
  const slots = stillSlots || []
  if (!slots.length) return ''
  const parts = []
  slots.forEach((slot, i) => {
    const p = `<Picture ${i + 1}>`
    if (slot.kind === 'character') parts.push(`${p}（多视角角色设定图，仅作身份与服装参照，不作为首帧画面）`)
    else if (slot.kind === 'scene') parts.push(`${p}（场景板，锁定空间、材质与光线方向）`)
    else parts.push(`${p}（关键道具图，锁定形状、材质与颜色）`)
  })
  return ` 画面参考锁定：${parts.join('、')}。`
}

// ---- 主体/场景/道具 ----
function buildSubjects(cast) {
  return (cast.characters || []).map((c) => ({
    id: rid('sub'), name: c.name || c.id, kind: 'person',
    description: `${c.look || ''}。角色功能：${c.role || ''}。出场分镜：第 ${(c.shots || []).join('、')} 镜`,
    role: c.role || '', fromReference: true,
    voicePrompt: undefined, sheetPrompt: subjectSheetZh(c.id, c.name), __key: c.id,
  }))
}
function buildScenes(cast) {
  return (cast.scenes || []).map((sc) => {
    const f = SCENE_PLATE_ZH[sc.id] || {}
    return {
      id: rid('scn'), name: sc.id,
      description: `${sc.where || ''}；${sc.when || ''}；${sc.look || ''}`,
      mainAnchor: f.aZh || sc.look || '', lighting: f.lZh || sc.when || '',
      platePrompt: scenePlateZh(sc.id),
      __shots: sc.shots || [],
    }
  })
}
function buildProps(cast) {
  return (cast.props || [])
    .filter((p) => !/水印|logo|hddj|黄豆|角标/i.test(p.name))
    .map((p) => ({ id: rid('prop'), name: p.name, description: p.note || '', sheetPrompt: propSheetZh(p.name) }))
}

// ---- 分镜 ----
function buildShots(bd, cast, subjects, scenes, props, meta) {
  const out = SHOTS.map((s) => {
    const n1 = s.n
    const m = meta[n1] || {}
    const start = typeof m.start === 'number' ? m.start : FALLBACK_TIME[n1][0]
    const end = typeof m.end === 'number' ? m.end : FALLBACK_TIME[n1][1]
    const rep = ((bd.shots[n1 - 1] || {}).review || {}).replication || {}
    const firstZh = m['首帧生图提示词'] || rep.image_prompt || ''
    const motionZh = m['图生视频动作提示词'] || rep.motion_prompt || ''
    const fullZh = m['完整视频提示词'] || rep.video_prompt || firstZh
    const perf = ((bd.shots[n1 - 1] || {}).review || {}).performance || {}
    const boundSubs = subjects.filter(sub => s.subs.includes(sub.name)).map(sub => sub.id)
    const visualZh = m.visual || ((bd.shots[n1 - 1] || {}).review || {}).description || s.story
    const sceneReal = scenes.find(x => x.name === 'S1')
    const stub = {
      subjectIds: boundSubs, voiceover: '', title: s.story,
      visualPrompt: visualZh, videoPrompt: '', blocking: undefined,
      propFocus: s.prop || undefined, purpose: s.story,
      sceneId: sceneReal ? sceneReal.id : undefined, imageAssetId: 'pending',
    }
    const slots = wfPackedSlots(stub, subjects, scenes, props)
    const imagePrompt = firstZh + refAnchoringZh(slots.still)
    return {
      id: rid('shot'), index: n1 - 1, title: s.story,
      visualPrompt: visualZh,
      imagePrompt,
      videoPrompt: h3VideoPrompt(fullZh, motionZh, s.sound, slots.video),
      audioDescription: [perf.emotion && `情绪：${perf.emotion}`, s.sound].filter(Boolean).join('；'),
      voiceover: '',
      duration: +(end - start).toFixed(3),
      cameraMovement: s.cam, shotSize: s.size, purpose: s.story,
      subjectIds: boundSubs, sceneId: sceneReal ? sceneReal.id : undefined,
      propFocus: s.prop || undefined,
      notes: `素材来源：原片第 ${n1} 镜\n原始时间：${start}–${end}s\n制作方式：AI 生成视频复刻（报告逐镜取证结论）\n提示词：中文原文六段式，报告三段中文提示词原样落盘`,
      status: 'draft', audioMode: 'none', h3GenMode: 'reference',
      imageHistoryIds: [], videoHistoryIds: [], audioHistoryIds: [],
      sourceChinesePrompts: { first: firstZh, motion: motionZh, full: fullZh },
      _start: start, _end: end, _slots: slots,
    }
  })
  for (const s of out) if (!s.startFramePrompt) s.startFramePrompt = s.imagePrompt
  validatePictureRefs(out)
  return out
}

// ---- 铁律校验：<Picture N> 数量必须与提交参考图顺序一致 ----
function validatePictureRefs(shots) {
  const problems = []
  for (const s of shots) {
    const videoSlots = (s._slots || {}).video || []
    const vpics = [...new Set((String(s.videoPrompt || '').split('summary:')[0].match(/<Picture \d+>/g) || []))]
    const vExpected = Array.from({ length: videoSlots.length }, (_, i) => `<Picture ${i + 1}>`)
    if (vpics.length !== vExpected.length || vpics.some((p, i) => p !== vExpected[i])) {
      problems.push(`镜${s.index + 1} 视频: 期望 ${vExpected.length} 张 vs 引用 [${vpics.join(',') || '无'}]`)
    }
    const stillSlots = (s._slots || {}).still || []
    const spent = [...new Set((String(s.imagePrompt || '').match(/<Picture \d+>/g) || []))]
    const sExpected = Array.from({ length: stillSlots.length }, (_, i) => `<Picture ${i + 1}>`)
    if (spent.length !== sExpected.length || spent.some((p, i) => p !== sExpected[i])) {
      problems.push(`镜${s.index + 1} 静帧: 期望 ${sExpected.length} 张 vs 引用 [${spent.join(',') || '无'}]`)
    }
  }
  if (problems.length) throw new Error('Picture↔参考图对应校验失败:\n' + problems.join('\n'))
}

// ---- 素材清单 ----
const MIME = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', wav: 'audio/wav' }
const KIND_FOLDER = { image: 'images', video: 'videos', audio: 'audio' }
const SFX_DUR = { 1: 1.21, 2: 1.5, 3: 0.65, 4: 1.33 }
const SFX_COUNT = 4
const STEMS = ['effects', 'music', 'original', 'vocals']
const TOTAL_DUR = 35.82
function buildAssets() {
  const out = []
  const add = (kind, ext, filename, srcFile, extra) => {
    if (!existsSync(srcFile)) { console.warn(' WARN 缺素材，跳过：', srcFile); return }
    const id = rid(kind)
    const asset = {
      id, kind, mimeType: MIME[ext] || 'application/octet-stream', filename,
      size: statSync(srcFile).size, createdAt: NOW, source: 'extracted',
      projectId: PROJECT_ID, fileRelPath: `assets/${KIND_FOLDER[kind]}/${id}.${ext}`, ...extra,
    }
    out.push({ asset, srcFile, ext, id })
  }
  for (const s of SHOTS) {
    const p = String(s.n).padStart(3, '0')
    add('image', 'jpg', `frame_first_${p}`, join(SRC, 'shots', `shot_${p}_first.jpg`), { width: 480, height: 270 })
    add('image', 'jpg', `frame_last_${p}`, join(SRC, 'shots', `shot_${p}_last.jpg`), { width: 480, height: 270 })
    add('image', 'jpg', `frame_mid_${p}`, join(SRC, 'clips', `mid_${p}.jpg`), { width: 480, height: 270 })
    add('video', 'mp4', `clip_${p}`, join(SRC, 'clips', `shot_${p}.mp4`), {
      width: 480, height: 270, duration: +(FALLBACK_TIME[s.n][1] - FALLBACK_TIME[s.n][0]).toFixed(3), fps: 30, hasAudio: true,
    })
  }
  for (let n = 1; n <= SFX_COUNT; n++) {
    const nn = String(n).padStart(2, '0')
    add('audio', 'wav', `sfx_${nn}`, join(SRC, 'sfx', `sfx_${nn}.wav`), { duration: SFX_DUR[n] })
  }
  for (const s of STEMS) add('audio', 'wav', `stem_${s}`, join(SRC, 'stems', `${s}.wav`), { duration: TOTAL_DUR })
  add('video', 'mp4', 'whole_480p', join(SRC, 'clips', 'whole_480p.mp4'), { width: 480, height: 270, duration: TOTAL_DUR, fps: 30, hasAudio: true })
  return out
}

// ---- 占位参考图（锁住 <Picture N> 槽位；用户出图后重跑会按 name 恢复绑定）----
const PLACEHOLDER_SRC = join(SRC, 'shots', 'shot_001_first.jpg')
function makePlaceholderAssets(subjects, scenes, props) {
  const out = []
  const add = (target, field, label) => {
    const id = rid('image')
    const asset = {
      id, kind: 'image', mimeType: 'image/jpeg', filename: `placeholder_${label}`,
      size: statSync(PLACEHOLDER_SRC).size, createdAt: NOW, source: 'extracted',
      projectId: PROJECT_ID, fileRelPath: `assets/images/${id}.jpg`,
      width: 480, height: 270, placeholder: true,
    }
    target[field] = id
    out.push({ asset, srcFile: PLACEHOLDER_SRC, ext: 'jpg', id })
  }
  subjects.forEach((s, i) => add(s, 'designSheetAssetId', `sub_${i + 1}`))
  scenes.forEach((s, i) => add(s, 'plateAssetId', `scene_${i + 1}`))
  props.forEach((p, i) => add(p, 'designSheetAssetId', `prop_${i + 1}`))
  return out
}

function buildSettings() {
  return {
    aspectRatio: '16:9', width: 1920, height: 1080, fps: 30, defaultShotDuration: 3.3,
    captionStyle: { fontFamily: 'Noto Sans CJK SC', fontSizeRatio: 0.03, color: '#ffffff', strokeColor: '#000000', strokeWidth: 3, bgColor: '#000000', bgOpacity: 0.4, position: 'bottom', bold: true },
    defaultTransition: 'none', bgmVolume: 0.22, originalVolume: 0.55, keepAmbientAudio: true,
    captionBg: false, burnCaptions: true, defaultVideoResolution: '1080p',
    captionHighlight: false, captionHighlightColor: '#ffd84d', captionHighlightScale: 1.2, ttsVoice: 'longanhuan_v3.6',
  }
}
function buildScript(cast, story) {
  return {
    id: rid('script'), topic: PROJECT_NAME,
    content: `${story.summary || ''}\n\nHook：${story.hook || ''}`,
    keywords: ['AI短剧', '写实', 'H3 remake', '施暴题材'], style: '写实电影质感，冷灰蓝调',
    aspectRatio: '16:9', shotDuration: 3.3, createdAt: NOW,
  }
}
function buildTimeline(shots) {
  let t = 0
  const clips = shots.map((s) => {
    const tr = TRANSITIONS[s.index + 1] || []
    const clip = {
      id: rid('clip'), shotId: s.id, startTime: +t.toFixed(3), duration: s.duration,
      sourceIn: 0, transitionIn: tr[0] || 'none', transitionDuration: tr[1] || 0,
      speed: 1, volume: 1, enabled: true,
    }
    t += s.duration
    return clip
  })
  return { clips, audio: [] }
}
function buildAgentState() {
  const msg = 'Imported from REA report (out/1, 11 shots, AI-generated short drama): 中文原文六段式 MiniMax H3 提示词，无台词（人声为 TTS 旁白，字幕为导流网址属包装层），16:9 1920x1080 30fps。'
  return { autonomy: 'gated', messages: [{ id: rid('msg'), role: 'system', content: msg, createdAt: NOW }], tasks: [], callBudget: 11 }
}

function buildAll(bd, cast, story, meta) {
  const subjects = buildSubjects(cast)
  const scenes = buildScenes(cast)
  const props = buildProps(cast)
  const shots = buildShots(bd, cast, subjects, scenes, props, meta)
  let assets = buildAssets()
  assets = assets.concat(makePlaceholderAssets(subjects, scenes, props))
  const script = buildScript(cast, story)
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
    if (a.asset.filename.startsWith('clip_') || (a.asset.kind === 'video' && !m)) bucket.video = a.id
  }
  for (const s of shots) {
    const b = byShot[s.index + 1] || {}
    s.firstFrameAssetId = b.first
    s.lastFrameAssetId = b.last
    s.imageAssetId = b.mid || b.first
    s.videoAssetId = b.video
    delete s._start; delete s._end; delete s._slots
  }
  for (const s of shots) if ((s.videoPrompt || '').trim()) s.compiledVideoPrompt = s.videoPrompt
  const bgmAsset = assets.find(a => a.asset.filename === 'stem_music')
  const project = {
    id: PROJECT_ID, name: PROJECT_NAME, script, chapters: [], selectedChapterIds: [], productionChapterIds: [],
    shots, subjects: subjects.map(({ __key, ...rest }) => rest), props,
    scenes: scenes.map(({ __shots, ...rest }) => rest), timeline: timeline.clips,
    settings: buildSettings(), bgmAssetId: bgmAsset?.id,
    bgmClip: bgmAsset ? { assetId: bgmAsset.id, startTime: 0, sourceIn: 0, duration: TOTAL_DUR, volume: 0.22 } : undefined,
    pipelineMode: 'remake', sourceVideoAssetId: byShot._whole?.video,
    canvas: { nodes: [], edges: [], groups: [], viewport: { x: 0, y: 0, zoom: 0.85 } },
    agentState: buildAgentState(), createdAt: NOW, updatedAt: NOW, folderPath: PROJECT_DIR,
  }
  return { project, assets }
}

function writeProject(r) {
  for (const sub of ['', 'assets/images', 'assets/videos', 'assets/audio']) mkdirSync(join(PROJECT_DIR, sub), { recursive: true })
  const manifest = []
  for (const a of r.assets) {
    if (a.srcFile) copyFileSync(a.srcFile, join(PROJECT_DIR, a.asset.fileRelPath))
    manifest.push(a.asset)
  }
  writeFileSync(join(PROJECT_DIR, 'assets', 'manifest.json'), JSON.stringify(manifest, null, 2))
  writeFileSync(join(PROJECT_DIR, 'project.json'), JSON.stringify(r.project, null, 2))
}

function main() {
  const bd = JSON.parse(readFileSync(join(SRC, 'breakdown.json'), 'utf8'))
  const cast = bd.review_cast || { characters: [], scenes: [], props: [] }
  const story = bd.review_story || {}
  const meta = existsSync(REPORT_MD) ? parseReport() : {}
  const missing = SHOTS.filter(s => !(meta[s.n] || {})['首帧生图提示词']).map(s => s.n)
  if (missing.length) console.warn(' WARN 未解析到首帧提示词的镜号（回退 breakdown）：', missing.join(','))
  if (process.env.REBUILD === '1' && existsSync(PROJECT_DIR)) rmSync(PROJECT_DIR, { recursive: true, force: true })
  const r = buildAll(bd, cast, story, meta)
  writeProject(r)
  console.log('OK 项目目录 =', PROJECT_DIR)
  console.log('   分镜', r.project.shots.length, '| 主体', r.project.subjects.length, '| 场景', r.project.scenes.length,
    '| 道具', r.project.props.length, '| 时间线', r.project.timeline.length, '| 素材', r.assets.length)
  console.log('   中文六段式提示词', r.project.shots.filter(s => (s.compiledVideoPrompt || '').includes('subject_definitions:')).length, '镜',
    '| 中文原稿留存', r.project.shots.filter(s => (s.sourceChinesePrompts?.first || '').trim()).length, '镜',
    '| 台词镜 0（人声旁白属包装层）')
}
main()
