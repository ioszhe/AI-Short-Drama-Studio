import type { Project, TimelineClip } from '@/types'

export function timelineClipAssetId(project: Project, clip: TimelineClip): string | undefined {
  if (clip.assetId) return clip.assetId
  const shot = project.shots.find((item) => item.id === clip.shotId)
  return shot?.videoAssetId || shot?.imageAssetId
}

/** 按分镜顺序从已有视频/图片构建时间线 */
export function buildTimelineFromShots(project: Project): TimelineClip[] {
  const clips: TimelineClip[] = [...project.shots]
    .sort((a, b) => a.index - b.index)
    .filter((s) => s.videoAssetId || s.imageAssetId)
    .map((s) => ({
      id: 'tc_' + s.id,
      shotId: s.id,
      startTime: 0,
      duration: s.duration,
      sourceIn: 0,
      transitionIn: 'none',
      transitionDuration: 0,
      speed: 1,
      volume: 1,
      enabled: true
    }))

  let cursor = 0
  for (const c of clips) {
    c.startTime = cursor
    cursor += c.duration
  }
  return clips
}

/**
 * 若时间线为空且有可导出分镜，则自动补齐。
 * 返回是否新建了时间线。
 */
export function ensureTimelineFromShots(project: Project): {
  built: boolean
  clips: TimelineClip[]
} {
  if (project.timeline.length > 0) {
    return { built: false, clips: project.timeline }
  }
  const clips = buildTimelineFromShots(project)
  return { built: clips.length > 0, clips }
}

/** 是否具备导出条件（时间线有启用片段，或分镜已有视频素材） */
export function canBuildExport(project: Project | null | undefined): boolean {
  if (!project) return false
  if (project.timeline.some((c) => c.enabled)) return true
  return project.shots.some((s) => s.videoAssetId || s.imageAssetId)
}

/**
 * 预览（final）节点上的「剪辑」要写回时间线：下一次正式合成会按时间线重新拼，
 * 不写回的话剪掉的片头/片尾会被原样拼回来（导出又变成完整原视频）。
 * start/end 是预览成片输出时间轴上的起止秒数。返回是否成功写回。
 */
export function applyFinalTrimToTimeline(project: Project, start: number, end: number): boolean {
  const { built, clips } = ensureTimelineFromShots(project)
  if (!built || clips.length === 0) return false
  const next = clips.map((c) => ({ ...c }))
  const enabled = next.filter((c) => c.enabled)
  if (!enabled.length) return false
  const last = enabled[enabled.length - 1]
  const total = last.startTime + last.duration
  const eps = 0.05
  const head = Math.max(0, start)
  const tail = Math.max(0, total - end)
  if (head < eps && tail < eps) return false
  if (head + tail >= total - eps) return false // 剪完什么都不剩，不写回

  // 头部：按输出秒数吞掉靠前的片段（speed>1 时同样多的输出秒对应更多源秒）
  let remain = head
  for (const c of enabled) {
    if (remain <= eps) break
    if (remain >= c.duration - eps) {
      c.enabled = false
      remain -= c.duration
    } else {
      const speed = c.speed && c.speed > 0 ? c.speed : 1
      c.sourceIn = (c.sourceIn ?? 0) + remain * speed
      c.duration -= remain
      remain = 0
    }
  }
  // 尾部：从最后一段往前收缩
  for (const c of [...enabled].reverse()) {
    const outEnd = c.startTime + c.duration
    if (outEnd <= end + eps) break
    if (c.startTime >= end - eps) {
      c.enabled = false
    } else {
      c.duration = Math.max(0.2, end - c.startTime)
    }
  }

  // 重新铺排启用片段的 startTime，并原位替换时间线（保持响应式引用）
  let cursor = 0
  for (const c of next) {
    if (!c.enabled) continue
    c.startTime = cursor
    cursor += c.duration
  }
  project.timeline.splice(0, project.timeline.length, ...next)
  return true
}
