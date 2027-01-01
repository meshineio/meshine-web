import { afterEach, expect, test, vi } from 'vitest'
import { resourceMonitorGrant, subscribeResourceMonitor } from '../resourceMonitor'

const row = { pid: 7, name: 'Editor', mem_rss: 2500000, user: 'private', cmdline: 'private' }
const page = { total: 100, processes: [row] }
afterEach(() => { vi.useRealTimers() })

test('only publishes approved fields and replaces failed samples', async () => {
  vi.useFakeTimers()
  const read = vi.fn()
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce(new Error('private'))
    .mockResolvedValueOnce({ total: 2, processes: [row, row] })
    .mockResolvedValueOnce(page)
  const publish = vi.fn()
  const stop = subscribeResourceMonitor(read, publish)
  await vi.advanceTimersByTimeAsync(6000)
  stop()
  expect(read).toHaveBeenCalledWith('com.deskconn.process.list', { limit: 20, sort: 'mem' })
  const healthy = {
    online: true, stale: false, processCount: 100,
    processes: [{ pid: 7, name: 'Editor', memoryMiB: 2 }],
  }
  const offline = resourceMonitorGrant().snapshot
  expect(publish.mock.calls.map(([cmd]) => cmd.values)).toEqual([healthy, offline, offline, healthy])
  expect(vi.getTimerCount()).toBe(0)
})

test('a stalled read expires without overlapping or publishing its late reply', async () => {
  vi.useFakeTimers()
  let finish!: (value: unknown) => void
  const read = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const publish = vi.fn()
  const stop = subscribeResourceMonitor(read, publish)
  await vi.advanceTimersByTimeAsync(12000)
  expect(read).toHaveBeenCalledTimes(1)
  expect(publish.mock.calls[0][0].values).toEqual(resourceMonitorGrant().snapshot)
  finish(page)
  await vi.advanceTimersByTimeAsync(2000)
  expect(read).toHaveBeenCalledTimes(2)
  stop()
  finish(page)
  await vi.advanceTimersByTimeAsync(15000)
  expect(publish).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})
