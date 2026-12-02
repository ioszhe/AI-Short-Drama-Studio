#!/usr/bin/env node
/**
 * import-rea-cn.mjs — 从 25 镜逆向报告（report.md）生成中文剧流工作台项目
 * 用法：node tools/import-rea-cn.mjs
 * 输出：/Users/seven/Documents/AI-Cut/<目录名>/（project.json + assets/ + manifest）
 *
 * 与 10 镜版 import-rea-video.mjs 的区别：
 *  - 分镜粒度 25 镜（丢弃纯水印包装层 #25，实建 24 镜），时间轴按报告逐镜取证
 *  - 三段提示词全部取 report.md 中文原文，不翻译、不洗成英文
 *  - 素材复用同目录 rea1/1 的 10 镜抽取帧/片段，按 25→10 映射 + sourceIn 偏移
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// ---- 路径常量 ----
const SRC = '/Users/seven/Documents/duanju/1/rea1/1'
const REPORT_MD = '/Users/seven/Documents/duanju/1/report.md'
const CUT_ROOT = process.env.CUT_ROOT || '/Users/seven/Documents/AI-Cut'
const PROJECT_NAME = '丧尸危机中文复刻'
const PROJECT_ID = 'p_reacn01'

// 唯一说话人：帧证据 cn03_088.png + speakers S2 男声 f0 116.8Hz 锁定为沙发男
// （报告分镜表 #3「白T恤女子说台词」为 VLM 误标，已纠正）。
// voiceover 写「名字：台词」，工作台 bindShotVoiceHints 靠标签把音色绑到人物卡。
const SPEAKER_NAME = '沙发上的中年发福男子'
const SPEAKER_VOICE = '低沉疲惫的中年男声，语速偏慢，带抱怨与无奈，句尾下沉'
const SPEAKER_KEY = 'G'
const SPEAKER_MOUTH = '他抿紧嘴唇，眼神疲惫而无奈。'
// 中文风格基准（detailed_description 开头）
const STYLE_VIDEO = '写实电影质感，阴天冷灰漫射光，暗调低饱和，皮肤与血迹质感真实，自然表演，非插画非卡通。'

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

// ---- 台词：3 句中文原文，按时间戳全落镜 3 ----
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
const SUBJECT_DEF_ZH = {
  A: '一名亚洲青年女性，中长发，穿带 H 标志的白色 T 恤与深色短裤',
  B: '一名亚洲青年女性，长发，穿白色背心与深色短裤，奔跑姿态',
  C: '一名肌肉发达的赤裸上身男子，短发，戴黑色手套，变异者',
  D: '一名亚洲青年女性，短发，赤裸上身，背部与腿部有伤口流血',
  E: '一名亚洲青年女性，长发，穿白色连衣裙，跪地掩面哭泣',
  F: '一名亚洲青年女性，短发赤裸，胸前带血，双眼泛红',
  G: '一名中年发福男子，发际线后移，穿脏旧白 T 恤与深色短裤，脸带擦伤，瘫躺沙发握啤酒罐',
}
const SUBJECT_LOOK_ZH = {
  A: '亚洲青年女性，中长发，白色 H 标志 T 恤，深色短裤，虚弱表情',
  B: '亚洲青年女性，长发，白色背心，深色短裤，奔跑姿态',
  C: '成年男性，赤裸上身，肌肉夸张，短发，黑手套，撕咬姿态',
  D: '亚洲青年女性，短发，赤裸上身，背部腿部伤口流血，痛苦表情',
  E: '亚洲青年女性，长发，白色连衣裙，跪地掩面哭泣',
  F: '亚洲青年女性，短发赤裸，胸前血迹，双眼泛红，凶狠表情',
  G: '中年发福男子，发际线后移，脏旧白 T 恤，深色短裤，脸上擦伤，瘫躺沙发握啤酒罐',
}
const STYLE_STILL_TAIL = '电影写实风格：自然皮肤纹理，柔和布光，清晰焦点；非插画，无水印，无文字标签。'
function subjectSheetZh(id, name) {
  const look = SUBJECT_LOOK_ZH[id]
  if (!look) return undefined
  // 多视角定妆板：左正背全身 / 中正脸近景 / 右两列三行细节格，纯白底，细浅灰分隔线。
  return [
    `【16:9】「${name || id}」多视角定妆设定板，一张完整横版画面，纯白无缝背景（#FFFFFF），细浅灰分隔线（白底上白线不可见），无文字、无水印、无标志。`,
    '布局：左侧并列两格——全身正面、全身背面，均为中性站姿，头到鞋履完整入画；中间一格——正脸近景，正面平视，头部与肩部放大，略带风霜感，对焦眼睛与睫毛，五官锐利清晰，皮肤纹理与毛孔可见，绝无虚化或景深模糊；右侧两列三行共六格细节特写（按行读）：第一行左四分之三侧脸、右四分之三侧脸，第二行包袋与搭扣、鞋靴与绑腿，第三行后脑发髻、领口与护腕。细节物件只取自身份描述里实际出现的服装配饰，不凭空添加。',
    `身份：${look}。`,
    '所有格必须是同一人物、同一套妆发、同一套服装与配饰、同一配色；脸格与所有视图的脸是同一张脸。角色性别与年龄段按身份描述锁定，严禁替换。',
    '严禁引入与身份描述不符的造型：白金礼服、发冠、长披发、珠宝，以及女性化或男性化的形象替换；不画道具拆解图，不画无关人物。',
    `写实电影质感，自然肤质，柔和侧光，清晰焦点。${STYLE_STILL_TAIL}`,
  ].join('\n')
}

const SCENE_PLATE_ZH = {
  S1: { name: 'S1', loc: '高墙与平台，人群密集攀爬挤压，白天灰暗', anchor: '人群攀爬挤压的混凝土高墙与平台', light: '白天，阴沉灰光' },
  S2: { name: 'S2', loc: '室内窗前，窗外城市建筑与黑烟', anchor: '面向城市天际线的加固窗框与纱帘', light: '白天，窗外漫射光' },
  S3: { name: 'S3', loc: '城市街道，临時休业招牌与生物危害标志，行人往来', anchor: '带招牌的临街店面正面', light: '白天，平光' },
  S4: { name: 'S4', loc: '街道地面，打斗、倒地与地面血迹', anchor: '发生搏斗的那片湿路面', light: '白天，平光' },
}
function scenePlateZh(k) {
  const f = SCENE_PLATE_ZH[k]
  if (!f) return undefined
  return [
    `[16:9] "${f.name}" 场景参考板，四格并排。风格：电影写实，干净的取景设计稿。`,
    `地点：${f.loc}。`,
    '严格四格，从左到右、从上到下：',
    `1. 地点全景（可辨认的"${f.name}"）`,
    `2. 主锚物件特写：${f.anchor}`,
    '3. 人物将要站立的地面／站位区域',
    `4. 光源或次级锚点：${f.light}`,
    '',
    '这是场景锚定板，不是最终画面：四格必须是同一地点、同一时间、同一材质。',
    '画面中绝对不要出现人物：不要人、脸、手、剪影、人形、路人、玻璃中的人影。',
    '只画建筑、结构、地面、门窗与主锚物件和光。',
    '四格永不合并成一张宽幅风景。',
    STYLE_STILL_TAIL,
  ].join('\n')
}
const SCENE_H3_ZH = {
  S1: { zh: '平台与墙边，人群密集攀爬挤压，白天灰暗', aZh: '人群攀爬挤压的墙头与平台', lZh: '白天，阴沉灰光', d: '高墙与平台，人群密集攀爬挤压，白天灰暗', l: '白天，阴沉灰光', a: '人群攀爬挤压的混凝土高墙', subj: '人群攀爬的高墙与平台' },
  S2: { zh: '室内窗前，窗外城市建筑与黑烟，白天', aZh: '面向城市天际线的加固窗框', lZh: '白天，窗外漫射光', d: '室内窗前，窗外城市与黑烟', l: '白天，窗外漫射光', a: '面向城市天际线的加固窗框', subj: '带加固窗框的室内房间' },
  S3: { zh: '城市街道，临時休业招牌与生物危害标志，白天', aZh: '带招牌的临街店面正面', lZh: '白天，平光', d: '城市街道，临時休业招牌与生物危害标志', l: '白天，平光', a: '带招牌的临街店面', subj: '带招牌的城市街道' },
  S4: { zh: '街道地面，打斗、倒地与地面血迹，白天', aZh: '发生搏斗的那片湿路面', lZh: '白天，平光', d: '街道地面，打斗、倒地与血迹', l: '白天，平光', a: '发生搏斗的湿路面', subj: '有打斗痕迹的街道地面' },
}
const PROP_SHEET_ZH = {
  'H标志白T恤': '道具设定图：一件白色圆领 T 恤，胸前印黑色字母 H，平铺在纯白背景上，正面与微侧面视角，可见织物纹理与印花质感。',
  'NO SMOKING标志': '道具设定图：标准 NO SMOKING 图示标牌，红色圆圈加斜杠覆盖香烟图案，小型壁挂标牌，纯白背景正面展示。',
  "日文'臨時休業'招牌": '道具设定图：一块临街悬挂招牌，白底黑字写「臨時休業」，纯白背景正面展示。',
}
function propSheetZh(name) {
  const core = PROP_SHEET_ZH[name]
  if (!core) return undefined
  return `${core} 仅道具，无人物，无场景。${STYLE_STILL_TAIL}`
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

// ---- 中文六段式视频提示词（按工作台 packed 真实顺序编号）----
function h3VideoPrompt(n, fullZh, motionZh, sound, lines, slots) {
  const defs = []
  const retents = []
  let cNo = 0
  ;(slots || []).forEach((slot, i) => {
    const pic = i + 1
    if (slot.kind === 'keyframe') {
      defs.push(`<Picture ${pic}> 是本镜四宫格关键帧：只作动作先后与构图参考，禁止把宫格、边框或多个画面画进成片。`)
      retents.push(`<Picture ${pic}>（四宫格关键帧）：仅参考动作顺序，成片始终是同一个连续镜头。`)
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
  // 说话人 (S#) = packed 中该角色的角色序号（关键帧/道具/场景不计入 S 编号）
  let speakerSub = 0
  if (lines.length) {
    let c = 0
    for (const slot of slots || []) if (slot.kind === 'character') { c += 1; if (slot.isSpeaker) { speakerSub = c; break } }
  }
  const charSlots = (slots || []).filter((x) => x.kind === 'character')
  const who = charSlots.map((_, i) => `<Subject ${i + 1}>`).join('与')
  const scSlot = (slots || []).find((x) => x.kind === 'scene')
  const where = scSlot ? `场景「${scSlot.name}」` : '参考场景'
  const ofWhat = who ? `${who}在${where}` : where
  const dlg = (lines || []).map((l) => l.text).join(' ')
  const speech = dlg
    ? ` <Subject ${speakerSub || 1}>（S${speakerSub || 1}）以${SPEAKER_VOICE}说：<d>[${dialogueLang(dlg)}] ${dlg}</d>${SPEAKER_MOUTH}本镜只有说话人开口，其余人紧闭嘴唇。`
    : ''
  let body = String(fullZh || '').trim()
  const motion = String(motionZh || '').trim()
  if (motion && !body.includes(motion.slice(0, 12))) body += ` ${motion}`
  if (speech) body += speech
  const nShots = (body.match(/\[Shot \d+\]/g) || []).length || 1
  const shotSpan = nShots > 1 ? `一段 [Shot 1]–[Shot ${nShots}] 连续镜头` : '一个连续的 [Shot 1] 镜头'
  return [
    'subject_definitions:',
    defs.join('\n'),
    '',
    'summary:',
    `[参考图生成] 目标视频是${shotSpan}，主体是${ofWhat}。四宫格关键帧仅锁动作顺序，角色设定图仅锁身份，场景板仅锁空间与光线。`,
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

// ---- 主体/场景/道具 ----
function buildSubjects(bd) {
  const chars = (bd.whole_video_vlm && bd.whole_video_vlm.characters) || []
  return chars.map((c) => {
    const n25 = (c.shots || []).flatMap((n10) => SHOTS25.filter((s) => s.map === n10).map((s) => s.n))
    const sub = {
      id: rid('sub'), name: c.name || c.id, kind: 'person',
      description: c.look || '', role: c.role || '', fromReference: true,
      voicePrompt: c.voice || undefined, sheetPrompt: subjectSheetZh(c.id, c.name), __key: c.id,
    }
    sub.description += `。出现分镜：第 ${[...new Set(n25)].sort((a, b) => a - b).join('、')} 镜`
    return sub
  })
}
function buildScenes() {
  return Object.keys(SCENE_PLATE_ZH).map((id) => {
    const h3 = SCENE_H3_ZH[id]
    return {
      id: rid('scn'), name: id, description: h3.zh, mainAnchor: h3.aZh, lighting: h3.lZh,
      platePrompt: scenePlateZh(id), __shots: SHOTS25.filter((s) => s.scene === id).map((s) => s.n),
    }
  })
}
function buildProps(bd) {
  const ps = (bd.whole_video_vlm && bd.whole_video_vlm.props) || []
  return ps.filter((p) => !/水印|logo|hddj|黄豆/i.test(p.name))
    .map((p) => ({ id: rid('prop'), name: p.name, description: p.note || '', sheetPrompt: propSheetZh(p.name), mentions: SHOTS25.filter((s) => s.map === 3).length }))
}

// ---- 环境声（中文 description 直接进声景）----
const SFX_BED = new Set(['other', 'impact', 'laugh'])
const SFX_DROP = new Set(['pop', 'ding', 'click'])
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
    const firstZh = m['首帧生图提示词'] || ''
    const motionZh = m['图生视频动作提示词'] || ''
    const fullZh = m['完整视频提示词'] || firstZh
    const rep = (bd.shots[s25.map - 1] || {}).vlm?.replication || {}
    const imageZh = firstZh || rep.image_prompt || ''
    const fullVideo = fullZh || rep.video_prompt || ''
    const motion = motionZh || rep.motion_prompt || ''
    const perf = ((bd.shots[s25.map - 1] || {}).vlm || {}).performance || {}
    const sfx = ((bd.audio_plan || {}).sfx_merged || []).filter((x) => x.t >= start && x.t < end)
    const lines = VTT_LINES.filter((l) => l.t >= start && l.t < end)
    const sfxDesc = sfxBed(sfx).filter((d) => !SFX_DROP.has(d)).join('；')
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
    const sound = n1 === 3 ? '昏暗室内低语，切到街道后的奔跑脚步与纸张翻动声' : (sfxDesc || '仅画面内动作的自然声。')
    const imagePrompt = imageZh + refAnchoringZh(slots.still)
    const shot = {
      id: rid('shot'), index: n1 - 1, title: s25.story,
      visualPrompt: visualZh,
      imagePrompt,
      videoPrompt: h3VideoPrompt(n1, fullVideo, motion, sound, lines, slots.video),
      audioDescription: [perf.emotion && `情绪：${perf.emotion}`, perf.voice || '', sfxDesc].filter(Boolean).join('；'),
      voiceover: voiceText,
      speakerHint: lines.length ? SPEAKER_NAME : undefined,
      speakerVoice: lines.length ? SPEAKER_VOICE : undefined,
      captionText: lines.length ? lines.map((l) => l.text).join(' ') : undefined,
      duration: +(end - start).toFixed(3),
      cameraMovement: camMove(s25.cam), shotSize: s25.size, purpose: s25.story,
      subjectIds: boundSubs, sceneId: sceneReal ? sceneReal.id : undefined,
      notes: `素材来源：第 ${s25.map} 镜抽取素材\n原始时间：${start}–${end}s\n制作方式：${(m['首帧生图提示词'] ? '报告含 AI 生成提示词' : '按报告复刻')}${clamped ? '\n预览片段：源 10 镜 clip 不足以覆盖本镜时长，sourceIn 已贴到片尾（仅影响预览，不影响导出）' : ''}`,
      status: 'video-generated', audioMode: lines.length ? 'h3-dialogue' : 'none', h3GenMode: 'reference',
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
    content: `${w.summary || '末日丧尸题材短剧，25 镜拆解。'}\n\nHook：${w.hook || '开头直接甩出人群攀爬高墙的密集画面，抓住注意力。'}`,
    keywords: ['丧尸', '变异', '末日', '中文复刻'], style: 'cinematic', aspectRatio: '16:9', shotDuration: 8.5, createdAt: NOW,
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
  const msg = `从 report.md（25 镜中文逆向报告）导入：丧尸危机中文复刻，24 镜（丢弃纯水印层 #25），16:9，中文提示词保留原稿。判定：${(bd.summary?.verdict || '').slice(0, 300)}`
  return { autonomy: 'gated', messages: [{ id: rid('msg'), role: 'system', content: msg, createdAt: NOW }], tasks: [], callBudget: 24 }
}

function buildAll(bd, meta) {
  const subjects = buildSubjects(bd)
  const scenes = buildScenes()
  const props = buildProps(bd)
  const sceneFactsById = new Map()
  for (const sc of scenes) sceneFactsById.set(sc.name, SCENE_H3_ZH[sc.name])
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
  console.log('   台词镜', dlg.map((s) => `#${s.index + 1}`).join(',') || '无', '| 中文提示词',
    r.project.shots.filter((s) => s.imagePrompt.includes('，') || s.imagePrompt.includes('。')).length, '镜')
}

main()
