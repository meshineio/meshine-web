import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { initSync, Session } from '../public/meshine-runtime/meshine_runtime.js'
import { loadMeshineApp } from '../src/services/runtimeManifest.ts'
import { sendRuntime } from '@xconnio/app-engine/bindings/js'
import { resourceMonitorGrant, subscribeResourceMonitor } from '../src/services/resourceMonitor.ts'

initSync({ module: readFileSync('public/meshine-runtime/meshine_runtime_bg.wasm') })
const lines = createInterface({ input: process.stdin })
const replies = lines[Symbol.asyncIterator]()
async function request(procedure, args) {
  process.stdout.write(JSON.stringify({ procedure, args }) + '\n')
  const reply = JSON.parse((await replies.next()).value)
  if (!reply) throw new Error('Unavailable')
  return reply
}

const session = new Session()
try {
  const host = { call: async (...args) => ({ args: [await request(...args)] }) }
  await loadMeshineApp(host, session, 'runtime-system', { system: resourceMonitorGrant() })
  await new Promise((resolve, reject) => {
    let index = 0
    const stop = subscribeResourceMonitor(request, command => {
      try {
        const { tree, calls, writes } = sendRuntime(session, command)
        assert.equal(calls.length + writes.length, 0)
        if (index === 1) {
          assert.equal(tree.Column.length, 1)
          assert.equal(tree.Column[0].Text, 'Resource Monitor unavailable')
        } else {
          assert.ok(tree.Column.length > 1)
          assert.ok(tree.Column[0].Text.startsWith('Processes: '))
          assert.ok(tree.Column[1].Keyed.child.Column[1].Text.endsWith(' MiB'))
        }
        if (++index === 3) {
          stop()
          resolve()
        }
      } catch (error) {
        stop()
        reject(error)
      }
    }, 50)
  })
} finally {
  lines.close()
  session.free()
}
