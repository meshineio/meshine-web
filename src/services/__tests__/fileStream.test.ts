import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApplicationError } from '../xconn'
import { retryLost } from '../fileStream'
import type { WampSession } from '../wamp'

const hub = { native: 'hub' } as unknown as WampSession
const direct = { native: 'direct' } as unknown as WampSession
/** Its operations go on these, one after the other. */
const sessionOn = (...paths: WampSession[]) =>
  ({ native: 'hub', pin: () => (paths.length > 1 ? paths.shift()! : paths[0]!) }) as unknown as WampSession

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('does work lost with the direct path again, by the hub', async () => {
  const work = vi.fn().mockRejectedValueOnce(new Error('Data channel closed')).mockResolvedValue('done')
  const done = retryLost(sessionOn(direct, hub), work)
  await vi.runAllTimersAsync()
  expect(await done).toBe('done')
  expect(work.mock.calls).toEqual([[direct], [hub]])
})

it('gives up once the hub is lost too, or the direct path time after time', async () => {
  for (const [session, times] of [[sessionOn(hub), 1], [sessionOn(direct), 5]] as const) {
    const work = vi.fn().mockRejectedValue(new Error('Transport closed'))
    const failed = expect(retryLost(session, work)).rejects.toThrow('Transfer failed, try again.')
    await vi.runAllTimersAsync()
    await failed
    expect(work).toHaveBeenCalledTimes(times)
  }
})

it('tells what was refused or cancelled as it is', async () => {
  const refused = vi.fn().mockRejectedValue(new ApplicationError('wamp.error.not_authorized'))
  await expect(retryLost(sessionOn(direct), refused)).rejects.toThrow('not_authorized')
  const cancelled = vi.fn().mockRejectedValue(new Error('cancelled'))
  await expect(retryLost(sessionOn(direct), cancelled, AbortSignal.abort())).rejects.toThrow('cancelled')
  expect([refused, cancelled].map((work) => work.mock.calls.length)).toEqual([1, 1])
})
