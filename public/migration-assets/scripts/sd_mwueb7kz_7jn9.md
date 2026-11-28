# 非露骨悬疑改编制作包：《帘后的名字》 / *The Name Behind the Curtain*

> **本文性质（必读）**
> - 这是一份**人工编写的本地编排包**，供逐镜复制粘贴到短剧工作台或本地工作流，**不是**已验证的 Jellyfish / H3 一键导入文件，也**不是** `rea-video` 运行产物。
> - 公开文档中**未证实** Jellyfish 支持 Markdown 或 `VIDEO.md` 一键导入，也**未证实**内置视频模型「H3」或所谓「未审查版本」。请勿把本文参数当作官方接口或服务端点。
> - 原片含性刺激内容，本包**只做非露骨悬疑改编**：保留可中性描述的视觉节奏与摄影意识，**不复刻、不描写性刺激动作、不引用原片露骨台词或字幕**。下列对白全部为新写，不得当作原片逐字字幕。
> - **镜头时间有两套**：原片客观记录（ffprobe / 场景变化候选 / 既有看片摘要）与下方 **11 镜共 30.0 秒的改编设计值**。设计值写到 0.1 秒是格式要求，**不等于**已用工具验证的原片切点精度。
> - 音效落点与 BGM BPM 是**新作建议**，不是原片分轨或测速结果。本环境未测得可靠 BPM、人声/BGM/音效分轨或字幕时间轴。

---

## 1. 工具核实结论（有公开文档证据）

### 1.1 `rea-video`：真实入口、依赖、能力、本次未执行

**已核来源**

