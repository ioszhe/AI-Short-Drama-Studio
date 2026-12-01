#!/usr/bin/env node
/**
 * _h3img.mjs — 给分镜生成 H3 Image 官方格式的英文静帧提示词，一次性写入 prompts-h3img.json
 * 用法：node tools/_h3img.mjs
 * 规则来源：src/services/ai/h3ImagePrompt.ts（SYSTEM 规范 + validate 校验）
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// ---- 一句话描述：该镜静帧里所有物件 ----
const SHOT_FACTS = [
  ['shot1', 'an over-the-shoulder cinematic shot on grey concrete ground, the lower-left foreground holding a white-hooded figure seen from behind and out of focus, in the mid-ground a short-haired young woman lying prone on the ground with dark red blood at the corner of her mouth and along her right cheek, arms braced to both sides, legs spread apart, behind her a muscular naked man straddling her lower back with both hands pressing her down, she looks up toward the white-clad figure with a pained expression, white crosswalk markings and a spreading pool of blood on the ground, outdoor overcast diffuse light, cold grey grading with crushed blacks, cinematic shallow depth of field with soft foreground bokeh', ''],
  ['shot2', 'a wide static empty shot looking out through a window boarded up with two dark planks nailed diagonally, grey overcast city rooftops beyond, a distant chimney releasing black smoke, still raindrops covering the glass, two translucent white sheer curtains hanging on either side, cold low-saturation palette, medium telephoto, shallow depth of field, no outlines or cel shading', ''],
  ['shot3', 'a medium eye-level interior shot of a dim living room, a heavyset middle-aged man with thinning dark hair slumped on a grey fabric sofa, a stained white T-shirt stretched over his belly and dark shorts, a beer can held loosely in his right hand resting on his thigh, faint red bruises on his cheek and around one eye, eyes half closed, brow furrowed, mouth slightly open mid-sentence as he speaks, a plain grey wall behind him, a plaid cushion at his left, low-saturation dark cinematic grading, realistic skin pores and fabric weave', ''],
  ['shot4', 'a ruined city street under overcast diffuse cool light, a shirtless muscular man with a vertical stitched scar down his back facing away from the camera in the near foreground, mid-ground in the distance a young woman with long hair in a short white puff-sleeve dress standing still, glass-curtain-wall towers and shop signs on both sides, rubble and an abandoned car on the ground, shallow depth of field, cold teal-grey grade, film grain', ''],
  ['shot5', 'a crosswalk on a city street seen in a slight high-angle over-the-shoulder framing with a blurred shoulder in the lower-left foreground, a muscular shirtless man kneeling and tearing at the black long-sleeved top with orange stripes of a woman lying on her back, her dark long hair spread on the ground, blurred pedestrians and grey buildings behind, distant skyline, overcast scattered light with soft shadowless illumination, cool blue-grey cinematic grading, shallow depth of field', ''],
  ['shot6', 'an outdoor daytime close-up of a young woman in a white cotton top, both hands clasped over her mouth as she sobs, brows tightly furrowed, eyes squeezed shut with tears streaming down her cheeks, her mid-length slightly messy hair catching a soft rim of light, a blurred city-building background dissolved into large-aperture bokeh, realistic photographic texture with visible skin pores and tear reflections', ''],
  ['shot7', 'an outdoor city crosswalk in a medium slightly high-angle shot, a muscular shirtless man kneeling behind a short-haired woman lying face-down, both hands pressing down firmly on her back, his head lowered as he looks down at her, the woman lying still with her eyes closed, a heart-shaped wound in the centre of her back with dark red blood spreading outward along the skin, a blurred figure in a white hoodie facing away in the left foreground, overcast soft light, glossy skin with sweat sheen, worn ground texture and blood stains', ''],
  ['shot8', 'a city commercial street at ground-level low angle, a young woman in red thin-strap lingerie lying face-down in the foreground, bare smooth back, dark red blood pooling on the pavement around her, slightly left in the mid-ground a young woman in a short white puff-sleeve dress kneeling with both hands over her mouth in terror, to the right in the background a shirtless man facing away, a white hanging shop sign reading "CLOSED" in the distance, overcast soft light, dark cinematic grading, large-aperture background blur, smooth flawless skin, horizontal 16:9 framing', ''],
  ['shot9', 'a near shot at a slight high angle, the foreground holding a bare-backed woman lying prone and out of focus with a torn open wound and dark red blood on her back, her left hand in a black fingerless glove braced on the grey tiled ground, mid-background a young woman in a short white puff-sleeve dress kneeling on the tiles, her right hand reaching toward the prone figure and her left hand covering her mouth, eyes wide with fearful tears and brows furrowed, spreading bloodstains on the ground, shallow depth of field with the kneeling woman in sharp focus, realistic photographic texture', ''],
  ['shot10', 'an over-the-shoulder medium shot at eye level, the back of a dark-brown short-haired head out of focus filling the left quarter of the foreground, slightly right in the mid-ground a short-haired woman in her twenties, bare upper body, heavy bright red blood dripping below her abdomen, head lowered with dark hair hanging over her face and shoulders drawn slightly forward, an overcast American city street behind with grey buildings, a traffic-signal pole, white asphalt markings and blurred distant cars, overcast diffuse light, low-saturation cool grading with teal-grey shadows, large-aperture shallow depth of field, clear foreground defocus', ''],
]

// ---- 第 8 镜尾帧（图生图：给首帧图，只改动作结束状态，不写时间轴）----
const END_PROMPT = `A single cinematic still frame. A city commercial street at ground level, low angle, horizontal 16:9. In the foreground the young woman in red thin-strap lingerie now lies still face-down in a slack, settled pose, her arms loose at her sides and her head turned to one side with dark hair spilling across the pavement, a dark red blood pool fully spread and soaked into the concrete around her body. Slightly left in the mid-ground the young woman in the short white puff-sleeve dress has dropped to her knees and now covers her face with both hands, shoulders raised and head bowed, body folded forward in grief. At the right edge of the background the shirtless man is still standing with his back turned, motionless. Grey city buildings, a traffic-signal pole and white asphalt markings fill the depth behind them, a white hanging shop sign reading "CLOSED" on a distant facade. Match the people to <Picture 1> and <Picture 2> for face, hair, wardrobe and body type, and the location to <Picture 3> for spatial layout, set dressing, materials and light direction. Overcast soft light, flat shadowless illumination, low-saturation dark cinematic grade with warm skin against cool concrete, large-aperture shallow depth of field, pavement grain and glossy wet blood highlights rendered with physical accuracy.`
const SHOT_TEXT = { shot8: ['CLOSED'] }

// ---- 参考图槽位 = 画布 char1/char2/scene 的英文名（供人工核对）----
// refs 用结构化槽位：n=人物数（char/char2），s=是否有场景图
const REF_SLOTS = {
  shot1: { n: 2, s: 1 }, shot2: { n: 0, s: 1 }, shot3: { n: 1, s: 1 }, shot4: { n: 2, s: 1 },
  shot5: { n: 2, s: 1 }, shot6: { n: 1, s: 1 }, shot7: { n: 2, s: 1 }, shot8: { n: 2, s: 1 },
  shot9: { n: 2, s: 1 }, shot10: { n: 1, s: 1 },
}

const REF_NOTE = {
  shot1: "the shirtless muscular man and the prone injured woman, plus the street-ground location (the white-hoodie observer stays an unbound blurred figure)",
  shot2: "the boarded interior window location only (pure empty shot; the speaker's lines moved to the next shot)",
  shot3: "the heavyset middle-aged couch man, plus the interior-room-with-window location",
  shot4: "the shirtless scarred man and the white-dress standing woman, plus the ruined-street location",
  shot5: "the shirtless scarred man and the injured woman in the black striped top, plus the crosswalk location",
  shot6: "the white-dress crying woman, plus the blurred city-street location",
  shot7: "the shirtless muscular man and the injured woman on the ground, plus the street-ground location",
  shot8: "the injured woman lying on the ground and the white-dress crying woman, plus the street-ground location",
  shot9: "the prone injured woman and the white-dress kneeling woman, plus the tiled-ground location",
  shot10: "the standing red-eyed woman, plus the street-ground location",
}

// shot2（空镜）：台词已并到镜3（同一说话人台词集中一个分镜，避免跨镜 TTS 音色漂），
// 纯场景单图，不走 compose 的人物匹配句式
const OVERRIDES = {
  shot2: `A single cinematic still frame. A wide static empty shot looking out through a window boarded up with two dark planks nailed diagonally, grey overcast city rooftops beyond, a distant chimney releasing a column of black smoke, still raindrops beading the glass, two translucent white sheer curtains hanging motionless on either side, cold low-saturation palette. Wide framing through the window opening, the boarded frame acting as a picture-within-a-picture, foreground boards sharply resolved while the rooftops and chimney fall softly out of focus, glass droplets catching the flat light. The frame holds only the window, the rooftops and the smoke column. Match the location to <Picture 1> for spatial layout, set dressing, materials and light direction; keep every external detail faithful to what is visible in the reference. Light and grade: Overcast diffuse light, cold low saturation, medium telephoto compression with soft background falloff.`,
}

// ---- 组装：三句话结构（主体/画面 → 构图光线 → 参考图锚定）----
function compose(facts, tag, refs, screens) {
  const parts = [`A single cinematic still frame. ${cap(facts)}.`]
  if (FRAME[tag]) parts.push(`${FRAME[tag]}.`)
  /* 参考图存在时按槽位引用：编号与画布 char1/char2/scene 顺序一致 */
  const chars = (REF_SLOTS[tag] || {}).n || 0
  const hasScene = !!(REF_SLOTS[tag] || {}).s
  if (chars) {
    const pics = Array.from({ length: chars }, (_, i) => `<Picture ${i + 1}>`).join(' and ')
    const sceneIdx = chars + 1
    const loc = hasScene
      ? `, and the location to <Picture ${sceneIdx}> for spatial layout, set dressing, materials and light direction`
      : ''
    parts.push(`Match the people to ${pics} for face, hair, wardrobe and body type${loc}, keeping every visible detail faithful to the references.`)
  } else if (hasScene) {
    parts.push('Match the location to <Picture 1> for spatial layout, set dressing, materials and light direction, keeping every visible detail faithful to the reference.')
  }
  if (LIGHT[tag]) parts.push(`Light and grade: ${LIGHT[tag]}.`)
  if (screens.length) {
    parts.push(`Visible on-screen text reads "${screens.join('" and "')}", reproduced exactly and legibly.`)
  }
  return parts.join(' ')
}

