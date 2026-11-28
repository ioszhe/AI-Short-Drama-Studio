/**
 * 判断一段镜头出图提示词是否已经表达四宫格版式。
 *
 * generateShotImage 靠它决定能否沿用用户已有的 imagePrompt：
 * 若是四宫格稿就原样送生成，否则退回 defaultShotImagePrompt，
 * 避免非四宫格稿被当成四宫格关键帧出图。
 *
 * 中文标记（2 列 / 四宫格 / 正好 4 格）是历史稿；H3 Image 优化稿是英文，
 * 用 2 by 2 / four panels / storyboard grid 等表达同一版式，也必须认出来，
 * 否则优化稿会被误判为非四宫格稿、在生成时被默认稿覆盖。
 */
export function isFourGridShotImagePrompt(prompt: string): boolean {
  if (/2\s*列|四宫格|正好\s*4\s*格/.test(prompt)) return true
  if (/2\s*(?:by|×|x)\s*2\b/i.test(prompt)) return true
  if (/\b(?:four|4)[\s-]*panels?\b/i.test(prompt)) return true
  if (/\bstoryboard\s+grid\b/i.test(prompt)) return true
  if (/\bfour[\s-]*grid\b/i.test(prompt)) return true
  // 四方位齐全也视为四宫格（H3 英文稿常用四角描述代替 grid 这个词）
  if (/upper\s+left/i.test(prompt) && /upper\s+right/i.test(prompt) &&
      /lower\s+left/i.test(prompt) && /lower\s+right/i.test(prompt)) return true
  return false
}

/**
 * H3 Image 优化稿写回 imagePrompt 时带 render 元信息：
 *   Picture bindings:\n...\n\nEnglish prompt:\n<正文>
 * 这些标签是给人看的，送图片生成 API 前要剥掉，只留英文正文。
 * 非 H3 稿返回 null，调用方按原逻辑处理。
 */
export function extractH3ImagePromptBody(stored: string): string | null {
  const match = stored.match(/(?:^|\n\n)English prompt:\s*\n([\s\S]*)$/)
  return match ? match[1].trim() : null
}

export interface ResolveShotImagePromptInput {
  /** 已写回 shot.imagePrompt 的原稿（用户看过/改过的稿），空串表示从没写过 */
  stored: string
  /** shotImageSendPrompt 的输出：用户稿 + 画风约束，或从没写过时它内部生成的默认稿 */
  sentPrompt: string
  /** defaultShotImagePrompt 的输出，从没写过时用它初始化 */
  defaultPrompt: string
  /** videoRequiresStoryboard(project)，故事看板恒为四宫格 */
  requiresStoryboard: boolean
}

export interface ResolvedShotImagePrompt {
  /** 真正送图片生成 API 的提示词 */
  prompt: string
  /** 需要写回 shot.imagePrompt 的值；undefined 表示绝不动用户稿 */
  writeBack?: string
  /** 是否按四宫格走 1280×720 / 16:9 分支 */
  isFourGrid: boolean
}

/**
 * 重新生成镜头出图时决定用哪份提示词、是否写回、是否四宫格。
 *
 * 老 bug：isFourGrid 只看提示词里有没有"四宫格/2 by 2/four panels"等关键词，
 * 用户一改措辞关键词没了，就被判成非四宫格、用 defaultShotImagePrompt 覆盖写回，
 * 提示词"恢复成改之前的"。这里改成：stored 非空（用户看过/改过）就是权威稿，
 * 永不覆盖；只有从没写过时才用默认稿初始化。四宫格判定也不再依赖措辞。
 */
export function resolveShotImagePrompt(input: ResolveShotImagePromptInput): ResolvedShotImagePrompt {
  const stored = (input.stored || '').trim()
  const sentPrompt = input.sentPrompt
  const h3Body = stored ? extractH3ImagePromptBody(stored) : null
  const hasStored = Boolean(stored)
  // 用户写过（含 H3 优化稿）或故事看板即四宫格；从没写过时仍看送审稿措辞，兼容旧行为。
  const isFourGrid = input.requiresStoryboard || hasStored || isFourGridShotImagePrompt(sentPrompt)

  if (h3Body) {
    // H3 优化稿带 Picture bindings / English prompt 元信息：只送英文正文，原稿留给用户看，不写回。
    return { prompt: h3Body, writeBack: undefined, isFourGrid }
  }
  if (hasStored) {
    // 用户手写稿是权威：送 shotImageSendPrompt 的输出（含画风约束），但绝不改 shot.imagePrompt。
    return { prompt: sentPrompt, writeBack: undefined, isFourGrid }
  }
  // 从没写过：用默认稿初始化（与原 !isFourGrid 分支一致）。送审稿与默认稿不同时写回，让下次 stored 非空。
  return {
    prompt: input.defaultPrompt,
    writeBack: sentPrompt !== input.defaultPrompt ? input.defaultPrompt : undefined,
    isFourGrid,
  }
}
