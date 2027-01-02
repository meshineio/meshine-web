<script setup lang="ts">
import { ref, watch } from 'vue'
import { manifestIcons } from '@xconnio/app-engine'
import { loadManifestIcon, manifestIconList } from '@/services/manifestIcon'

/** A Bootstrap icon, or a manifest app's: a shared icon's name or manifestIconFile's. */
const props = defineProps<{ icon: string }>()
const image = ref<string>()

watch([() => props.icon, () => manifestIconList(props.icon)], async ([icon, list], [before], onCleanup) => {
  if (icon !== before) image.value = undefined
  if (!list) return
  let current = true
  onCleanup(() => { current = false })
  try {
    const url = await loadManifestIcon(icon, list)
    if (current) image.value = url
  } catch {
    // The next app list tries again.
  }
}, { immediate: true })
</script>

<template>
  <img v-if="image" :src="image" alt="" draggable="false" @error="image = undefined" />
  <svg v-else-if="manifestIcons[icon]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path v-for="d in manifestIcons[icon]" :key="d" :d="d" />
  </svg>
  <i v-else class="bi" :class="icon.startsWith('bi-') ? icon : 'bi-grid'"></i>
</template>

<style scoped>
img {
  width: 1em;
  height: 1em;
}

/* The shared icons have a margin. */
svg {
  width: 1.25em;
  height: 1.25em;
}
</style>