const LIGHT = {
  shot1: 'Overcast diffuse daylight, cold grey low-saturation grade with crushed blacks',
  shot2: 'Overcast diffuse light, cold low saturation, medium telephoto compression with soft background falloff',
  shot3: 'Soft dim ambient interior light from the front-left, low-saturation dark cinematic grade, centred composition',
  shot4: 'Overcast diffuse cool light, cold blue-grey grade, film grain, shallow depth of field',
  shot5: 'Overcast scattered light with soft shadowless illumination, cool blue-grey cinematic grade, shallow depth of field',
  shot6: 'Natural daylight from the front-left, soft even facial light with a slight hair rim, warm-leaning realistic grade',
  shot7: 'Overcast soft light, low-saturation dark cinematic grade, warm skin against a cool background, glossy skin highlights',
  shot8: 'Overcast soft light, dark cinematic grade, large-aperture background blur, horizontal 16:9 framing',
  shot9: 'Soft light from the upper-left, low-to-mid contrast, shallow depth of field, wet blood reflections',
  shot10: 'Overcast diffuse light, low-saturation cool grade with teal-grey shadows, large-aperture shallow depth of field',
}

const REF_SENTENCE = 'Lock identity, facial features, hairstyle, wardrobe and body type only from the supplied reference picture, and lock the spatial layout, set dressing, materials and light direction of the location from the environment reference, keeping every visible detail faithful to the references'

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// ---- 校验：对齐 h3ImagePrompt.ts validate 的禁用项 ----
function check(text) {
  const bad = /.\[Shot\s*\d|<d[\s>]|<\/d>|overall_soundscape|non_diegetic_music|.\(S\d|\bAt\s+\d+[:.]\d\d|\b\d+\s*(?:seconds?|secs?)\b|\bduration\b|\baudio\b|\bsoundtrack\b|\bcamera (?:pans|tracks|dollies)\b/i
  const m = text.match(bad)
  return m ? `禁用词 ${m[0]}` : null
}

function wordCount(text) {
  return text.trim().split(/\s+/).length
}

// ---- 出口：写 prompts-h3img.json ----
function main() {
  const out = {}
  const problems = []
  for (const [id, facts] of SHOT_FACTS) {
    const text = OVERRIDES[id] || compose(facts, id, REF_NOTE[id], SHOT_TEXT[id] || [])
    const bad = check(text)
    const wc = wordCount(text)
    if (bad) problems.push(`${id}: ${bad}`)
    if (wc < 100) problems.push(`${id}: 只有 ${wc} 词，偏短`)
    out[id] = { prompt: text, words: wc, refs: REF_NOTE[id], screens: SHOT_TEXT[id] || [] }
  }
  out.__endFrame = { prompt: END_PROMPT, words: wordCount(END_PROMPT) }
  writeFileSync(join(HERE, 'prompts-h3img.json'), JSON.stringify(out, null, 2))
  for (const [id, v] of Object.entries(out)) console.log(id, v.words, 'words')
  console.log(problems.length ? `\n问题：\n${problems.join('\n')}` : '\n全部通过校验')
}

const HERE = '/Users/seven/Documents/tool/AI-Short-Drama-Studio/tools'


// ---- 静帧第二段：景别/构图/焦点/材质（无时间推进、无运镜）----
const FRAME = {
  shot1: 'Over-the-shoulder framing with the white-hooded figure blurred in the lower-left foreground, the prone woman and the straddling man held in sharp focus at centre, crosswalk paint, the blood pool and concrete grit fully resolved, natural lens falloff',
  shot2: 'Wide framing through the window opening, the boarded frame acting as a picture-within-a-picture, foreground boards sharply resolved while the rooftops and chimney fall softly out of focus, glass droplets catching the flat light',
  shot3: 'Medium eye-level framing with the heavyset man slumped centred on the sofa, the beer can and plaid cushion legible at frame edges, sofa weave, fabric stain and skin texture fully resolved, natural lens character with a gentle background falloff',
  shot4: 'Medium framing from behind the man, his scarred back filling the near foreground, the white-dress woman standing in sharp focus in the mid-distance, glass facades carrying soft reflected skylight, rubble and the abandoned car resolved at the frame edges',
  shot5: 'Medium high-angle framing, the blurred shoulder anchoring the lower-left corner and the tearing motion frozen at its peak, crosswalk paint and asphalt grain present, focus locked on the hands and the torn fabric',
  shot6: 'Tight facial close-up with both hands clasped over the mouth at the peak of a sob, tears and brow tension in sharp focus, the city background dissolved into soft bokeh, skin pores and tear reflections fully resolved',
  shot7: 'Medium high-angle framing with the pinned prone woman and the heart-shaped wound as the focal point, the spreading blood along her back in sharp focus, the hoodie figure a dark blurred mass anchoring the left edge, sweat sheen and worn pavement texture rendered with physical accuracy',
  shot8: 'Low ground-level framing with a strong foreground-to-background layering of the prone figure, the kneeling girl and the receding man, pavement grain and blood pooling in shallow glossy reflections, natural lens bokeh',
  shot9: 'Layered near-shot framing with the wounded back soft in the near foreground, the kneeling white-dress woman in sharp focus beyond, her reaching right hand and covered mouth clearly resolved, wet blood sheen and tile grain rendered with realistic texture',
  shot10: 'Over-the-shoulder medium framing with the foreground head clearly defocused, the bloodied woman held in sharp focus at centre-right, asphalt markings and street furniture resolved with realistic optical falloff',
}

main()
