import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const encryptedCall = vi.hoisted(() => vi.fn())
vi.mock('@/utils/encryptedCall', () => ({
  encryptedCall,
  withKeys: (session: unknown, operation: (secure: unknown) => unknown) => operation({ session, keys: {} }),
}))
vi.mock('@/utils/encryption', () => ({ decryptPayload: (data: Uint8Array) => data }))
vi.mock('@/stores/sessionCache', () => ({ useSessionCacheStore: () => ({ acquire: async () => ({}) }) }))

import type { Session } from '@/services/xconn'
import { useCapabilitiesStore } from '../capabilities'

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => vi.useRealTimers())

it('lists an app only once the machine has answered', async () => {
  const store = useCapabilitiesStore()
  expect(store.isListed('m', 'pictures')).toBe(false)

  encryptedCall.mockResolvedValueOnce([{ id: 'pictures', name: 'Pictures', enabled: true, requires: [] }])
  await store.fetch('m')
  expect(store.isListed('m', 'pictures')).toBe(true)
  expect(store.isListed('m', 'videos')).toBe(false)

  // A later failure keeps the list.
  encryptedCall.mockRejectedValueOnce(new Error('lost'))
  await store.fetch('m')
  expect(store.isListed('m', 'videos')).toBe(false)
})

it('does not take an offline machine for one without capabilities', async () => {
  const store = useCapabilitiesStore()
  encryptedCall.mockRejectedValueOnce(new Error('no such procedure'))
  await store.fetch('offline', Promise.reject(new Error('no such procedure')))
  expect(store.isListed('offline', 'pictures')).toBe(false)

  encryptedCall.mockRejectedValueOnce(new Error('no such procedure'))
  await store.fetch('old', Promise.resolve())
  expect(store.isListed('old', 'pictures')).toBe(true)
})

it('lists every app of a machine without capabilities', async () => {
  const store = useCapabilitiesStore()
  encryptedCall.mockRejectedValueOnce(new Error('no such procedure'))
  await store.fetch('old')
  expect(store.isListed('old', 'pictures')).toBe(true)
})

// A machine whose watches the test answers and ends.
function watchedMachine() {
  const machine = {
    connected: true,
    watches: [] as { send: (ids: string[]) => void; end: (error?: Error) => void }[],
    session: {
      isConnected: () => machine.connected,
      async callProgress() {
        let receive: (result: unknown) => void = () => {}
        const finalResultPromise = new Promise((resolve, reject) => {
          machine.watches.push({
            send: (ids) => receive({ args: [new TextEncoder().encode(JSON.stringify(
              ids.map((id) => ({ id, name: id, enabled: true, requires: [] }))))] }),
            end: (error) => error ? reject(error) : resolve({}),
          })
        })
        return { finalResultPromise, registerProgress: (callback: typeof receive) => { receive = callback } }
      },
    } as unknown as Session,
  }
  return machine
}

it('follows apps as they are added and removed, until the session ends', async () => {
  vi.useFakeTimers()
  const store = useCapabilitiesStore()
  const machine = watchedMachine()
  const following = store.follow('m', machine.session)
  void store.follow('m', machine.session)
  await vi.advanceTimersByTimeAsync(0)
  expect(machine.watches).toHaveLength(1)
  machine.watches[0]!.send(['files', 'volume'])
  expect(store.isListed('m', 'volume')).toBe(true)
  machine.watches[0]!.send(['files'])
  expect(store.isListed('m', 'volume')).toBe(false)

  // It watches again after each one ends, even while the machine restarts.
  machine.watches[0]!.end()
  await vi.advanceTimersByTimeAsync(2000)
  machine.watches[1]!.end(new Error('wamp.error.no_such_procedure'))
  await vi.advanceTimersByTimeAsync(2000)
  machine.watches[2]!.send(['files', 'volume'])
  expect(store.isListed('m', 'volume')).toBe(true)

  machine.connected = false
  machine.watches[2]!.send([])
  expect(store.isListed('m', 'volume')).toBe(true)
  machine.watches[2]!.end(new Error('lost'))
  await vi.advanceTimersByTimeAsync(2000)
  await following
  expect(machine.watches).toHaveLength(3)
})

it('does not keep asking a machine that cannot be watched', async () => {
  vi.useFakeTimers()
  const store = useCapabilitiesStore()
  const machine = watchedMachine()
  const following = store.follow('old', machine.session)
  await vi.advanceTimersByTimeAsync(0)
  machine.watches[0]!.end(new Error('wamp.error.no_such_procedure'))
  await following
  expect(machine.watches).toHaveLength(1)
})
