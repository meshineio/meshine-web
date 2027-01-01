import { createApp, reactive } from 'vue'
import RuntimeMonitor from '../src/components/RuntimeMonitor.vue'

Object.assign(window, {
  capabilities: reactive({ byRealm: { test: [
    { id: 'runtime-system', enabled: true, manifest: true },
    { id: 'resource-monitor', enabled: true },
  ] } }),
  session: {
    async call(procedure: string, args: string[]) {
      if (procedure !== 'com.deskconn.manifest.get' || args[0] !== 'runtime-system') throw Error()
      return { args: [{
        app: { id: 'runtime-system' },
        uses: { system: 'io.meshine.system/1' },
        entry_screen: 'main',
        screens: { main: {
          id: 'main', state: { count: 0 },
          body: { type: 'column', children: [
            { type: 'text', text: 'Processes: {{ system.processCount }}' },
            { type: 'button', id: 'inc', text: 'Clicks: {{ count }}', on: { click: 'count += 1' } },
          ] },
        } },
      }] }
    },
  },
  reads: 0,
  registered: true,
  read(this: { reads: number; registered: boolean }, _: unknown, procedure: string) {
    if (procedure === 'com.deskconn.capabilities.list') return [
      { id: 'runtime-system', manifest: true, enabled: this.registered },
      { id: 'resource-monitor', enabled: true },
    ]
    if (procedure !== 'com.deskconn.process.list') throw Error()
    this.reads++
    return { total: 7, processes: [] }
  },
})
createApp(RuntimeMonitor, { realm: 'test', appId: 'runtime-system' }).mount(document.body)
