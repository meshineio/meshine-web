import { createApp, reactive } from 'vue'
import RuntimeProperties from '../src/components/RuntimeProperties.vue'

const exchange = 'org.example.lighting.key.exchange'
const appId = 'runtime-light'
const capability = 'lighting'
const route = 'org.example.lighting.light.property'
const apps = reactive([
  { id: appId, enabled: true, manifest: true, requires: [capability], key_exchange: 'com.untrusted.key.exchange' },
  { id: capability, enabled: true, key_exchange: exchange },
])
const provider = {
  capability,
  service: { id: 'light/1', properties: { level: { type: 'integer', writable: true, min: 0, max: 100 } } },
  routes: { level: route },
}
const state = { epoch: 'a', value: 35, revision: 1 }
Object.assign(window, {
  capabilities: { byRealm: { test: apps } },
  session: {
    async call(procedure: string, args: string[]) {
      if (procedure !== 'com.deskconn.manifest.get' || args[0] !== appId) throw Error()
      return { args: [{
        app: { id: appId }, uses: { lamp: 'light/1' }, entry_screen: 'main',
        screens: { main: { id: 'main', body: { type: 'slider', model: 'lamp.level', min: 0, max: 100 } } },
      }] }
    },
  },
  writes: 0,
  reads: 0,
  registered: true,
  read(this: { registered: boolean; writes: number; reads: number }, _: unknown, procedure: string,
    edit?: { value: number; epoch: string; base_revision: number }, key?: string) {
    if (procedure === 'com.deskconn.capabilities.list') return this.registered ? apps : []
    if (key !== exchange) throw Error()
    if (procedure === 'org.example.lighting.runtime.describe') return [provider]
    if (procedure !== route) throw Error()
    if (edit) {
      if (edit.base_revision !== state.revision || edit.epoch !== state.epoch) throw Error()
      this.writes++
      state.value = edit.value
      state.revision++
    } else if (++this.reads === 1) return { epoch: 'a' }
    return state
  },
})
createApp(RuntimeProperties, { realm: 'test', appId }).mount(document.body)
