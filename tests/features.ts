import { createPinia, setActivePinia } from 'pinia'
import { AnonymousAuthenticator, MsgPackSerializer, WebRTCConnection } from '@xconnio/xconn'
import { OwnedSession, connectHub, connectTransport, renewHubConnection } from '../src/services/xconn'
import { requestRange, uploadFile } from '../src/services/fileStream'
import { openShell } from '../src/services/shellStream'
import { listTerminals, openTerminal, terminateTerminal } from '../src/services/terminalStream'
import type { WampSession } from '../src/services/wamp'

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

async function bytes(stream: ReadableStream<Uint8Array>) {
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = stream.getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      chunks.push(value)
      size += value.length
    }
  } finally {
    reader.releaseLock()
  }
  const output = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.length
  }
  return output
}

async function features(session: WampSession, fixture: Record<string, string>, label: string) {
  const sourceSize = 1_400_000
  const download = await requestRange(session, fixture.realm!, fixture.source!, 0, sourceSize)
  const downloaded = await bytes(download.stream)
  check(downloaded.length === sourceSize, `${label}: truncated download`)
  const pattern = [0, 255, 42, 128]
  check(
    downloaded.every((value, index) => value === pattern[index % 4]),
    `${label}: changed download bytes`,
  )

  const data = Uint8Array.from({ length: 5 * 1024 * 1024 + 123 }, (_, index) => index % 251)
  const filename = `${label}-upload.bin`
  await uploadFile(session, fixture.realm!, fixture.directory!, filename, new Blob([data]))
  const uploaded = await requestRange(
    session,
    fixture.realm!,
    `${fixture.directory}/${filename}`,
    0,
    data.length,
  )
  const received = await bytes(uploaded.stream)
  check(
    received.length === data.length && received.every((value, index) => value === data[index]),
    `${label}: changed upload bytes`,
  )

  const empty = await requestRange(session, fixture.realm!, fixture.source!, 0, 0)
  check((await bytes(empty.stream)).length === 0, `${label}: empty range did not finish`)
  let missing = false
  try {
    await requestRange(session, fixture.realm!, '/nonexistent-file', 0, 1)
  } catch {
    missing = true
  }
  check(missing, `${label}: missing file was accepted`)
  const cancelled = new AbortController()
  cancelled.abort()
  let aborted = false
  try {
    await requestRange(session, fixture.realm!, fixture.source!, 0, 1, cancelled.signal)
  } catch {
    aborted = true
  }
  check(aborted, `${label}: pre-cancelled read succeeded`)

  await Promise.all(
    ['first', 'second'].map(async (text) => {
      let output = ''
      let ended!: () => void
      const closed = new Promise<void>((resolve) => {
        ended = resolve
      })
      const shell = await openShell(
        session,
        fixture.realm!,
        80,
        24,
        (chunk) => {
          output += new TextDecoder().decode(chunk)
        },
        ended,
        undefined,
        { command: '/bin/sh', args: ['-c', `printf ${text}`] },
      )
      try {
        await closed
        check(output === text, `${label}: shell output changed: ${output}`)
      } finally {
        shell.close()
      }
    }),
  )

  const terminal = await openTerminal(session, fixture.realm!, { op: 'create', cols: 80, rows: 24 })
  let shown = ''
  const echoed = new Promise<void>((resolve, reject) => {
    setTimeout(() => reject(new Error(`${label}: terminal output lost: ${shown}`)), 10_000)
    terminal.start(
      (chunk) => {
        shown += new TextDecoder().decode(chunk)
        if (shown.includes('sum=42')) resolve()
      },
      ({ kind }) => reject(new Error(`${label}: terminal ended: ${kind}`)),
    )
  })
  terminal.send(new TextEncoder().encode('echo sum=$((40+2))\n'))
  await echoed
  const running = async () => (await listTerminals(session, fixture.realm!)).map(({ id }) => id)
  check((await running()).includes(terminal.session), `${label}: terminal is not listed`)
  terminal.detach()
  await terminateTerminal(session, fixture.realm!, terminal.session)
  check(!(await running()).includes(terminal.session), `${label}: terminal was not ended`)

  check(session.isConnected(), `${label}: feature cleanup closed the session`)
}

// Sessions to the Hub share a connection, which one closing or a renewal leaves to the others.
async function sharedConnection(fixture: Record<string, string>, hash: Uint8Array<ArrayBuffer>) {
  const Native = globalThis.WebTransport
  let connections = 0
  globalThis.WebTransport = class extends Native {
    constructor(...args: ConstructorParameters<typeof Native>) {
      super(...args)
      connections++
    }
  }
  const hashes = [{ algorithm: 'sha-256', value: hash }]
  const open = () => connectHub(fixture.webtransport!, fixture.realm!, new AnonymousAuthenticator(), hashes)
  try {
    const sessions = await Promise.all([open(), open(), open()])
    check(connections === 1, `shared: opened ${connections} connections`)
    await sessions[0]!.close()
    renewHubConnection()
    const renewed = await open()
    check(connections === 2, `shared: renewing opened ${connections - 1} connections`)
    await renewed.close()
    await features(sessions[1]!, fixture, 'shared')
    await sessions[1]!.close()
    check(sessions[2]!.isConnected(), 'shared: closing a session closed another')
    await sessions[2]!.close()
  } finally {
    globalThis.WebTransport = Native
    renewHubConnection()
  }
}

export async function exercise(fixture: Record<string, string>) {
  setActivePinia(createPinia())
  const hash = Uint8Array.from(atob(fixture.hash!), (value) => value.charCodeAt(0))
  await sharedConnection(fixture, hash)
  const routed = await connectTransport(
    fixture.webtransport!,
    fixture.realm!,
    new AnonymousAuthenticator(),
    [{ algorithm: 'sha-256', value: hash }],
  )
  try {
    await features(routed, fixture, 'routed')
    const native = await WebRTCConnection.connect(routed.native, fixture.realm!, {
      offerProcedure: 'offer',
      localCandidatesTopic: 'to-provider',
      remoteCandidatesTopic: 'to-client',
      serializer: new MsgPackSerializer(),
      authenticator: new AnonymousAuthenticator(),
      iceServers: [],
    })
    const direct = new OwnedSession(native)
    try {
      await features(direct, fixture, 'direct')
    } finally {
      await direct.close()
      await native.connection.close()
    }
    check(routed.isConnected(), 'Closing direct session closed signaling')
    return {
      encryptedDownloads: true,
      encryptedUploads: true,
      concurrentShells: true,
      terminals: true,
      sharedConnection: true,
      routed: true,
      webrtc: true,
    }
  } finally {
    await routed.close()
  }
}
