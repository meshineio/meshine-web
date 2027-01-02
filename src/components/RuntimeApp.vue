<script setup lang="ts">
import { onUnmounted, ref, shallowRef, watch } from 'vue'
import { RuntimeTree } from '@xconnio/app-engine'
import { openPropertyApp, type PropertyAppState, type PropertyHost } from '@xconnio/app-engine/bindings/js'
import { bounded, openRuntime } from '@/services/openRuntime'
import { useSessionCacheStore } from '@/stores/sessionCache'
import { encryptedCall } from '@/utils/encryptedCall'

const props = defineProps<{ realm: string; appId: string }>()
const sessions = useSessionCacheStore()
const state = shallowRef<PropertyAppState>({ status: 'loading' })
const retry = ref(0)
const visible = ref(!document.hidden)

function visibility() {
  visible.value = !document.hidden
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
watch([() => props.realm, () => props.appId, visible, retry], ([realm, id, shown], _, cleanup) => {
  state.value = { status: 'loading' }
  if (!shown) return
  cleanup(openPropertyApp({
    id, open: openRuntime, host: connect(realm, id), onState: next => { state.value = next },
  }))
}, { immediate: true, flush: 'sync' })
</script>

<template>
  <div class="h-100 overflow-auto p-3">
    <div v-if="state.status === 'failed'">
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
</template>
