<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { RuntimeTree } from '@xconnio/app-engine'
import { openPropertyApp, type PropertyAppState, type PropertyHost } from '@xconnio/app-engine/bindings/js'
import { bounded, openRuntime } from '@/services/openRuntime'
import { useSessionCacheStore } from '@/stores/sessionCache'
import { encryptedCall } from '@/utils/encryptedCall'

const props = defineProps<{ realm: string; appId: string; shown: boolean }>()
const sessions = useSessionCacheStore()
const state = shallowRef<PropertyAppState>({ status: 'loading' })
const retry = ref(0)
const pageVisible = ref(!document.hidden)
// An app that needs no approval keeps running, and its state, while hidden.
const needsApproval = ref(false)
const paused = computed(() => needsApproval.value && !(props.shown && pageVisible.value))

function visibility() {
  pageVisible.value = !document.hidden
}
document.addEventListener('visibilitychange', visibility)
onUnmounted(() => document.removeEventListener('visibilitychange', visibility))

function connect(realm: string, appId: string): PropertyHost {
  let session: ReturnType<typeof sessions.acquire> | undefined
  async function desktop() {
    const connected = await bounded(session ??= sessions.acquire(realm))
    if (!connected) throw Error('Offline')
    return connected
  }
  return {
    capabilities: async () => bounded(encryptedCall(await desktop(), 'com.deskconn.capabilities.list')),
    manifest: async () => (await bounded((await desktop()).call('com.deskconn.manifest.get', [appId]))).args?.[0],
    invoke: async (keyExchange, procedure, payload) =>
      bounded(encryptedCall(await desktop(), procedure, payload ?? undefined, keyExchange)),
  }
}

// Hiding or leaving the screen ends the approval.
watch([() => props.realm, () => props.appId, paused, retry], ([realm, id, hidden], _, cleanup) => {
  state.value = { status: 'loading' }
  if (hidden) return
  cleanup(openPropertyApp({
    id, open: openRuntime, host: connect(realm, id), onState: next => {
      state.value = next
      if (next.status === 'consent') needsApproval.value = true
    },
  }))
}, { immediate: true, flush: 'sync' })
</script>

<template>
  <div class="h-100 overflow-auto p-3">
    <div class="mx-auto" style="max-width: 640px">
      <p v-if="paused">Paused while hidden.</p>
      <div v-else-if="state.status === 'failed'">
        <p>Connection lost or access denied.</p>
        <button class="btn btn-primary" @click="retry++">Retry</button>
      </div>
      <p v-else-if="state.status === 'outdated'">This app needs updating.</p>
      <div v-else-if="state.status === 'consent'">
        <p>Allow {{ appId }} to {{ state.permission }} on {{ realm }} while this screen is open?</p>
        <button class="btn btn-primary" @click="state.allow">Allow once</button>
      </div>
      <RuntimeTree v-else-if="state.status === 'ready'" :tree="state.tree" @command="state.send" />
      <p v-else>Loading…</p>
    </div>
  </div>
</template>
