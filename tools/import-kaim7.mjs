#!/usr/bin/env node
/**
 * import-kaim7.mjs — 从《拉库恩街 7 号 · 单场》剧本直接生成中文六段式 MiniMax H3 工作台项目
 * 用法：node tools/import-kaim7.mjs
 * 输出：/Users/seven/Documents/AI-Cut/拉库恩街7号_p_reakaim7/（project.json + assets/ + manifest.json）
 *
 * 分支：剧本直生（无 REA 报告源）
 *  - 7 镜硬编码剧本内容，镜头提示词/动作/对白全部落盘
 *  - 视频提示词：中文正文 + 英文六段段头（subject_definitions / summary / retention_analysis /
 *    detailed_description / overall_soundscape / non_diegetic_music）
 *  - 对白走 H3 内生：detailed_description 内 <d>[Chinese] 台词</d>，voiceover 带「名字：台词」前缀
 *  - pipelineMode = remake：静帧只提交 charOne + scene，视频提交 [keyframe, chars, props, scene]
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// ---- 路径常量 ----
const CUT_ROOT = process.env.CUT_ROOT || '/Users/seven/Documents/AI-Cut'
const PROJECT_NAME = '拉库恩街7号'
const PROJECT_ID = 'p_reakaim7'
const PLACEHOLDER_SRC = '/Users/seven/Documents/AI-Cut/丧尸危机H3参考版_p_reacnh3a/assets/images/image_07xnk4_1ytd.jpg'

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

// 中文风格基准
const STYLE_VIDEO = '写实电影质感，AI 生成成人短剧影像：照片级质感、非插画非卡通，湿沥青、雨幕与皮肤的真实材质，夜间低光冷灰蓝配红色应急频闪，高反差，暗部压实、亮部集中在人脸与肩背，浅景深，背景严重虚化，35mm 电影颗粒。'
const STYLE_STILL_TAIL = '电影写实风格：自然皮肤纹理，柔和布光，清晰焦点；非插画，无水印，无文字标签。'

// ---- 角色 ----
const SUBJECTS = [
  {
    key: 'A', name: '凯恩',
    role: '感染初期的男性警察，主角之一，全程清醒有对白',
    def: '一名 32 岁成年男性警察，短寸黑发，面部轮廓硬朗、下颌有渗血伤口，肩背宽阔肌肉结实；战术背心被撕开，上身白衬衫被血与雨浸透贴在身上，左侧锁骨下有一道咬伤，暗紫色网状血管从锁骨爬向颈部、皮下青筋鼓胀；瞳孔能对焦，眼神清醒锐利，呼吸急促，下身深色警用长裤',
    voice: '低哑带喘的中年男声，爆发力强，情绪压着不放，尾音常被喘息截断',
  },
  {
    key: 'B', name: '艾琳',
    role: 'RPD 通讯官，主角之一，全程清醒主动',
    def: '一名 27 岁成年女性幸存者兼 RPD 通讯官，深棕色长发散乱贴在脸侧，身形偏瘦但有力量感；浅色衬衫与深色长裤被雨淋透，掌心有抓伤但未感染；五官清秀，眼神清醒主动，表情从惊到不退让',
    voice: '清亮略带沙的女声，呼吸急促时句子会断，呼吸声贴近麦克风',
  },
]
const NAME2KEY = { 凯恩: 'A', 艾琳: 'B' }
const SUBJECT_DEF_ZH = Object.fromEntries(SUBJECTS.map(s => [s.key, s.def]))
const SUBJECT_LOOK_ZH = Object.fromEntries(SUBJECTS.map(s => [s.key, s.def]))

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

// ---- 场景 ----
const SCENE = {
  name: 'S1',
  loc: 'Raccoon City 拉库恩街 7 号门牌下的夜街，暴风雨后的积水路面，对街是碎了灯箱的药店，翻倒的救护车斜停在路侧，一根倒塌电线杆横在路中央',
  anchor: '积水路面上的药店红色应急灯倒影与翻倒救护车的侧门',
  light: '红色应急频闪为主光，冷蓝月光与远处警灯为辅光，整体高反差',
  desc: '暴风雨后的美国中西部废弃城市夜街，湿沥青积水映着药店残骸的红色应急频闪，翻倒的救护车冷白内灯半亮，倒塌电线杆横在路中央，低饱和青灰蓝调配血红光',
}
function scenePlateZh() {
  return [
    `[16:9] "${SCENE.name}" 场景参考板，四格并排。风格：电影写实，干净的取景设计稿。`,
    `地点：${SCENE.loc}。`,
    '严格四格，从左到右、从上到下：',
    '1. 地点全景（可辨认的同一处街道路面）',
    `2. 主锚物件特写：${SCENE.anchor}`,
    '3. 人物将要站立与倒下的地面／站位区域',
    `4. 光源或次级锚点：${SCENE.light}`,
    '',
    '这是场景锚定板，不是最终画面：四格必须是同一地点、同一时间、同一材质。',
    '画面中绝对不要出现人物：不要人、脸、手、剪影、人形、路人、玻璃中的人影。',
    '只画建筑、结构、地面、门窗与主锚物件和光。',
    '四格永不合并成一张宽幅风景。',
    STYLE_STILL_TAIL,
  ].join('\n')
}

// ---- 道具 ----
const PROPS = [
  {
    name: '救护车',
    desc: '侧门敞开、冷白内灯半亮的白色救护车，车身溅满泥污与血迹，斜停在积水街边',
    sheet: '道具设定图：一辆白色旧款救护车，侧后门敞开露出担架与冷白内灯，车身溅满泥污与血迹，前挡风玻璃有裂纹，斜停在湿沥青上，纯白背景单独展示，三分之四视角。',
  },
]
function propSheetZh(name) {
  const p = PROPS.find(x => x.name === name)
  if (!p) return undefined
  return `${p.sheet} 仅道具，无人物，无场景。${STYLE_STILL_TAIL}`
}

// ---- 逐镜表（7 镜）----
// size=景别 cam=运镜 dur=时长
// visual=静帧画面词(中文) motion=运镜/动作词(中文) sound=声景
// lines=[[说话人, 台词]]（H3 内生对白）
const SHOTS = [
  {
    n: 1, title: '撞门开场', size: '中景', cam: 'push', dur: 10,
    visual: '雨夜街口，药店残骸的红色应急频闪打在翻倒救护车的湿漆面上；凯恩从雨里撞开药店侧门，战术背心被自己撕开一半，血雨浸透的白衬衫贴在身上，左锁骨到胸口是暗紫色网状血管；艾琳倒退半步，手里对讲机掉在积水里；地面有水花与飞溅的雨',
    motion: '镜头从雨幕中的门缝缓慢推近到两人之间，凯恩一步跨进画面抓住她的头发把她扯向自己，摄影机带轻微手持抖动，红光频闪一遍遍扫过两个人的脸',
    sound: '暴雨砸在金属车身上的密集敲击声，远处感染者的低吼与警笛残响，急促的喘息',
    lines: [['凯恩', '我还认得你。']],
  },
  {
    n: 2, title: '衣物分离', size: '中近景', cam: 'tilt', dur: 10,
    visual: '艾琳被顶在翻倒救护车的湿冷侧门上，衬衫被从下摆一路扯上去盖住脸，大片裸露的乳房在雨里发亮、被红光照出轮廓，乳尖挺立；凯恩低头咬住她的右乳又换到左侧，粗糙手掌从腰侧滑到她腿间，隔着湿透的裤子压上阴阜，指缝渗出水；她的腿被分开，阴唇张开、缝隙里拉出水丝',
    motion: '镜头从两人贴合的腰线缓慢上摇到胸口与面部，凯恩上身反复下压，摄影机跟动手部动作轻微上下晃动，雨滴打在裸露皮肤上形成滚动水珠',
    sound: '湿布撕裂声，肉体摩擦与吮吸声，雨水打铁皮的闷响，两人急促的喘息',
    lines: [['艾琳', '你的手……在变凉。'], ['凯恩', '所以趁现在。']],
  },
  {
    n: 3, title: '进入', size: '近景', cam: 'push', dur: 10,
    visual: '过肩近景，凯恩的胸背占据前景，暗紫血管从锁骨咬伤蔓延到颈部，粗硬涨红的性器抵在艾琳腿间，龟头蹭开她湿透的阴唇把水抹开；艾琳一条腿被架上他的肩，臀被扣住整个人被抬起；红光频闪，汗与雨混在皮肤上',
    motion: '镜头从两人交叠的轮廓缓慢推近到结合处，凯恩把她抬高后一次顶到底，她的身体在金属车身上被顶得上下滑动，摄影机随撞击产生短促的手持震动',
    sound: '金属车身被撞击的闷响，肉体击打声，抽插带出的黏腻水声，她被顶出的短促尖叫',
    lines: [['艾琳', '啊——！'], ['凯恩', '看着我。']],
  },
  {
    n: 4, title: '节奏加快', size: '全景', cam: 'orbit', dur: 10,
    visual: '低机位仰拍地面积水，两个人纠缠在翻倒的救护车侧面；节奏由慢变快，她的乳房随每一次撞击上下甩动，积水被震得到处飞溅，凯恩一手伸到前面两指插入她被操开的穴里抠弄、另一手压住她的阴蒂；随后他把她翻过来摁在救护车挡风玻璃上从后面进入；远处街角有感染者聚拢但没有一只冲进红光',
    motion: '低机位环绕两人半圈再压回地面高度，节奏先慢后猛地加快，她被翻面时摄影机快速横移甩到挡风玻璃前，从背面视角看他的胯部持续撞击',
    sound: '连续肉体击打声，水花四溅声，远处感染者的低吼靠近又停下，她断句的喘息与尖叫',
    lines: [['艾琳', '不、不行了——它们在外面听——'], ['凯恩', '别管它们。']],
  },
  {
    n: 5, title: '高潮前', size: '特写', cam: 'push', dur: 10,
    visual: '艾琳的脸贴在破裂的湿玻璃上，呵气在玻璃上化开，玻璃里映出凯恩带紫血的下颌；她眼睛睁大失焦、嘴微张，肩背全是咬出来的红痕；他的手从她腰上滑到前面揉住肿胀的阴蒂用力搓；红光频闪扫过玻璃上的雨珠',
    motion: '镜头极缓慢地推近到她的眼睛，玻璃倒影里的凯恩一下下逼近，摄影机几乎静止，只有雨水在玻璃上不断流下',
    sound: '极近的呼吸与吞咽声，指腹摩擦皮肤的黏腻声，远处低吼变得模糊',
    lines: [['凯恩', '艾琳。'], ['艾琳', '嗯——'], ['凯恩', '你现在停得下来。'], ['艾琳', '停不下来。快点。']],
  },
  {
    n: 6, title: '到达', size: '全景', cam: 'pull', dur: 10,
    visual: '大仰角全景，她整个人绷成一条弧线，脚趾在积水里抓出一道水痕；凯恩从后面抵到最深处把她按死在车身上，低吼卡在喉咙里，身体僵住；白浊顺着大腿淌进雨水里和血混在一起；两人一起滑坐进积水，水面炸开一圈涟漪',
    motion: '镜头从两人结合处快速拉远到全景，把飞溅的水花和红光频闪一起框进画面，最后随着两人滑倒轻微下坠定格在水洼里',
    sound: '金属车身的闷响，水花炸开的哗声，两声短促的尖叫后归于雨声',
    lines: [['艾琳', '啊——！']],
  },
  {
    n: 7, title: '雨里收束', size: '中景', cam: 'static', dur: 10,
    visual: '两人疲惫地并肩坐在积水里，雨继续下，艾琳裸露的肩上腾起白汽，胸口皮肤全是红痕；凯恩左手覆在她小腹上，左肩被扩散的暗紫血管覆盖；他握住她的手腕，拇指按在那道旧疤上；红光扫过空荡街口、翻倒的救护车和两个贴在一起的身体，然后切黑',
    motion: '固定机位不动，红光缓慢频闪扫过画面，雨丝在光里被照亮，最后一次红光扫过两人相贴的身体后画面缓缓切黑',
    sound: '雨声与远处逐渐逼近的感染者低吼，短促的呼吸逐渐平复',
    lines: [['凯恩', '再过三个小时我就不认得你了。'], ['艾琳', '那就还有三个小时。']],
  },
]
const TRANSITIONS = { 1: ['fade', 0.4], 6: ['fade', 0.6] }

// ---- 工作台参考图打包模拟器（与 consistency.ts 逐字对齐）----
const wfUniq = a => { const o = []; for (const x of a) if (x && !o.includes(x)) o.push(x); return o }
const wfKeys = s => wfUniq([s.id, s.name, s.role].map(x => String(x ?? '').trim()).filter(x => x.length >= 2))
const wfMatch = (token, S) => { const k = String(token ?? '').trim(); if (!k) return; const lo = k.toLowerCase(); return S.find(s => wfKeys(s).some(x => x === k || x.toLowerCase() === lo)) }
const wfInfer = (text, S) => { const t = String(text || ''); if (!t.trim()) return []; return S.filter(s => wfKeys(s).some(k => t.includes(k))) }
const wfCastText = s => [s.title, s.visualPrompt, s.videoPrompt, s.voiceover, s.blocking].map(x => String(x ?? '')).join('\n')
const wfBoundIds = (s, S) => wfUniq([...(s.subjectIds || []).map(t => wfMatch(String(t), S)?.id).filter(Boolean), ...wfInfer(wfCastText(s), S).map(x => x.id)])
const wfPropText = s => [s.title, s.visualPrompt, s.videoPrompt, s.propFocus, s.blocking, s.purpose].map(x => String(x ?? '')).join('\n')
const wfPropsForShot = (s, P) => (P || []).filter(p => p.name && wfPropText(s).includes(p.name))
const wfSceneFor = (s, scenes) => { const all = scenes || []; if (!all.length) return; const b = s.sceneId ? all.find(x => x.id === s.sceneId) : undefined; return b || all.find(x => wfCastText(s).includes(x.name)) || all[0] }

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

// ---- 中文六段式视频提示词 ----
function h3VideoPrompt(shot, slots, subjectById) {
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
      const sub = subjectById.get(slot.name)
      defs.push(`<Picture ${pic}> 是 <Subject ${cNo}>（${slot.name}）的多视角角色设定图，含正面、侧面、背面三视图。`)
      defs.push(`<Subject ${cNo}> 是${sub?.description || '参考角色'}，见 <Picture ${pic}>。锁定面部、发型、体态、年龄与服装；仅作身份参照，不作为首帧画面。`)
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
  // 对白按说话人分行：台词正文进 <d>，说话人名留在标签外，避免被念出来
  const dialogue = (shot.lines || []).map(([who2, line]) => {
    const v = subjectById.get(who2)?.voicePrompt || '自然人声'
    return `${who2}（${v}）说：<d>[Chinese] ${line}</d> 说完后立刻闭嘴；其余人物全程闭嘴不说话。`
  }).join(' ')
  const body = [
    `[Shot 1] ${shot.visual}`,
    shot.motion,
    dialogue,
  ].filter(Boolean).join(' ')
  return [
    'subject_definitions:',
    defs.join('\n'),
    '',
    'summary:',
    `[参考图生成] 目标视频是一个连续的 [Shot 1] 镜头，主体是${ofWhat}。关键帧仅锁动作顺序与构图，角色设定图仅锁身份，场景板仅锁空间与光线。`,
    '',
    'retention_analysis:',
    retents.join('\n'),
    '',
    'detailed_description:',
    STYLE_VIDEO,
    body,
    '',
    `overall_soundscape: ${String(shot.sound || '仅画面内动作的自然声。').trim()}`,
    'non_diegetic_music: N/A',
  ].join('\n')
}

// ---- 静帧锚定句（remake 分支静帧只提交 charOne + 场景）----
function refAnchoringZh(stillSlots) {
  const slots = stillSlots || []
  if (!slots.length) return ''
  const parts = slots.map((slot, i) => {
    const p = `<Picture ${i + 1}>`
    if (slot.kind === 'character') return `${p}（多视角角色设定图，仅作身份与服装参照，不作为首帧画面）`
    if (slot.kind === 'scene') return `${p}（场景板，锁定空间、材质与光线方向）`
    return `${p}（关键道具图，锁定形状、材质与颜色）`
  })
  return ` 画面参考锁定：${parts.join('、')}。`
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

// ---- 主体 / 场景 / 道具 ----
function buildSubjects() {
  return SUBJECTS.map(s => ({
    id: rid('sub'), name: s.name, kind: 'person',
    description: `${s.def}。角色功能：${s.role}`,
    role: s.role, fromReference: true,
    voicePrompt: s.voice,
    sheetPrompt: subjectSheetZh(s.key, s.name),
    __key: s.key,
  }))
}
function buildScenes() {
  return [{
    id: rid('scn'), name: SCENE.name,
    description: `${SCENE.loc}；暴风雨后的夜；${SCENE.desc}`,
    mainAnchor: SCENE.anchor, lighting: SCENE.light,
    platePrompt: scenePlateZh(),
  }]
}
function buildProps() {
  return PROPS.map(p => ({ id: rid('prop'), name: p.name, description: p.desc, sheetPrompt: propSheetZh(p.name) }))
}

// ---- 分镜 ----
function buildShots(subjects, scenes, props) {
  const subjectById = new Map(subjects.map(s => [s.name, s]))
  const out = SHOTS.map((s) => {
    const stub = {
      subjectIds: subjects.map(x => x.id),
      voiceover: (s.lines || []).map(([w, l]) => `${w}：${l}`).join('\n'),
      title: s.title, visualPrompt: s.visual, videoPrompt: '', blocking: undefined,
      propFocus: '救护车', purpose: s.title,
      sceneId: scenes[0]?.id, imageAssetId: 'pending',
    }
    const slots = wfPackedSlots(stub, subjects, scenes, props)
    const imagePrompt = s.visual + refAnchoringZh(slots.still)
    // 配图实际提交顺序：remake 分支 = [charOne, scene]
    const stillChar = slots.still.find(x => x.kind === 'character')
    const stillScene = slots.still.find(x => x.kind === 'scene')
    const charSub = stillChar ? subjects.find(x => x.name === stillChar.name) : undefined
    const imageRefBindings = []
    if (charSub?.designSheetAssetId) {
      imageRefBindings.push({
        id: charSub.designSheetAssetId,
        label: `four-view turnaround of "${charSub.name}" (person); lock face, hair, body and outfit`,
      })
    }
    if (scenes[0]?.plateAssetId) {
      imageRefBindings.push({
        id: scenes[0].plateAssetId,
        label: `four-panel scene anchor sheet of "${scenes[0].name}"; same place, no people; use overall space, main anchor, floor and light`,
      })
    }
    return {
      id: rid('shot'), index: s.n - 1, title: s.title,
      visualPrompt: s.visual,
      imagePrompt,
      videoPrompt: h3VideoPrompt(s, slots.video, subjectById),
      audioDescription: s.sound,
      voiceover: stub.voiceover,
      captionText: (s.lines || []).map(([, l]) => l).join(' '),
      audioMode: (s.lines || []).length ? 'h3-dialogue' : 'none',
      speakerHint: (s.lines || []).length ? `${(s.lines || [])[0][0]}：${subjectById.get((s.lines || [])[0][0])?.voicePrompt || ''}` : undefined,
      speakerVoice: (s.lines || []).length ? subjectById.get((s.lines || [])[0][0])?.voice : undefined,
      duration: s.dur,
      cameraMovement: s.cam, shotSize: s.size, purpose: s.title,
      subjectIds: subjects.map(x => x.id),
      sceneId: scenes[0]?.id,
      propFocus: '救护车',
      imageRefBindings,
      blocking: `凯恩在${SCENE.anchor}一侧的救护车旁，艾琳背抵救护车侧门，两人始终在红色频闪覆盖范围内`,
      continuity: `起始：两人在暴雨中的街口相遇；可见变化：从撞门、脱衣到结合、加速、达到高潮；末态：两人并肩坐进积水`,
      notes: `素材来源：《拉库恩街 7 号 · 单场》剧本 第 ${s.n} 镜\n制作方式：剧本直生 H3 参考图生成（中文六段式）`,
      status: 'draft', h3GenMode: 'reference',
      imageHistoryIds: [], videoHistoryIds: [], audioHistoryIds: [],
      sourceChinesePrompts: { first: s.visual, motion: s.motion, full: s.visual },
      _slots: slots,
    }
  })
  for (const s of out) if (!s.startFramePrompt) s.startFramePrompt = s.imagePrompt
  validatePictureRefs(out)
  return out
}

// ---- 占位参考图（锁住 <Picture N> 槽位）----
function makePlaceholderAssets(subjects, scenes, props) {
  const out = []
  const add = (target, field, label) => {
    const id = rid('image')
    const asset = {
      id, kind: 'image', mimeType: 'image/jpeg', filename: `placeholder_${label}`,
      size: statSync(PLACEHOLDER_SRC).size, createdAt: NOW, source: 'extracted',
      projectId: PROJECT_ID, fileRelPath: `assets/images/${id}.jpg`,
      width: 1920, height: 1080, placeholder: true,
    }
    target[field] = id
    out.push({ asset, srcFile: PLACEHOLDER_SRC, ext: 'jpg', id })
  }
  subjects.forEach((s, i) => add(s, 'designSheetAssetId', `sub_${i + 1}`))
  scenes.forEach((s, i) => add(s, 'plateAssetId', `scene_${i + 1}`))
  props.forEach((p, i) => add(p, 'designSheetAssetId', `prop_${i + 1}`))
  return out
}

// 每镜关键帧占位（remake 视频提交把关键帧排在 <Picture 1>）
function makeKeyframeAssets(shots) {
  const out = []
  for (const s of shots) {
    const id = rid('image')
    const asset = {
      id, kind: 'image', mimeType: 'image/jpeg', filename: `keyframe_${String(s.index + 1).padStart(3, '0')}`,
      size: statSync(PLACEHOLDER_SRC).size, createdAt: NOW, source: 'extracted',
      projectId: PROJECT_ID, fileRelPath: `assets/images/${id}.jpg`,
      width: 1920, height: 1080, placeholder: true,
    }
    s.imageAssetId = id
    s.firstFrameAssetId = id
    out.push({ asset, srcFile: PLACEHOLDER_SRC, ext: 'jpg', id })
  }
  return out
}

// ---- 设置 / 剧本 / 时间线 ----
function buildSettings() {
  return {
    aspectRatio: '16:9', width: 1920, height: 1080, fps: 30, defaultShotDuration: 10,
    captionStyle: { fontFamily: 'Noto Sans CJK SC', fontSizeRatio: 0.03, color: '#ffffff', strokeColor: '#000000', strokeWidth: 3, bgColor: '#000000', bgOpacity: 0.4, position: 'bottom', bold: true },
    defaultTransition: 'none', bgmVolume: 0.22, originalVolume: 0.55, keepAmbientAudio: true,
    captionBg: false, burnCaptions: true, defaultVideoResolution: '1080p',
    captionHighlight: false, captionHighlightColor: '#ffd84d', captionHighlightScale: 1.2, ttsVoice: 'longanhuan_v3.6',
  }
}

const SCRIPT_MD = `《拉库恩街 7 号 · 单场》

【场景环境】Raccoon City 拉库恩街，暴风雨后的夜。街口消防栓爆裂，地面积水映着对街药店残骸上闪烁的红色应急灯。远处有感染者的低吼和警笛残响。街边翻倒的救护车侧门敞开，冷白内灯半亮。

【人物】
- 男：凯恩，32 岁，警察。左侧锁骨下被咬，暗紫色静脉网已爬向颈部，神智清醒，瞳孔能对焦，说话带喘。
- 女：艾琳，27 岁，RPD 通讯官。掌心有抓伤，未感染。清醒，主动。

${SHOTS.map(s => `### 镜头 ${s.n}｜${s.title}
景别：${s.size}｜运镜：${s.cam}｜时长：${s.dur}s
画面：${s.visual}
运镜与动作：${s.motion}
${(s.lines || []).map(([w, l]) => `**${w}**：「${l}」`).join('\n')}
音效：${s.sound}
`).join('\n')}
【音效】全程雨声 + 远处吼叫 + 金属车身的闷响 + 肉体击打声 + 水声 + 急促喘息。
【关键点】凯恩全程有对白、有意识、有主动意图；艾琳全程清醒且主动。变异特征只做视觉呈现，不做行为降智。`

function buildScript() {
  return {
    id: rid('script'), topic: PROJECT_NAME,
    content: SCRIPT_MD,
    keywords: ['AI短剧', '写实', 'H3 remake', '成人向', '生化危机'],
    style: '写实电影质感，冷灰蓝调配红色频闪',
    aspectRatio: '16:9', shotDuration: 10, createdAt: NOW,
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
  const msg = '由《拉库恩街 7 号 · 单场》剧本直生：7 镜中文六段式 MiniMax H3 提示词，对白走 H3 内生（<d>[Chinese] 台词</d>），16:9 1920x1080 30fps，remake 模式。'
  return { autonomy: 'gated', messages: [{ id: rid('msg'), role: 'system', content: msg, createdAt: NOW }], tasks: [], callBudget: 7 }
}

// ---- 装配 ----
function buildAll() {
  const subjects = buildSubjects()
  const scenes = buildScenes()
  const props = buildProps()
  // 先占位参考图，再建分镜：分镜要引用人物设计图/场景板的 assetId
  const assets = []
  assets.push(...makePlaceholderAssets(subjects, scenes, props))
  const shots = buildShots(subjects, scenes, props)
  assets.push(...makeKeyframeAssets(shots))
  const script = buildScript()
  const timeline = buildTimeline(shots)
  for (const s of shots) {
    delete s._slots
    if ((s.videoPrompt || '').trim()) s.compiledVideoPrompt = s.videoPrompt
  }
  const project = {
    id: PROJECT_ID, name: PROJECT_NAME, script, chapters: [], selectedChapterIds: [], productionChapterIds: [],
    shots, subjects: subjects.map(({ __key, ...rest }) => rest), props,
    scenes, timeline: timeline.clips,
    settings: buildSettings(), bgmAssetId: undefined, bgmClip: undefined,
    pipelineMode: 'remake', sourceVideoAssetId: undefined,
    canvas: { nodes: [], edges: [], groups: [], viewport: { x: 0, y: 0, zoom: 0.85 } },
    agentState: buildAgentState(), createdAt: NOW, updatedAt: NOW, folderPath: PROJECT_DIR,
  }
  return { project, assets }
}

function writeProject(r) {
  for (const sub of ['', 'assets/images', 'assets/videos', 'assets/audio']) mkdirSync(join(PROJECT_DIR, sub), { recursive: true })
  const manifest = []
  for (const a of r.assets) {
    if (a.srcFile && existsSync(a.srcFile)) copyFileSync(a.srcFile, join(PROJECT_DIR, a.asset.fileRelPath))
    manifest.push(a.asset)
  }
  writeFileSync(join(PROJECT_DIR, 'assets', 'manifest.json'), JSON.stringify(manifest, null, 2))
  writeFileSync(join(PROJECT_DIR, 'project.json'), JSON.stringify(r.project, null, 2))
}

function main() {
  if (!existsSync(PLACEHOLDER_SRC)) {
    console.error('占位图不存在：', PLACEHOLDER_SRC)
    process.exit(1)
  }
  if (process.env.REBUILD === '1' && existsSync(PROJECT_DIR)) rmSync(PROJECT_DIR, { recursive: true, force: true })
  const r = buildAll()
  writeProject(r)
  console.log('OK 项目目录 =', PROJECT_DIR)
  console.log('   分镜', r.project.shots.length, '| 主体', r.project.subjects.length, '| 场景', r.project.scenes.length,
    '| 道具', r.project.props.length, '| 时间线', r.project.timeline.length, '| 素材', r.assets.length)
  console.log('   中文六段式提示词', r.project.shots.filter(s => (s.compiledVideoPrompt || '').includes('subject_definitions:')).length, '镜',
    '| 对白镜', r.project.shots.filter(s => s.audioMode === 'h3-dialogue').length)
}
main()
