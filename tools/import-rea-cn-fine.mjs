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
const PROJECT_NAME = '丧尸危机中文复刻细粒度'
const PROJECT_ID = 'p_reacn01f'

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

// ---- 细粒度切分表：8 镜按情节切换点拆成 20 子镜 ----
// segFirst = 该子镜静帧画面描述；segFull = 该子镜唯一动作阶段的完整视频中文稿
// w = 时间权重（按比例分配原镜时长）；suffix = 子镜编号后缀
const SPLIT = {
  1: [
    { suffix:'A', w:3.1, subs:['赤裸上身男子','躺地受伤女子'], story:'#1A 近景撕背：赤裸男骑压趴地女子撕开背部露血肉',
      segFirst:'近景，略俯拍，城市斑马线街道上，一个赤裸肌肉发达的亚洲男性骑在趴地女人身上，双手撕扯其背部露出血肉，女人脸带血、表情痛苦惊恐、眼睛睁大看向镜头，双臂张开撑地；前景左下模糊人影虚化；青灰暗调，阴天硬光，低饱和高反差',
      segFull:'近景略俯拍，城市斑马线街道上，赤裸肌肉男骑在趴地女人身上，双手撕扯其背部露出血肉，女人脸带血、表情痛苦惊恐、睁眼看镜头；镜头缓慢下移推近，青灰暗调，阴天硬光，动作滑移感强，运镜平滑稳定' },
    { suffix:'B', w:5.0, subs:['赤裸上身男子'], story:'#1B 人群爬墙：赤裸男性密密麻麻堆叠攀爬灰色高墙',
      segFirst:'中景，灰色混凝土高墙前，大量赤裸肌肉男性密密麻麻堆叠向上攀爬，身体互相推挤穿插，阴天城市，青灰暗调电影感，低饱和高反差',
      segFull:'大量赤裸肌肉男性密密麻麻堆叠攀爬灰色混凝土高墙，人群缓慢向上蠕动，身体互相推挤穿插，动作滑移感强；阴天城市，青灰暗调；运镜平滑稳定，整体慢节奏' },
    { suffix:'C', w:2.0, subs:[], story:'#1C 窗看黑烟：暗色窗框内望远处城市黑烟升起',
      segFirst:'透过暗色窗框向外看，远处城市建筑轮廓与升起的黑烟，玻璃上有雨滴，两侧白纱帘轻垂，冷灰暗调电影感',
      segFull:'暗色窗框内望向远处，城市天际线下黑烟缓缓升起飘散，玻璃雨滴静止，两侧白纱帘轻微飘动；固定机位，冷灰暗调，画面锚定' },
  ],
  12: [
    { suffix:'A', w:1.5, subs:['赤裸上身男子','躺地受伤女子'], story:'#12A 划背：持刀在女子背部划开伤口，血液飞溅',
      segFirst:'电影级中景略俯拍，城市街道斑马线上，赤裸上身健硕肌肉男双膝跪地压住趴地黑衣长发女性，双手持短刀正在其背部划开伤口，背部有新鲜血迹；背景阴天街道，前景左侧白衣失焦人物，冷调暗调，浅景深',
      segFull:'固定机位略俯拍中景，赤裸上身肌肉男双膝跪地压住趴地黑衣女性，双手持刀在女性背部用力划开伤口，血液飞溅；主体跪压姿态锚定，冷调暗调电影感，柔光漫射' },
    { suffix:'B', w:1.6, subs:['赤裸上身男子','躺地受伤女子'], story:'#12B 舔血：男子抬手舔舐手指上的血，表情狰狞',
      segFirst:'中景略俯拍，赤裸肌肉男跪压黑衣女性，右手抬起舔舐手指上的血，嘴张开表情狰狞，背景阴天街道烟雾，前景白衣失焦人物，冷调暗调',
      segFull:'固定机位略俯拍中景，跪压姿态保持，男子右手抬起舔舐手指上的血，嘴张开表情狰狞；背景烟雾缓慢飘动，前景白衣人物失焦静止，主体核心姿态锚定' },
    { suffix:'C', w:1.533, subs:['赤裸上身男子','躺地受伤女子'], story:'#12C 再划：双手再次下压继续划开背部',
      segFirst:'中景略俯拍，赤裸肌肉男双手再次下压划开趴地女性背部伤口，血迹飞溅，背景阴天街道烟雾，前景白衣失焦人物，冷调暗调',
      segFull:'固定机位略俯拍中景，男子双手再次下压继续划开女性背部伤口，血液飞溅，跪压姿态锚定，背景烟雾飘动，冷调暗调电影感' },
  ],
  17: [
    { suffix:'A', w:3.0, subs:['赤裸上身男子','躺地受伤女子'], story:'#17A 抬头前：女子头贴地，伤口流血，开始缓慢抬头',
      segFirst:'户外城市斑马线，中景略俯拍，赤裸肌肉男跪地双手按住趴地短发女子双肩，女子背部中央撕裂伤口流暗红血，头朝下面部不可见，前景左下浅色连帽衫虚化背影，阴天散射暗调，横屏16:9',
      segFull:'镜头缓慢推进约4%，趴地短发女性头部朝下贴地，背部中央撕裂伤口流暗红血，肌肉男跪后双手按肩不动；女性开始缓慢抬头，表情从不可见转为痛苦，前景虚化人物静止' },
    { suffix:'B', w:4.534, subs:['赤裸上身男子','躺地受伤女子'], story:'#17B 转向镜头：女子完全抬头面向镜头，痛苦惊恐',
      segFirst:'中景略俯拍，趴地短发女性已抬头面向镜头，表情痛苦惊恐、嘴微张、嘴角带血，身后赤裸肌肉男跪地按肩，前景虚化人物，阴天暗调',
      segFull:'镜头缓慢推进约4%，女性完全抬头转向镜头，表情痛苦惊恐、眉头皱起、嘴微张、嘴角带血；肌肉男保持按肩，前景虚化人物静止，结束于女性面向镜头' },
  ],
  18: [
    { suffix:'A', w:3.0, subs:['赤裸上身男子','躺地受伤女子'], story:'#18A 闭眼忍耐（0-3秒）：女子前倾撑地，男子后方环抱',
      segFirst:'近景平视略俯，城市街道斑马线旁，短发女子前倾双手撑地、嘴角带血、闭眼皱眉痛苦，身后赤裸肌肉男从右后方环抱其腰前压咬牙，暗调冷青，硬光左前45°，浅景深',
      segFull:'镜头从中近景缓慢前推，女子前倾撑地、男子后方环抱压制，女子闭眼痛苦忍耐、眉头紧皱，嘴角有血迹；男子咬牙前压，背景街道稳定' },
    { suffix:'B', w:3.0, subs:['赤裸上身男子','躺地受伤女子'], story:'#18B 睁眼张嘴（4-6秒）：头部后仰幅度递增，短发摆动',
      segFirst:'近景，短发女子前倾撑地、男子后方环抱压制，女子睁眼嘴巴张开、头微后仰，嘴角血迹，暗调冷青，硬光左前45°，浅景深',
      segFull:'镜头继续缓慢前推，女子从闭眼逐渐睁眼、嘴巴张开，头部后仰幅度递增，短发摆动；男子保持环抱前压，手臂轻微收紧' },
    { suffix:'C', w:3.5, subs:['赤裸上身男子','躺地受伤女子'], story:'#18C 大喊（7-9秒）：嘴巴大张喊叫，表情极度痛苦',
      segFirst:'近景，短发女子大张嘴喊叫、头大幅后仰、表情极度痛苦，男子后方环抱前压咬牙，暗调冷青，浅景深',
      segFull:'镜头推近约30%落幅，女子嘴巴大张喊叫、面部肌肉扭曲、头部大幅后仰，短发随动作摆动；男子持续前压咬牙，结束于女子极度痛苦表情' },
  ],
  19: [
    { suffix:'A', w:0.55, subs:['赤裸上身男子','躺地受伤女子'], story:'#19A 抬头：短发女性跪趴，嘴微张眼神向上',
      segFirst:'中景略俯拍，城市街道斑马线上，短发亚洲女性跪趴地面，穿撕裂深红比基尼上衣，嘴角下巴带血，戴黑色半指手套双臂前撑，身后赤裸肌肉男俯身按肩背，前景左下虚化人物，暗调冷电影感，横屏16:9',
      segFull:'固定机位中景略俯拍，短发女性跪趴斑马线，抬头嘴微张、眼神向上、嘴角带血；身后肌肉男俯身按肩，前景虚化人物不动' },
    { suffix:'B', w:0.55, subs:['赤裸上身男子','躺地受伤女子'], story:'#19B 缓慢低头：额头接近地面，男性双手移至肩背',
      segFirst:'中景略俯拍，短发女性跪趴已低头至额头接近地面，身后赤裸男性双手按在其肩背，前景左下虚化人物，暗调冷电影感',
      segFull:'固定机位中景略俯拍，短发女性从抬头缓慢低头至额头接近地面，身体前倾，约2秒完成；身后男性双手从肩后移至肩背按压，动作沉重' },
  ],
  20: [
    { suffix:'A', w:2.0, subs:['躺地受伤女子','白裙哭泣女子'], story:'#20A 捂嘴惊恐：白裙女跪坐捂嘴，前景红衣女俯卧',
      segFirst:'低机位固定中景，真实实拍质感，前景右下红内衣女性俯卧湿街面、身侧血迹，中景偏左白裙女性跪坐双手捂嘴惊恐含泪，背景偏右赤膊男背对站立，远处临時休業招牌，阴天漫射冷灰，浅景深',
      segFull:'固定低机位中景，前景红内衣女性俯卧湿街面，中景白裙女性跪坐双手捂嘴、神情惊恐含泪，背景赤膊男背对站立；云层烟雾缓飘，地面反光微变' },
    { suffix:'B', w:2.0, subs:['躺地受伤女子','白裙哭泣女子'], story:'#20B 移手摸脸：白裙女双手移开捂嘴的手，抚摸脸和头发',
      segFirst:'低机位中景，白裙跪坐女性双手移开脸颊抚摸头发、神情悲伤，前景红内衣女性俯卧湿街面，背景赤膊男背对站立，阴天冷灰',
      segFull:'固定低机位中景，白裙跪坐女性双手从捂嘴缓慢移开摸脸和头发，身体微前倾，仍显悲伤；前景俯卧女性与背景男性仅呼吸微动' },
  ],
  23: [
    { suffix:'A', w:2.0, subs:['躺地受伤女子','白裙哭泣女子'], story:'#23A 俯拍伤口：趴地女背部伤口流血，女孩伸手',
      segFirst:'竖屏9:16略俯拍，灰色水磨石地面，黑吊带女性趴地背部斜向伤口流血扩散，前景其背部与黑长发虚化；中后景白泡泡袖连衣裙长发女孩跪坐，一手伸向趴者一手捂嘴，惊恐含泪，冷调浅景深',
      segFull:'镜头从地面俯拍起始，灰色水磨石地面趴着的人背部斜向伤口流血扩散，女孩一只手伸向趴者、另一手捂嘴；稳定器平滑推近上摇开始' },
    { suffix:'B', w:2.833, subs:['躺地受伤女子','白裙哭泣女子'], story:'#23B 上摇推近女孩脸：含泪凝视，表情加深',
      segFirst:'竖屏，白裙女孩跪坐脸部近景，一手伸向趴着的人一手捂嘴，惊恐含泪，前景虚化，自然天光柔光冷调浅景深',
      segFull:'镜头以稳定器平滑推近并上摇，约5秒内过渡到女孩脸部近景，女孩跪坐姿态锚定、一手伸向趴者一手捂嘴，表情从惊恐加深到含泪凝视；趴者不动，血迹静止' },
  ],
  24: [
    { suffix:'A', w:2.0, subs:['红眼站立女子'], story:'#24A 抬头：裸体短发女低头含胸，缓慢抬头露凶狠表情',
      segFirst:'电影宽画幅中景，城市街道中央，裸体短发女性站立，腹部大量鲜红血迹下淌，低头含胸头发遮面双臂垂；前景左虚化人物背影，青橙暗调低饱和，真实皮肤毛孔质感',
      segFull:'固定机位中景，城市街道中央裸体短发女性低头含胸、头发遮面、腹部血迹；约2秒缓慢抬头，头发向后拨开露出凶狠表情' },
    { suffix:'B', w:2.0, subs:['红眼站立女子'], story:'#24B 直视：完全抬头直视前方，眉头紧锁',
      segFirst:'电影中景，裸体短发女性完全抬头直视镜头，凶狠眼神眉头紧锁，腹部血迹清晰，前景虚化背影，阴天散射光青橙暗调',
      segFull:'固定机位中景，短发女性完全抬头直视前方，凶狠眼神、眉头紧锁，腹部血迹清晰，前景虚化人物背影不动，阴天散射光青橙暗调' },
    { suffix:'C', w:2.534, subs:['红眼站立女子'], story:'#24C 扑向镜头嘶吼：嘴大张，强烈径向运动模糊',
      segFirst:'电影中景，裸体短发女性向前扑向镜头、嘴大张嘶吼，上半身大幅前倾，强烈运动模糊，前景虚化背影，青橙暗调',
      segFull:'固定机位中景，短发女性猛然向前扑向镜头，嘴大张嘶吼、上半身大幅前倾，产生强烈径向运动模糊；前景虚化人物保持不动' },
  ],
}

