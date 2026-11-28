import type { VideoRefEntry } from './consistency'

/**
 * 去掉历史遗留的【实际参考图对应】中文对照块，只返回提示词正文。
 *
 * H3 r2v 认图靠正文 subject_definitions 段里的 <Picture N> /(S#) 官方语法，
 * 这个自建中文块模型不认；它把英文正文挤到后面，既白占 token，
 * 又让人在 Network 里翻 body 开头只看到中文、误以为"提交的是老词"。
 * 因此提交时不再拼接，只保留剥离旧块的能力。
 *
 * entries 参数保留是为了兼容所有调用点，现已忽略。
 */
export function withVideoReferenceBlock(
  prompt: string,
  entries: ReadonlyArray<Pick<VideoRefEntry, 'name' | 'kind'>>
): string {
  void entries
  return prompt.replace(/【实际参考图对应】[\s\S]*?【参考图对应结束】\s*/g, '').trim()
}
