import { createApp, h, reactive } from 'vue'
import RuntimeApp from '../src/components/RuntimeApp.vue'

const exchange = 'org.example.lighting.key.exchange'
const appId = 'runtime-light'
const capability = 'lighting'
const route = 'org.example.lighting.light.property'
const local = location.search === '?local'
const apps = reactive([
  { id: appId, enabled: true, manifest: true, requires: local ? [] : [capability], key_exchange: 'com.untrusted.key.exchange' },
  { id: capability, enabled: true, key_exchange: exchange },
])
const provider = {
  capability,
  service: { id: 'light/1', properties: { level: { type: 'integer', writable: true, min: 0, max: 100 } } },
  routes: { level: route },
}
const status = {
  capability,
  service: { id: 'light/1', properties: { rooms: { type: 'list' } } },
  snapshot: 'org.example.lighting.status.snapshot',
}
const view = reactive({ shown: true })
const state = { epoch: 'a', value: 35, revision: 1 }
Object.assign(window, {
  view,
  capabilities: { byRealm: { test: apps } },
  session: {
    async call(procedure: string, args: string[]) {
      if (procedure !== 'com.deskconn.manifest.get' || args[0] !== appId) throw Error()
      if (local) return { args: [{
        app: { id: appId }, uses: {}, entry_screen: 'main',
        screens: { main: { id: 'main', state: { count: 0 }, body: {
          type: 'button', id: 'add', text: 'Count: {{ count }}', on: { click: 'count += 1' },
        } } },
      }] }
      return { args: [{
        app: { id: appId }, uses: { lamp: 'light/1' }, entry_screen: 'main',
        screens: { main: { id: 'main', body: window.location.search ? {
          type: 'text', for: 'room in lamp.rooms', key: 'room.name', text: 'Room: {{ room.name }}',
        } : { type: 'slider', model: 'lamp.level', min: 0, max: 100 } } },
      }] }
    },
  },
  readOnly: new URLSearchParams(location.search).has('readonly'),
  writes: 0,
  reads: 0,
  registered: true,
  read(this: { readOnly: boolean; registered: boolean; writes: number; reads: number }, _: unknown, procedure: string,
    edit?: { value: number; epoch: string; base_revision: number }, key?: string) {
    if (procedure === 'com.deskconn.capabilities.list') return this.registered ? apps : []
    if (key !== exchange) throw Error()
    if (procedure === 'org.example.lighting.runtime.describe') return [this.readOnly ? status : provider]
    if (this.readOnly && procedure === status.snapshot) return { rooms: [{ name: 'Lab' }] }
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
createApp({ render: () => h(RuntimeApp, { realm: 'test', appId, shown: view.shown }) }).mount(document.body)