// 展开 SHOTS25 → FINE（36 子镜）；未拆镜原样保留。子镜 n 为 1..36 连续号。
let FINE = SHOTS25
function expandShots(meta) {
  const out = []
  let n = 1
  for (const s of SHOTS25) {
    const h = (meta && meta[s.n]) || {}
    const t0 = typeof h.start === 'number' ? h.start : FALLBACK_TIME[s.n][0]
    const t1 = typeof h.end === 'number' ? h.end : FALLBACK_TIME[s.n][1]
    const parts = SPLIT[s.n]
    if (!parts) {
      out.push({ ...s, orig: s.n, start: t0, end: t1 })
      n++
      continue
    }
    const total = parts.reduce((a, p) => a + p.w, 0)
    let acc = t0
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      const end = i === parts.length - 1 ? t1 : acc + (t1 - t0) * (p.w / total)
      out.push({
        ...s, n, orig: s.n, suffix: p.suffix, start: +acc.toFixed(3), end: +end.toFixed(3),
        subs: p.subs !== undefined ? p.subs : s.subs,
        story: p.story, segFirst: p.segFirst, segFull: p.segFull, segMotion: p.segMotion,
      })
      acc = end
      n++
    }
  }
  FINE = out
  return out
}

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

// ---- 占位参考图：让 <Picture N> 槽位从导入起就固定 ----
// 工作台 runner 生成人设/场景/道具图时是 updateXxx(id,{designSheetAssetId:newId})，
// 替换同一对象上的 id、不改变 subjects/scenes/props 数组顺序；而 packVideoRefEntries
// 按「关键帧→角色→道具→场景」重排并重新编号。若导入时不占位，图未生成时槽位缺失、
// 生成后槽位补进，静态提示词编号必然错位。占位图占住槽位，内容后续被替换、顺序不变。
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
  const out = FINE.map((s25) => {
    const n1 = s25.n
    const m = meta[s25.orig] || {}
    const start = s25.start
    const end = s25.end
    const firstZh = s25.segFirst || m['首帧生图提示词'] || ''
    const motionZh = s25.segMotion || m['图生视频动作提示词'] || ''
    const fullZh = s25.segFull || m['完整视频提示词'] || firstZh
    const rep = (bd.shots[s25.map - 1] || {}).vlm?.replication || {}
    const imageZh = firstZh || rep.image_prompt || ''
    const fullVideo = fullZh || rep.video_prompt || ''
    // 拆分镜已把动作阶段写进 segFull，禁止再追加原镜整段 motion（会重新塞回多段情节）
    const motion = s25.segFull ? '' : (motionZh || rep.motion_prompt || '')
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
    const visualZh = s25.segFirst || m.visual || ((bd.shots[s25.map - 1] || {}).vlm || {}).description || s25.story
    const voiceText = lines.map((l) => `${SPEAKER_NAME}：${l.text}`).join(' ')
    const sceneReal = scenes.find((x) => x.name === s25.scene)
    // 用工作台真实打包口径算槽位（含关键帧/道具/场景，speaker 提前），提示词编号照此写死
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
  for (const s of FINE) {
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
  const msg = `从 report.md（25 镜中文逆向报告）导入：丧尸危机中文复刻细粒度，36 子镜（8 镜按情节切换点拆分，丢弃纯水印层 #25），16:9，中文提示词保留原稿。判定：${(bd.summary?.verdict || '').slice(0, 300)}`
  return { autonomy: 'gated', messages: [{ id: rid('msg'), role: 'system', content: msg, createdAt: NOW }], tasks: [], callBudget: 24 }
}

function buildAll(bd, meta) {
  expandShots(meta)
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
  console.log('   细粒度子镜', FINE.length, '（原 24 镜中 8 镜拆为 20 子镜）')
  console.log('   分镜', r.project.shots.length, '| 主体', r.project.subjects.length, '| 场景', r.project.scenes.length,
    '| 道具', r.project.props.length, '| 时间线', r.project.timeline.length, '| 素材', r.assets.length)
  const dlg = r.project.shots.filter((s) => s.voiceover)
  console.log('   台词镜', dlg.map((s) => `#${s.index + 1}`).join(',') || '无', '| 中文提示词',
    r.project.shots.filter((s) => s.imagePrompt.includes('，') || s.imagePrompt.includes('。')).length, '镜')
}

main()
