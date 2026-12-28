import { createHash, hkdfSync } from 'node:crypto'
import { x25519 } from '@noble/curves/ed25519.js'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'

import { base64ToBytes, bytesToBase64, createX25519KeyPair, decryptPayload } from '@/utils/encryption'
import { encryptedEnvelope, FrameReader, writeFrame } from '../fileStream'
import { listTerminals, openTerminal, TerminalRefusedError } from '../terminalStream'
import type { WampSession } from '../wamp'

// Node has no window.
vi.stubGlobal('window', globalThis)

const enc = new TextEncoder()
const dec = new TextDecoder()
const hkdf = (key: Uint8Array, info: Uint8Array) => new Uint8Array(hkdfSync('sha256', key, new Uint8Array(), info, 32))

interface Keys { receive: Uint8Array; send: Uint8Array }

// deskconnd's side of a session, which reads a request sent with the call unless it's older.
class Machine {
  older = false
  keys: Keys | undefined
  /** What the client waited for, in order. */
  waits: string[] = []
  reply: object = { sessions: [] }
  requests: unknown[] = []

  private exchange(clientKey: Uint8Array): { keys: Keys; publicKey: Uint8Array } {
    const { publicKey, privateKey } = createX25519KeyPair()
    const secret = x25519.getSharedSecret(privateKey, clientKey)
    return {
      publicKey,
      keys: { receive: hkdf(secret, enc.encode('frontendToBackend')), send: hkdf(secret, enc.encode('backendToFrontend')) },
    }
  }

  session = {
    native: {},
    realm: () => 'realm',
    pin() { return this },
    call: async (_uri: string, [clientKey]: [Uint8Array]) => {
      this.waits.push('session keys')
      const { keys, publicKey } = this.exchange(clientKey)
      this.keys = keys
      return { args: [publicKey] }
    },
    openRPCStream: async (_procedure: string, _input: boolean, request: Uint8Array) => {
      this.waits.push('call')
      const up = new TransformStream<Uint8Array, Uint8Array>()
      const down = new TransformStream<Uint8Array, Uint8Array>()
      const writer = down.writable.getWriter()
      const reader = new FrameReader(up.readable.getReader())
      const answer = (keys: Keys, plaintext: Uint8Array) => {
        this.requests.push(JSON.parse(dec.decode(plaintext)))
        return writeFrame(writer, encryptedEnvelope(0, enc.encode(JSON.stringify(this.reply)), keys.send))
      }
      let salt: Uint8Array | undefined
      if (!this.older && this.keys) {
        const plaintext = decryptPayload(request, this.keys.receive)
        salt = crypto.getRandomValues(new Uint8Array(32))
        const hash = createHash('sha256').update(salt).update(request).digest()
        const info = new Uint8Array([...enc.encode('deskconn-terminal-stream'), ...hash])
        void answer({ receive: hkdf(this.keys.receive, info), send: hkdf(this.keys.send, info) }, plaintext).catch(() => {})
      } else {
        void (async () => {
          const { public_key } = JSON.parse(dec.decode(await reader.readFrame()))
          this.waits.push('stream keys')
          const { keys, publicKey } = this.exchange(base64ToBytes(public_key))
          await writeFrame(writer, enc.encode(JSON.stringify({ public_key: bytesToBase64(publicKey) })))
          const frame = await reader.readFrame()
          this.waits.push('request')
          await answer(keys, decryptPayload(frame.slice(1), keys.receive))
        })().catch(() => {})
      }
      return { value: salt, readable: down.readable, writable: up.writable }
    },
  }

  get client() { return this.session as unknown as WampSession }
}

beforeEach(() => setActivePinia(createPinia()))

it('sends a request with the call, in one round trip once the session has keys', async () => {
  const machine = new Machine()
  await listTerminals(machine.client, 'realm')
  expect(machine.waits).toEqual(['session keys', 'call'])
  machine.waits = []
  machine.reply = { session: 's1', token: 't1' }
  const conn = await openTerminal(machine.client, 'realm', { op: 'create', cols: 80, rows: 24 })
  expect(machine.waits).toEqual(['call'])
  expect(conn.session).toBe('s1')
  expect(machine.requests).toEqual([{ op: 'list' }, { op: 'create', cols: 80, rows: 24 }])
  conn.close()
})

it('makes the request on the stream if the machine does not read it with the call', async () => {
  const machine = new Machine()
  machine.older = true
  await listTerminals(machine.client, 'realm')
  await listTerminals(machine.client, 'realm')
  // The session's keys are fine: an older machine has them for its other calls.
  expect(machine.waits).toEqual([
    'session keys', 'call', 'stream keys', 'request', 'call', 'stream keys', 'request',
  ])
  expect(machine.requests).toEqual([{ op: 'list' }, { op: 'list' }])
})

it('gets new session keys once the machine has lost them', async () => {
  const machine = new Machine()
  await listTerminals(machine.client, 'realm')
  machine.keys = undefined
  await listTerminals(machine.client, 'realm')
  machine.waits = []
  await listTerminals(machine.client, 'realm')
  expect(machine.waits).toEqual(['session keys', 'call'])
})

it('reports a refusal of a request sent with the call', async () => {
  const machine = new Machine()
  machine.reply = { code: 'not_found', error: 'no such session' }
  const attach = openTerminal(machine.client, 'realm', { op: 'attach', session: 's1' })
  await expect(attach).rejects.toBeInstanceOf(TerminalRefusedError)
})
