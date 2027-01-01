<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { RuntimeTree, type RuntimeInput, type RuntimeNode } from '@xconnio/app-engine'
import { sendRuntime } from '@xconnio/app-engine/bindings/js'
import { loadMeshineApp } from '@/services/runtimeManifest'
import { resourceMonitorGrant, subscribeResourceMonitor } from '@/services/resourceMonitor'
import { useCapabilitiesStore, type Capability } from '@/stores/capabilities'
import { useSessionCacheStore } from '@/stores/sessionCache'
import { encryptedCall } from '@/utils/encryptedCall'

const props = defineProps<{ realm: string; appId: string }>()
const capabilities = useCapabilitiesStore()
const sessions = useSessionCacheStore()
const tree = shallowRef<RuntimeNode>()
const failed = ref(false)
const retry = ref(0)
const allowed = computed(() => enabledFor(capabilities.byRealm[props.realm] ?? []))
const unavailable = ref(false)
let dispatch: ((command: RuntimeInput) => void) | undefined

function enabledFor(apps: Capability[]) {
  return apps.some(a => a.id === 'runtime-system' && a.manifest && a.enabled) &&
    apps.some(a => a.id === 'resource-monitor' && a.enabled)
}

type Screen = { send(input: string): string; free(): void }

function bounded<T>(request: Promise<T>) {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Desktop timed out')), 10000)
  })
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer))
}

watch([() => props.realm, allowed, retry], async ([realm, enabled], _, cleanup) => {
  unavailable.value = false
  tree.value = undefined
  failed.value = false
  if (!enabled) return
  let active = true
  let screen: Screen | undefined
  let stop: (() => void) | undefined
  function close() {
    active = false
    dispatch = undefined
    stop?.()
    screen?.free()
  }
  cleanup(close)
  function fail() {
    if (!active) return
    failed.value = true
    close()
    screen = undefined
  }
  async function connect() {
    const session = await bounded(sessions.acquire(realm))
    if (!active || !session) throw new Error('Desktop unavailable')
    return session
  }
  try {
    const url = new URL(import.meta.env.BASE_URL + 'meshine-runtime/meshine_runtime.js', document.baseURI).href
    const wasm = await bounded(import(/* @vite-ignore */ url))
    // Abort the download itself so wasm-bindgen clears its shared initialization promise.
    const request = new Request(new URL('meshine_runtime_bg.wasm', url), {
      signal: AbortSignal.timeout(10000),
    })
    await wasm.default({ module_or_path: request })
    if (!active) return
    const runtime: Screen = new wasm.Session()
    screen = runtime
    await loadMeshineApp({
      async call(procedure, args) {
        const result = await bounded((await connect()).call(procedure, args))
        if (!active) throw new Error('Screen closed')
        return { args: result.args }
      },
    }, runtime, props.appId, { system: resourceMonitorGrant() })
    if (!active) return
    dispatch = command => {
      try {
        tree.value = sendRuntime(runtime, command).tree
      } catch {
        fail()
      }
    }
    stop = subscribeResourceMonitor(
      async (procedure, args) => {
        const session = await connect()
        // The launcher cache may predate a remote revocation.
        const apps = await bounded(encryptedCall<Capability[]>(session, 'com.deskconn.capabilities.list'))
        if (!active || !enabledFor(apps)) return null
        return bounded(encryptedCall(session, procedure, args))
      },
      command => {
        try {
          unavailable.value = !command.values.online
          tree.value = sendRuntime(runtime, command).tree
        } catch {
          fail()
        }
      },
    )
  } catch {
    fail()
  }
}, { immediate: true })
</script>

<template>
  <div class="h-100 overflow-auto p-3">
    <p v-if="!allowed">Resource Monitor unavailable</p>
    <div v-else-if="failed">
      <p>Could not load Resource Monitor.</p>
      <button class="btn btn-primary btn-sm" @click="retry++">Retry</button>
    </div>
    <p v-else-if="unavailable">Resource Monitor unavailable</p>
    <RuntimeTree v-else-if="tree" :tree="tree" @command="dispatch?.($event)" />
    <p v-else>Loading…</p>
  </div>
</template>
