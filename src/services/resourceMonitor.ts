type ProcessSnapshot = {
  online: boolean
  stale: boolean
  processCount: number
  processes: { pid: number; name: string; memoryMiB: number }[]
}

function unavailable(): ProcessSnapshot {
  return { online: false, stale: true, processCount: 0, processes: [] }
}

export function resourceMonitorGrant() {
  return {
    service: {
      id: 'io.meshine.system/1',
      properties: {
        processCount: { type: 'integer', min: 0 },
        processes: { type: 'list' },
        online: { type: 'boolean' },
        stale: { type: 'boolean' },
      },
    },
    snapshot: unavailable(),
  }
}

const limit = 20

function counter(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function snapshot(input: unknown): ProcessSnapshot {
  const page = input as { total: unknown; processes: unknown }
  if (!counter(page.total) || !Array.isArray(page.processes) ||
      page.processes.length > Math.min(limit, page.total)) return unavailable()
  const seen = new Set<number>()
  const processes = []
  for (const row of page.processes) {
    if (!counter(row?.pid) || seen.has(row.pid) || typeof row.name !== 'string' ||
        !counter(row.mem_rss)) return unavailable()
    seen.add(row.pid)
    // Never forward the process command line, executable path or owner.
    processes.push({ pid: row.pid, name: row.name, memoryMiB: Math.floor(row.mem_rss / 1048576) })
  }
  return { online: true, stale: false, processCount: page.total, processes }
}

/** Each read must acquire the current authorized session and use the host's encrypted call. */
export function subscribeResourceMonitor(
  read: (procedure: string, args: { limit: number; sort: string }) => Promise<unknown>,
  publish: (command: { op: 'snapshot'; alias: 'system'; values: ProcessSnapshot }) => void,
  intervalMs = 2000,
): () => void {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) throw new RangeError('Invalid polling interval')
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  async function poll() {
    // Hide old data if the host is slow. Leave cancellation to its transport.
    let expired = false
    timer = setTimeout(() => {
      expired = true
      publish({ op: 'snapshot', alias: 'system', values: unavailable() })
    }, 10000)
    let values: ProcessSnapshot
    try {
      values = snapshot(await read('com.deskconn.process.list', { limit, sort: 'mem' }))
    } catch {
      values = unavailable()
    }
    if (stopped) return
    clearTimeout(timer)
    if (!expired) publish({ op: 'snapshot', alias: 'system', values })
    if (!stopped) timer = setTimeout(poll, intervalMs)
  }
  void poll()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