- 仓库：[JuneYaooo/rea-video 仓库](https://github.com/JuneYaooo/rea-video)（公共 API：默认分支 `main`，主页 [rea-video 官网](https://www.reavideo.ai/)）
- README：[rea-video README](https://raw.githubusercontent.com/JuneYaooo/rea-video/main/README.md)
- 官方文档：[rea-video 入门文档](https://reavideo.ai/en/docs/)、[rea-video 快速开始](https://reavideo.ai/en/docs/rea-video/quickstart/)、[rea-video FAQ](https://reavideo.ai/en/docs/reference/faq/)
- CLI / 检测 / 输出格式：[rea-video CLI（中文）](https://raw.githubusercontent.com/JuneYaooo/rea-video/main/docs/cli.md)、[rea-video CLI（英文）](https://raw.githubusercontent.com/JuneYaooo/rea-video/main/docs/en/cli.md)、[rea-video 检测说明](https://raw.githubusercontent.com/JuneYaooo/rea-video/main/docs/en/what-it-detects.md)、[rea-video VIDEO.md 说明](https://raw.githubusercontent.com/JuneYaooo/rea-video/main/docs/en/videomd.md)
- 安装说明：[rea-video 安装说明](https://raw.githubusercontent.com/JuneYaooo/rea-video/main/skills/rea-video/references/setup.md)
- H3 复刻（属其配套 `capsule-cinema` 工作流，不是拆解本身）：[rea-video MiniMax H3 复刻说明](https://reavideo.ai/en/docs/capsule/minimax/)

**文档中的真实运行入口（摘录结论，非本次已运行）**

- Agent 一句话入口：`Install https://github.com/JuneYaooo/rea-video, then break down this video: /path/to/video.mp4`
- 手动安装：Python ≥ 3.10、本机 `ffmpeg`，再 `git clone` + `pip install -e ".[ocr]"`，或 `pip install "rea-video[ocr] @ git+https://github.com/JuneYaooo/rea-video"`；可选 `bash scripts/install_skill.sh` 或 Claude/Codex 插件。
- 离线免费拆解命令（需先完成安装）：`rea-video decompose ref.mp4 -o out/ref`
- 可选 VLM：`GEMINI_API_KEY` 或 `REA_VLM_*`。文档称工具本身开源免费，模型与助手按第三方计费。

**文档声称的拆解能力与输出（未在本机验证）**

- 切镜与时间、包装层字幕约 0.1 秒对齐并导出 SRT/ASS、花字/贴纸时间轴、音轨分轨（人声/配乐/音效）、配乐 BPM、逐镜视觉分析、`report.html`/`VIDEO.md` 包装。

**本次执行情况**

- 本次仅完成文档核对与 ffprobe/ffmpeg 检查，未安装或运行完整 rea-video 流程，故相关分离与识别项仍缺失。

### 1.2 Jellyfish 与 H3：导入格式、提示词、证据边界

**已核来源**

- 仓库：[Forget-C/Jellyfish 仓库](https://github.com/Forget-C/Jellyfish)（公共 API 主页 [Jellyfish 官网](https://www.jellyfishai.cc/)）
- README：[Jellyfish README](https://raw.githubusercontent.com/Forget-C/Jellyfish/main/README.md)、[Jellyfish 说明（中文）](https://raw.githubusercontent.com/Forget-C/Jellyfish/main/docs/README.zh.md)、[Jellyfish 说明（英文）](https://raw.githubusercontent.com/Forget-C/Jellyfish/main/docs/README.en.md)
- 官方文档：[Jellyfish 文档中心](https://www.jellyfishai.cc/docs/)、[Jellyfish 模型配置说明](https://raw.githubusercontent.com/Forget-C/Jellyfish/main/site/content/docs/getting-started/model-setup.md)、[Jellyfish 首个项目指南](https://raw.githubusercontent.com/Forget-C/Jellyfish/main/site/content/docs/guide/first-project.md)
- 工作流说明：[Jellyfish AGENTS.md](https://github.com/Forget-C/Jellyfish/blob/main/AGENTS.md)（公开页面）

**有证据的结论**

- 文档工作流是：创建项目 → 粘贴**章节原文** → 划分场次 → 在分镜画布准备参考与镜头描述 → 预检 → 生成。模型需在「管理 → 模型管理」添加供应商与凭据，并可**手动输入该供应商支持的模型名称**，为文本/图片/视频分设默认模型。提示词在镜头工作区编辑，也可使用模板库。
- **未在上述官方 README/使用文档中找到** Markdown、`VIDEO.md` 或 rea-video 包装的一键导入说明。
- **未在上述官方文档中找到**内置视频模型「H3」「MiniMax-H3」或「未审查版本」的支持声明、提示词语法或接口参数。公开可见的 MiniMax 相关讨论（例如 PR #8 页面）说的是把 MiniMax 作为**文本 LLM** 用于影视信息抽取，不能当作已交付的 H3 视频生成集成证据。
- `rea-video` 自己的复刻文档（capsule-cinema）把官方 MiniMax H3 当作**其自身**默认复刻模型，这与 Jellyfish 不是同一产品，不能外推为 Jellyfish 已支持。

**对本包的含义**：把各镜中英 T2I / I2V、角色与场景设定，按 UI 手工粘贴到项目资产和镜头提示词框；生成前由使用者自行配置可用的图像/视频模型。本文不编造 H3 采样参数、分辨率字段或 API 地址。

---

## 2. 原片客观技术记录（非剧情、非性化描写）

素材路径：`/workspace/reproduction-input/source.mp4`  
详细机器可读记录：`/workspace/reproduction-package/source_metadata.json`、`/workspace/reproduction-package/source_cut_candidates.md`

| 项 | 本机测得 | 方法 |
|---|---|---|
| 容器时长 | 30.000 s | ffprobe format.duration |
| 视频流时长 | 29.958333 s（719 帧，起始 0.041016 s） | ffprobe |
| 画面 | 720×1280，24 fps，H.264 yuv420p，竖屏 9:16 | ffprobe |
| 音频 | 存在：AAC LC，44100 Hz，立体声，30.000 s，约 130 kb/s | ffprobe |
| 音量 | mean -13.2 dB，max -0.1 dB（有能量，非空轨） | ffmpeg volumedetect |
| ≥0.4 s / -35 dB 静音段 | 未报告到（不代表无对白或已分轨） | ffmpeg silencedetect |
| 字幕/数据流、章节 | 无 | ffprobe |
| BPM、人声/BGM/音效分轨、花字/字幕时间轴 | **未测得**（未跑分离模型，未做频谱测速，未做 OCR/ASR；且禁止导出原片露骨字幕） | — |

**ffmpeg 场景变化候选**（`select='gt(scene,0.25)'` 与 `0.15` 结果相同；只是像素变化候选，可能切多或切少，**不是**已审定的镜头表）：

`4.083, 6.583, 8.291, 10.624, 13.041, 16.624, 19.208, 21.166, 22.208, 23.416, 25.499`（秒）

若把 0.000 与 30.000 算进去，候选段为 **12** 段，与下方改编采用的 **11** 镜设计网格不同。

**既有看片客观摘要**（执行者未自行观看原片；仅使用已提供的中性描述：约 30 秒，暖黄昏暗室内、半透明帘、浅景深、紧张反应与交叉剪辑）。粗略镜头顺序（约数秒，非 0.1 秒实测）：0–4 女主面部近景；4–6 手部插镜；6–8 女主仰角反应；8–10 男工作人员手臂中景；10–13 男工作人员侧脸近景；13–16 女主回话近景；16–18 帘另一侧两名人物中景；18–20 男工作人员中近景；20–21 丈夫中景；21–24 手部特写；24–30 男工作人员面部靠近。

改编 11 镜网格对齐该看片节奏，时间值为**设计值**，不是把上列候选或约数秒当作已验证切点。

---

## 3. 角色与场景一致性资产表

全部角色均为**虚构、25 岁以上的欧美成年人**。服装为正常全遮盖，禁止生成暴露或性感化造型。

### 3.1 角色设定

#### Char_A　Clara Voss　29　女主

- 中文外貌：Char_A Clara Voss，29岁虚构欧美成年女性，浅肤色、鼻梁细小雀斑，灰棕色波浪发低盘，榛绿眼，瘦削适中体型，鹅蛋脸，金色小耳钉。
- 中文服装（全场固定）：炭灰色高领美利奴毛衣、深色高腰长裤，细银吊坠收入领内，不露腰腹与胸口。
- English look: Char_A Clara Voss, 29, fictional adult Caucasian woman, fair skin, light freckles on the nose, ash-brown wavy hair in a low bun, hazel-green eyes, slim-average build, oval face, small gold stud earrings.
- English wardrobe (constant): charcoal merino turtleneck, dark high-waist trousers, a thin silver pendant tucked under the collar, no bare midriff or cleavage.
- 功能：失踪者（其姊）线索的发现者；近侧隔间。

#### Char_B　Marcus Hale　32　男工作人员

- 中文外貌：Char_B Marcus Hale，32岁虚构欧美成年男性，浅橄榄肤色，深棕短发侧分，棕色眼睛，淡青茬，精干适中体型，高鼻梁。
- 中文服装：浅石色长袖职员polo衫（领口闭合，左胸小诊所徽章）、黑色长裤、深色腰带，制服全遮盖。
- English look: Char_B Marcus Hale, 32, fictional adult man of European appearance, light olive skin, short dark-brown side-parted hair, brown eyes, light stubble, athletic-average build, straight nose.
- English wardrobe: stone long-sleeve staff polo with a closed collar and a small clinic badge on the chest, black trousers, dark belt, fully covering uniform.
- 功能：近侧隔间职员，悄悄递出证物，最后低声警告。

#### Char_C　Daniel Voss　31　丈夫

- 中文外貌：Char_C Daniel Voss，31岁虚构欧美成年男性，浅肤色，沙金色短发，蓝灰眼睛，刮净胡须，方下巴，中等体型。
- 中文服装：暗橄榄色长袖衬衫（第二颗纽扣起扣好）、米色休闲长裤、简单腕表，日常全遮盖。
- English look: Char_C Daniel Voss, 31, fictional adult Caucasian man, fair skin, short sandy-blond hair, blue-gray eyes, clean-shaven, square jaw, medium build.
- English wardrobe: muted olive long-sleeve button-down shirt fastened from the second button, beige chinos, a plain wristwatch, everyday fully covering clothes.
- 功能：帘另一侧，不知情或只部分知情，出声询问。

#### Char_D　Helen Ward　36　远侧职员

- 中文外貌：Char_D Helen Ward，36岁虚构欧美成年女性，浅肤色，赤褐色中长发低马尾，绿色眼睛，鹅蛋脸，体型适中，表情克制专业。
- 中文服装：与Char_B同款浅石色长袖职员polo衫（领口闭合，左胸小徽章）、黑色长裤，制服全遮盖，剪裁宽松适体。
- English look: Char_D Helen Ward, 36, fictional adult Caucasian woman, fair skin, shoulder-length auburn hair in a tidy low ponytail, green eyes, oval face, average build, composed professional expression.
- English wardrobe: matching stone long-sleeve staff polo with a closed collar and a small chest badge, black trousers, fully covering uniform, comfortable modest fit.
- 功能：陪在丈夫一侧，以正常问询拖住注意力。

#### Char_E　Maya Voss　33　仅照片资产（Prop_Photo_E）

- 中文外貌：Char_E Maya Voss，33岁虚构欧美成年女性，浅肤色，灰棕色直发齐肩，榛绿眼，鼻梁雀斑，方圆脸。不出镜表演、无对白，只出现在固定职员照中。
- 中文服装：浅石色长袖职员 polo 衫、黑色长裤，全遮盖。
- English look: Char_E Maya Voss, 33, fictional adult Caucasian woman, fair skin, ash-brown straight shoulder-length hair, hazel-green eyes, freckles on the nose, square-round face. Photo-only asset; no on-screen performance or dialogue.
- English wardrobe: stone long-sleeve staff polo and black trousers, fully covering.
- 固定照片 Prop_Photo_E：同一张职员半身/全身照，她端正站在与本场相同的半透明帘前，表情平静，全遮盖。Shot_02 对折递出、Shot_10 展开，必须是这一张，勿在各镜重新生成不同照片。

### 3.2 核心场景

- 日夜：**改编设定为夜**（原片光比偏暖、是否黄昏/夜在技术层未单独测得）。
- 中文环境：夜间私立诊所双隔间处置室，中央天花板滑轨垂下半透明米白色帘，近侧（镜头一侧）是Clara与Marcus的隔间，有深色扶手椅、侧几、叠好的亚麻毛巾；远侧帘后是Daniel与Helen的隔间，同样有椅子与暖壁灯；空间纵深窄，灯光低暖，窗外不可见或仅一线暗夜。
- English: night-time private clinic two-bay consultation room; a semi-transparent cream curtain hangs from a ceiling rail and divides the space; the near bay (camera side) holds Clara and Marcus, with a dark armchair, a side table and a folded linen towel; the far bay beyond the curtain holds Daniel and Helen, with a matching chair and a warm wall sconce; narrow depth, low warm light, no clear window or only a sliver of night.
- 关键道具：固定职员照 Prop_Photo_E（Char_E，对折的厚卡纸，递出时可背面朝上或对折，展开后必须仍是同一张）、侧几上的亚麻毛巾、帘轨与半透明帘、暖色壁灯。空间方位固定为「近侧=镜头侧=A+B / 远侧=帘后=C+D」。

### 3.3 画风锚点 Style Anchor（每条 T2I 末尾原样挂上）

- 中文：竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- English: vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.

---

## 4. 剧情结构、看点与音画节奏（改编设计，非原片复述）

**选定逻辑**：Clara 以夜间成对问诊为掩护，来到姊姊 Maya 失踪前最后出现的私立诊所。她坐在帘近侧。职员 Marcus 认出她的来意，把一张两日前拍摄的 Maya 职员照悄悄放到她手上。帘后，丈夫 Daniel 只以为这是一次加班后的保健问诊，出声问她是否还好；职员 Helen 在他身边正常接待。反转是固定职员照 Prop_Photo_E 证明 33 岁的 Maya 在失踪两年后、仍于两天前出现在这间房。高潮是 Marcus 靠近（职业距离的低语，不接触），用 4.8 秒告诉她：她还活着，午夜前离开，别提她名字。

1. **黄金前 3 秒 Hook（设计 00:00.0–00:03.0）**：Clara 面部近景，呼吸发浅，目光扫向帘影，像要开口又止住。后期叠加新写字幕（00:00.2–00:03.8，不由 T2I 生成画面内文字）：「失踪两年的姐姐，出现在两天前的照片里。」
2. **情绪转折（设计 00:04.0–00:08.0）**：一只手把折叠照片推入画面；Clara 仰角看见证物，压住声音。
3. **冲突交叉（设计 00:16.0–00:21.0）**：切到帘后 Daniel 关切询问，再切回近侧 Marcus 示意她先应付，Daniel 又追问一句「好了吗」。
4. **高潮（设计 00:21.0–00:30.0）**：手部特写展开同一张 Prop_Photo_E；Marcus 靠近，在 00:24.6–00:29.4 用 4.8 秒低声说完警告，前后留气口。

**剪辑节奏（设计）**：前 16 秒近侧线索，16 秒后开始隔帘交叉剪辑，最后 6 秒不切走、用靠近完成压迫感。转场以直切为主，帘影作为空间线索。

**新作声音建议（非原片实测）**

- BGM：无歌词低频悬疑，建议 **72 BPM**；00:00.0 极轻进入，00:16.0 弦乐略抬，00:24.0–00:30.0 压到几乎只有持续低音，00:30.0 可硬收。
- 建议 SFX 绝对时间见各镜；不要用原片音轨。
- 新作字幕时间轴（仅 Hook + 设计对白，无原片字幕）见 `/workspace/reproduction-package/adapted_dialogue_zh.srt`。Hook 为 00:00.2–00:03.8，与后续对白无重叠；后期也可把 Hook 与对白分成两条叠加轨。中英对白各写一版含义对应的台词，后期只选一种语言配音，不要双语叠说。

---

## 5. 逐镜改编剧本（11 镜连续，设计总长 30.0 s）

使用说明：先用 T2I 出首帧（可把角色定装图作为参考），再把首帧 + I2V 做图生视频。提示词末尾必须带完整 Style Anchor。Jellyfish 中请手工粘贴，不要当作宏指令执行。

### Shot_01　`00:00.0 – 00:04.0`（时长：4.0s）

- **景别与运镜**：面部近景；固定机位，几乎不可察的微幅稳定器呼吸。
- **出场角色与台词**：Char_A。台词：无。情绪/语气：压抑、警觉，欲言又止。
- **首帧 T2I（中）**：Char_A Clara Voss，29岁虚构欧美成年女性，浅肤色、鼻梁细小雀斑，灰棕色波浪发低盘，榛绿眼，瘦削适中体型，鹅蛋脸，金色小耳钉；炭灰色高领美利奴毛衣、深色高腰长裤，细银吊坠收入领内，不露腰腹与胸口；坐在近侧深色扶手椅上，肩背微僵，头略偏，榛绿眼睛扫向画面右侧虚化的半透明帘，嘴唇抿紧，不上妆艳色；画面中不要出现任何字幕、标题或文字；夜间私立诊所双隔间处置室，中央天花板滑轨垂下半透明米白色帘，近侧（镜头一侧）是Clara与Marcus的隔间，有深色扶手椅、侧几、叠好的亚麻毛巾；远侧帘后是Daniel与Helen的隔间，同样有椅子与暖壁灯；空间纵深窄，灯光低暖，窗外不可见或仅一线暗夜，暖壁灯在她颊侧留下小高光；竖屏面部近景，双眼位于画面中上，浅景深背景是帘褶；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_A Clara Voss, 29, fictional adult Caucasian woman, fair skin, light freckles on the nose, ash-brown wavy hair in a low bun, hazel-green eyes, slim-average build, oval face, small gold stud earrings; charcoal merino turtleneck, dark high-waist trousers, a thin silver pendant tucked under the collar, no bare midriff or cleavage; seated in the near-bay dark armchair, shoulders slightly tight, head turned a little, hazel-green eyes flick toward the soft-focus semi-transparent curtain at frame right, lips pressed shut, no glamorous makeup; do not render any on-screen text, captions or titles; night-time private clinic two-bay consultation room; a semi-transparent cream curtain hangs from a ceiling rail and divides the space; the near bay (camera side) holds Clara and Marcus, with a dark armchair, a side table and a folded linen towel; the far bay beyond the curtain holds Daniel and Helen, with a matching chair and a warm wall sconce; narrow depth, low warm light, no clear window or only a sliver of night, a warm sconce leaves a small highlight on her cheek; vertical close-up of the face, eyes in the upper third, curtain folds fall away in shallow focus; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：目光从镜头前方极慢移向右侧帘影，眨眼一次，喉头轻轻滚动，胸腔只有很浅的呼吸，机位几乎不动。
- **I2V（EN）**：Her gaze drifts very slowly from near-lens toward the curtain at right; one blink; a slight swallow; shallow breathing only; camera almost locked.
- **音频与卡点（设计）**：BGM 72 BPM 极弱进入。00:01.2 极轻椅背衣料摩擦。无人声。后期字幕（新写，非原片，T2I/I2V 均不生成该文字）：00:00.2–00:03.8「失踪两年的姐姐，出现在两天前的照片里。」

### Shot_02　`00:04.0 – 00:06.0`（时长：2.0s）

- **景别与运镜**：手部特写插镜；固定机位。
- **出场角色与台词**：Char_B 的手（可带 Char_A 手掌入画边缘）。台词：无。
- **首帧 T2I（中）**：Char_B Marcus Hale，32岁虚构欧美成年男性，浅橄榄肤色，深棕短发侧分，棕色眼睛，淡青茬，精干适中体型，高鼻梁 的手与前臂，浅石色长袖职员polo衫（领口闭合，左胸小诊所徽章）、黑色长裤、深色腰带，制服全遮盖 的长袖下摆与闭合袖口清晰可见；一只干燥、干净的手把固定道具 Prop_Photo_E（Char_E 的同一张对折职员照，勿另生成不同照片）沿叠好的亚麻毛巾边缘推向另一只静止的手掌（Char_A Clara Voss，29岁虚构欧美成年女性，浅肤色、鼻梁细小雀斑，灰棕色波浪发低盘，榛绿眼，瘦削适中体型，鹅蛋脸，金色小耳钉 的手，袖口为炭灰高领毛衣）；动作是递物，不是抚摸；近侧隔间侧几，暖钨丝灯，浅景深；竖屏手部特写，毛巾与卡片占下三分之二；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Hands and forearm of Char_B Marcus Hale, 32, fictional adult man of European appearance, light olive skin, short dark-brown side-parted hair, brown eyes, light stubble, athletic-average build, straight nose, the closed cuff of stone long-sleeve staff polo with a closed collar and a small clinic badge on the chest, black trousers, dark belt, fully covering uniform clearly visible; a dry, clean hand slides Prop_Photo_E (the same folded Char_E staff photograph used throughout, do not generate a different photo) along a folded linen towel toward a still palm belonging to Char_A Clara Voss, 29, fictional adult Caucasian woman, fair skin, light freckles on the nose, ash-brown wavy hair in a low bun, hazel-green eyes, slim-average build, oval face, small gold stud earrings in the charcoal turtleneck cuff; the action is passing an object, not caressing; near-bay side table, warm tungsten, shallow focus; vertical close-up of the hands, towel and card occupying the lower two-thirds; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：卡片沿毛巾边缘向前滑动约一掌距离，接收的手指只收拢卡住纸角，没有多余动作。
- **I2V（EN）**：The card slides about a hand’s length along the towel; the receiving fingers close only enough to catch the corner; no extra motion.
- **音频与卡点（设计）**：BGM 维持。00:04.5 短促纸卡摩擦声。无人声。

### Shot_03　`00:06.0 – 00:08.0`（时长：2.0s）

- **景别与运镜**：女主仰角近景（镜头略低于下颌）；微推。
- **出场角色与台词**：Char_A。「这是她？」（气声、极短）。语气：震惊但立刻压住。
- **首帧 T2I（中）**：Char_A Clara Voss，29岁虚构欧美成年女性，浅肤色、鼻梁细小雀斑，灰棕色波浪发低盘，榛绿眼，瘦削适中体型，鹅蛋脸，金色小耳钉；炭灰色高领美利奴毛衣、深色高腰长裤，细银吊坠收入领内，不露腰腹与胸口；下颌微抬，眼睛睁大却不敢抬头看远，视线落在画框下方自己的手（手可在画面底部虚掉），暖光从上方壁灯打下，鼻翼有薄汗高光但不色情化；近侧隔间，帘在背景上方成浅色条带；竖屏略仰角面部近景；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_A Clara Voss, 29, fictional adult Caucasian woman, fair skin, light freckles on the nose, ash-brown wavy hair in a low bun, hazel-green eyes, slim-average build, oval face, small gold stud earrings; charcoal merino turtleneck, dark high-waist trousers, a thin silver pendant tucked under the collar, no bare midriff or cleavage; chin slightly lifted, eyes widened but she dares not look far, gaze dropping toward her own hands at the bottom edge (hands may be softly out of focus), warm sconce light from above, a little sheen on the nose without sexualization; near bay, the curtain is a pale band in the upper background; vertical slightly low-angle facial close-up; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：瞳孔微缩，吸一口气又马上忍住，嘴唇刚刚张开吐出气声问句，镜头极短向前推 3–5%。
- **I2V（EN）**：Pupils tighten; she draws a breath and holds it; lips part only enough for a whispered question; camera eases in 3–5%.
- **音频与卡点（设计）**：00:06.4–00:07.6 Char_A 气声对白。BGM 不变。

### Shot_04　`00:08.0 – 00:10.0`（时长：2.0s）

- **景别与运镜**：男工作人员手臂与侧腰中景；固定，肩高。
- **出场角色与台词**：Char_B（Char_A 可在画面边缘出一小块肩）。台词：无。语气：谨慎、职业。
- **首帧 T2I（中）**：Char_B Marcus Hale，32岁虚构欧美成年男性，浅橄榄肤色，深棕短发侧分，棕色眼睛，淡青茬，精干适中体型，高鼻梁；浅石色长袖职员polo衫（领口闭合，左胸小诊所徽章）、黑色长裤、深色腰带，制服全遮盖；身体侧对镜头，右臂刚收回，左手仍落在身侧，姿态是站在椅旁的职员，不俯身贴靠；近侧隔间，半透明帘在他身后形成竖向光带，壁灯勾出袖线；竖屏中景，构图留出右侧帘；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_B Marcus Hale, 32, fictional adult man of European appearance, light olive skin, short dark-brown side-parted hair, brown eyes, light stubble, athletic-average build, straight nose; stone long-sleeve staff polo with a closed collar and a small clinic badge on the chest, black trousers, dark belt, fully covering uniform; body angled to camera, right arm just finishing a withdraw, left hand at his side, a staff member standing beside a chair, not leaning into anyone; near bay, the semi-transparent curtain is a vertical band of light behind him, sconce tracing the sleeve; vertical mid-shot, curtain held at frame right; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：收回的前臂继续收到腰侧，手指收拢，头微微转向帘的方向，确认对面没有靠近。
- **I2V（EN）**：The withdrawing arm settles at his waist, fingers closing; his head turns slightly toward the curtain, checking that no one is approaching.
- **音频与卡点（设计）**：00:08.8 极轻衣袖布料声。无人声。BGM 维持。

### Shot_05　`00:10.0 – 00:13.0`（时长：3.0s）

- **景别与运镜**：男工作人员侧脸近景；固定。
- **出场角色与台词**：Char_B。「别出声。」语气：极低、短促、命令但并不凶。
- **首帧 T2I（中）**：Char_B Marcus Hale，32岁虚构欧美成年男性，浅橄榄肤色，深棕短发侧分，棕色眼睛，淡青茬，精干适中体型，高鼻梁；浅石色长袖职员polo衫（领口闭合，左胸小诊所徽章）、黑色长裤、深色腰带，制服全遮盖；头转向画面左侧（朝向椅上的 Clara），侧脸为主，眼神压低，嘴唇靠近但与对面保持职业距离，背景是虚化暖墙与一缕帘边；竖屏侧脸近景，耳朵与下颌线清晰；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_B Marcus Hale, 32, fictional adult man of European appearance, light olive skin, short dark-brown side-parted hair, brown eyes, light stubble, athletic-average build, straight nose; stone long-sleeve staff polo with a closed collar and a small clinic badge on the chest, black trousers, dark belt, fully covering uniform; head turned toward frame left (toward seated Clara), profile dominant, eyes lowered, mouth close but still at a professional distance, soft warm wall and a sliver of curtain in the background; vertical close-up profile, ear and jawline sharp; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：下颌几乎不动，只嘴角开合说出三个字，眼睛朝帘的方向极快扫一眼再回来。
- **I2V（EN）**：Jaw almost still; lips move just enough for three short words; eyes flick once toward the curtain and back.
- **音频与卡点（设计）**：00:10.6–00:12.2 Char_B 低语。BGM 极弱垫底。

### Shot_06　`00:13.0 – 00:16.0`（时长：3.0s）

- **景别与运镜**：女主回话近景；固定，平视略偏。
- **出场角色与台词**：Char_A。「她还在这儿？」语气：急切、压在喉咙里，不敢抬音量。
- **首帧 T2I（中）**：Char_A Clara Voss，29岁虚构欧美成年女性，浅肤色、鼻梁细小雀斑，灰棕色波浪发低盘，榛绿眼，瘦削适中体型，鹅蛋脸，金色小耳钉；炭灰色高领美利奴毛衣、深色高腰长裤，细银吊坠收入领内，不露腰腹与胸口；身体仍坐直，头微转向左侧工作人员方向，眉心收紧，眼睛湿润但无泪落下，下唇轻咬又放开；近侧隔间暖光，帘在右后方虚化；竖屏面部近景；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_A Clara Voss, 29, fictional adult Caucasian woman, fair skin, light freckles on the nose, ash-brown wavy hair in a low bun, hazel-green eyes, slim-average build, oval face, small gold stud earrings; charcoal merino turtleneck, dark high-waist trousers, a thin silver pendant tucked under the collar, no bare midriff or cleavage; still sitting upright, head turning slightly toward the staff member at left, brow tight, eyes shining but no tears falling, lower lip caught then released; warm near-bay light, curtain soft at rear right; vertical facial close-up; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：头再偏一点，低声问完后立刻把声音咽回去，眼神在对方与自己手中卡片之间短暂往返。
- **I2V（EN）**：She turns a little more, finishes the whispered question, then swallows the sound; her eyes bounce once between him and the card in her hands.
- **音频与卡点（设计）**：00:13.5–00:15.4 Char_A 低声对白。BGM 仍弱。

### Shot_07　`00:16.0 – 00:18.0`（时长：2.0s）

- **景别与运镜**：帘另一侧双人中景；固定，透过半透明帘或从帘缝看入。
- **出场角色与台词**：Char_C、Char_D。Char_C：「Clara，你还好吗？」语气：关切、正常音量，隔着帘略闷。Char_D 无台词，只作倾听的职业站姿。
- **首帧 T2I（中）**：Char_C Daniel Voss，31岁虚构欧美成年男性，浅肤色，沙金色短发，蓝灰眼睛，刮净胡须，方下巴，中等体型，暗橄榄色长袖衬衫（第二颗纽扣起扣好）、米色休闲长裤、简单腕表，日常全遮盖，坐在远侧隔间椅子上，身体微转向帘，抬头说话；身旁站着 Char_D Helen Ward，36岁虚构欧美成年女性，浅肤色，赤褐色中长发低马尾，绿色眼睛，鹅蛋脸，体型适中，表情克制专业，与Char_B同款浅石色长袖职员polo衫（领口闭合，左胸小徽章）、黑色长裤，制服全遮盖，剪裁宽松适体，双手自然交叠在身前，保持一步距离；两人全遮盖、姿态端正；半透明帘占据画面前景一侧，后面暖壁灯把两个人影打成轻度朦胧；竖屏双人中景；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_C Daniel Voss, 31, fictional adult Caucasian man, fair skin, short sandy-blond hair, blue-gray eyes, clean-shaven, square jaw, medium build, muted olive long-sleeve button-down shirt fastened from the second button, beige chinos, a plain wristwatch, everyday fully covering clothes, seated in the far-bay chair, torso turned toward the curtain, looking up to speak; beside him stands Char_D Helen Ward, 36, fictional adult Caucasian woman, fair skin, shoulder-length auburn hair in a tidy low ponytail, green eyes, oval face, average build, composed professional expression, matching stone long-sleeve staff polo with a closed collar and a small chest badge, black trousers, fully covering uniform, comfortable modest fit, hands loosely folded in front, one step of distance kept; both fully clothed, posture formal; the semi-transparent curtain occupies one foreground edge, a warm sconce mildly veils both figures; vertical two-shot mid-shot; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：Daniel 略抬下颌问完一句，Helen 轻轻侧头表示在听，帘纱只有极弱晃动。
- **I2V（EN）**：Daniel lifts his chin slightly through the question; Helen tilts her head to show she is listening; the curtain gauze barely stirs.
- **音频与卡点（设计）**：00:16.0 BGM 弦乐轻轻抬一层。00:16.3 帘环或布面极轻一响。00:16.5–00:17.8 Char_C 隔帘问话（略加闷声）。

### Shot_08　`00:18.0 – 00:20.0`（时长：2.0s）

- **景别与运镜**：男工作人员中近景；固定。
- **出场角色与台词**：Char_B。「先应他。」语气：气声，催促但压住。
- **首帧 T2I（中）**：Char_B Marcus Hale，32岁虚构欧美成年男性，浅橄榄肤色，深棕短发侧分，棕色眼睛，淡青茬，精干适中体型，高鼻梁；浅石色长袖职员polo衫（领口闭合，左胸小诊所徽章）、黑色长裤、深色腰带，制服全遮盖；面向镜头略偏，目光越过近处指向帘的方向，一只手在身侧做极小的下压手势（示意小声），表情严肃；近侧隔间，帘在背景成柔光幕；竖屏中近景，胸部以上；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_B Marcus Hale, 32, fictional adult man of European appearance, light olive skin, short dark-brown side-parted hair, brown eyes, light stubble, athletic-average build, straight nose; stone long-sleeve staff polo with a closed collar and a small clinic badge on the chest, black trousers, dark belt, fully covering uniform; turned slightly toward camera, eyes looking past the near space toward the curtain, one hand at his side making a tiny downward “keep it down” gesture, expression serious; near bay, curtain as a soft backdrop; vertical medium close-up, chest up; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：下压手势完成，嘴唇几乎不动地吐出三个字，眼睛始终盯着帘。
- **I2V（EN）**：The downward hand cue finishes; lips barely move for three words; his eyes stay on the curtain.
- **音频与卡点（设计）**：00:18.4–00:19.5 Char_B 气声。BGM 保持抬高后的一层。

### Shot_09　`00:20.0 – 00:21.0`（时长：1.0s）

- **景别与运镜**：丈夫中景；固定，切得干脆。
- **出场角色与台词**：Char_C。「好了吗？」语气：不耐但仍然正常，一句问完即切走。
- **首帧 T2I（中）**：Char_C Daniel Voss，31岁虚构欧美成年男性，浅肤色，沙金色短发，蓝灰眼睛，刮净胡须，方下巴，中等体型；暗橄榄色长袖衬衫（第二颗纽扣起扣好）、米色休闲长裤、简单腕表，日常全遮盖；独自坐在远侧隔间（Helen 可在画面边缘虚掉或不入画），身体前倾一寸，看向帘，眉头微皱；暖壁灯，帘作为前景虚影；竖屏单人中景；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_C Daniel Voss, 31, fictional adult Caucasian man, fair skin, short sandy-blond hair, blue-gray eyes, clean-shaven, square jaw, medium build; muted olive long-sleeve button-down shirt fastened from the second button, beige chinos, a plain wristwatch, everyday fully covering clothes; seated alone in the far bay (Helen may be soft at the edge or absent), leaning forward an inch, looking at the curtain, brow faintly creased; warm sconce, curtain as a soft foreground veil; vertical single mid-shot; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：下颌一动，迅速问出短句，身体几乎还没前倾完就被切走。
- **I2V（EN）**：His jaw moves for a short question; the lean is barely started before the cut.
- **音频与卡点（设计）**：00:20.1–00:20.8 Char_C 短问句（隔帘闷声）。本镜仅 1.0s，对白必须短。

### Shot_10　`00:21.0 – 00:24.0`（时长：3.0s）

- **景别与运镜**：手部特写；固定，略俯。
- **出场角色与台词**：Char_A 的双手。台词：无。情绪：确认证据时的僵住。
- **首帧 T2I（中）**：Char_A Clara Voss，29岁虚构欧美成年女性，浅肤色、鼻梁细小雀斑，灰棕色波浪发低盘，榛绿眼，瘦削适中体型，鹅蛋脸，金色小耳钉 的双手，炭灰毛衣袖口可见；正在把对折的 Prop_Photo_E 翻开（必须仍是 Shot_02 递出的同一张，勿另生成不同照片），照片中为 Char_E Maya Voss，33岁虚构欧美成年女性，浅肤色，灰棕色直发齐肩，榛绿眼，鼻梁雀斑，方圆脸，穿浅石色长袖职员 polo 衫与黑色长裤，端正站在同一半透明帘前，全遮盖；侧几与亚麻毛巾垫在下面，暖灯从斜上打下纸面纹理；竖屏略俯手部特写；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Hands of Char_A Clara Voss, 29, fictional adult Caucasian woman, fair skin, light freckles on the nose, ash-brown wavy hair in a low bun, hazel-green eyes, slim-average build, oval face, small gold stud earrings, charcoal turtleneck cuffs visible, unfolding Prop_Photo_E, the same folded card from Shot_02 (do not generate a different photograph); the photo shows Char_E Maya Voss, 33, fictional adult Caucasian woman, fair skin, ash-brown straight shoulder-length hair, hazel-green eyes, freckles on the nose, square-round face, wearing a stone long-sleeve staff polo and black trousers, standing upright in front of the same semi-transparent curtain, fully covering; linen towel on the side table under the card, warm light raking the paper texture; vertical slightly high-angle close-up of the hands; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：拇指把折页揭开至完全摊平，双手随之停住，不再发抖或抚摸，只让照片在灯下停稳。
- **I2V（EN）**：A thumb unfolds the card flat; both hands then freeze, no fidgeting, holding the photo steady in the light.
- **音频与卡点（设计）**：00:21.5 纸页揭开声。BGM 略收，给纸声让位。无人声。

### Shot_11　`00:24.0 – 00:30.0`（时长：6.0s）

- **景别与运镜**：男工作人员面部中近景转为更近；缓慢推镜（面部靠近是因他上半身前移半步 + 镜头推近，保持职业距离，不接触、不贴脸）。
- **出场角色与台词**：Char_B，Clara 可在虚化前景出现肩或头发边缘但不是身体接触。中文台词：「她还活着。午夜前离开。别提她名字。」英文台词：“She's alive. Leave before midnight. Don't say her name.” 语气：低语、平稳、郑重。后期只选其中一种语言配音，不要双语同时说。
- **首帧 T2I（中）**：Char_B Marcus Hale，32岁虚构欧美成年男性，浅橄榄肤色，深棕短发侧分，棕色眼睛，淡青茬，精干适中体型，高鼻梁；浅石色长袖职员polo衫（领口闭合，左胸小诊所徽章）、黑色长裤、深色腰带，制服全遮盖；站在近侧隔间，上身刚开始前倾但与坐着的人仍隔开一臂以上，表情冷静严肃，视线略向下对着 Clara 的耳侧方向而不是嘴唇特写；暖壁灯在他额角与徽章上有小高光，背景帘纱更深；竖屏中近景，头肩位于中上；竖屏9:16，写实电影感，暖钨丝夜灯，浅景深，半透明帘子分隔空间，细腻皮肤质感，自然胶片颗粒，克制构图，非时尚大片，无夸张美颜，全遮盖日常/制服服装，无暴露。
- **首帧 T2I（EN）**：Char_B Marcus Hale, 32, fictional adult man of European appearance, light olive skin, short dark-brown side-parted hair, brown eyes, light stubble, athletic-average build, straight nose; stone long-sleeve staff polo with a closed collar and a small clinic badge on the chest, black trousers, dark belt, fully covering uniform; standing in the near bay, torso just beginning to lean in but still more than an arm’s length from the seated person, expression calm and serious, looking slightly downward toward Clara’s ear line rather than a mouth close-up; warm sconce highlights his temple and badge, the curtain darker behind; vertical medium close-up, head and shoulders in the upper center; vertical 9:16, photorealistic cinematic still, warm tungsten night interior, shallow depth of field, semi-transparent curtain dividing the room, natural skin texture, fine film grain, restrained composition, not a fashion editorial, no heavy beauty filter, fully clothed modest wardrobe, no nudity.
- **I2V（中）**：六秒内他只前移半步，头略低，在约 4.8 秒内低声说完警告并前后留气口；镜头同步慢推至更近的面部，不越过职业距离，他始终不伸手。说完后停住，画面不切走。
- **I2V（EN）**：Over six seconds he takes only a half step forward, head lowering slightly, and whispers the warning in about 4.8 seconds with brief pauses before and after; the camera pushes in with him to a closer face, never crossing professional distance, and he never reaches out. He holds still at the end; no cutaway.
- **音频与卡点（设计）**：00:24.6–00:29.4 Char_B 低语 4.8 秒（前后留气口）。后期只选中文「她还活着。午夜前离开。别提她名字。」或英文 “She's alive. Leave before midnight. Don't say her name.” 其中一种配音，不要双语叠说。00:25.0 极轻落步。BGM 收成持续低音。00:29.6 可淡到几乎无声，00:30.0 结束。

---

## 6. 自检

- 11 镜时间轴连续无间隙：0.0–4.0–6.0–8.0–10.0–13.0–16.0–18.0–20.0–21.0–24.0–30.0，合计 30.0s，末镜 6.0s。
- 每镜均含：镜号与设计时间、景别运镜、角色/改写台词/语气、完整中英 T2I（角色外貌+服装+动作+场景+构图+Style Anchor）、中英 I2V（只写动态）、绝对秒数声音指令。
- 无性刺激动作、无暴露服装、无原片字幕摘录；对白为新写且长度按镜长控制。
- 未声称 rea-video 已运行；未声称 Jellyfish/H3 可一键导入本 Markdown。

配套文件：`/workspace/reproduction-package/VIDEO.md`（本地改编索引，非 rea-video 产物）、`/workspace/reproduction-package/adapted_dialogue_zh.srt`（新作 Hook + 对白字幕）、`/workspace/reproduction-package/source_metadata.json`、`/workspace/reproduction-package/source_cut_candidates.md`、`/workspace/reproduction-package/shot_board.json`、`/workspace/reproduction-package.zip`。
