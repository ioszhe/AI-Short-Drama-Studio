<script setup lang="ts">
import { computed } from 'vue'
import ParamSelect from '@/components/common/ParamSelect.vue'
import { llmChoiceKey, namedModelGroups, parseLlmChoiceKey, useSettingsStore } from '@/stores'

withDefaults(
  defineProps<{
    label?: string
  }>(),
  { label: '出图' }
)

const settings = useSettingsStore()

const allImages = computed(() => settings.config.images ?? [])
/** ComfyUI 工作流档位单独归组，option 直接显示档位名（如「H3图生图·3张参考」），不用展开猜几张参考 */
const comfyWorkflows = computed(() =>
  allImages.value.filter((p: any) => p.adapter?.type === 'comfyui-prompt' && p.adapter.workflowTemplate?.trim())
)
const otherGroups = computed(() =>
  namedModelGroups(allImages.value.filter((p: any) => !(p.adapter?.type === 'comfyui-prompt' && p.adapter.workflowTemplate?.trim())) as any)
)

const model = computed({
  get() {
    const id = settings.config.activeImageId
    const name = settings.config.image.model
    return id && name ? llmChoiceKey(id, name) : ''
  },
  set(v: string) {
    const parsed = parseLlmChoiceKey(v)
    if (parsed) settings.selectImageModel(parsed.profileId, parsed.model)
  }
})
</script>

<template>
  <ParamSelect :label="label" :model-value="model" @update:model-value="model = $event">
    <option v-if="!comfyWorkflows.length && !otherGroups.some((g) => g.models.length)" value="">请先在设置里添加出图模型</option>
    <optgroup v-if="comfyWorkflows.length" label="ComfyUI 工作流">
      <option
        v-for="p in comfyWorkflows"
        :key="p.id"
        :value="llmChoiceKey(p.id, p.model)"
      >{{ p.name }}</option>
    </optgroup>
    <optgroup v-for="g in otherGroups" :key="g.id" :label="g.name">
      <option v-for="m in g.models" :key="g.id + m" :value="llmChoiceKey(g.id, m)">{{ m }}</option>
    </optgroup>
  </ParamSelect>
</template>
