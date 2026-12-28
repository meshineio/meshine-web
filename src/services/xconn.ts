/** App transport ownership and compatibility with DeskConn's RPC call sites. */
import { markRaw, type Raw } from 'vue'
import {
  MsgPackSerializer,
  TransportPool,
  connect,
  type Session as CoreSession,
  type ClientAuthenticator,
  type Result,
  type RPCStream,
} from '@xconnio/xconn'
export {
  ApplicationError,
  ProtocolError,
  AnonymousAuthenticator,
  MsgPackSerializer,
  CryptoSignAuthenticator,
  WAMPCRAAuthenticator,
} from '@xconnio/xconn'
export type { ClientAuthenticator } from '@xconnio/xconn'
export type WebTransportCertHash = WebTransportHash

type Dictionary = Record<string, unknown>

export type Session = Pick<OwnedSession, keyof OwnedSession>

export interface RPCStreamPair extends ReadableWritablePair<Uint8Array, Uint8Array> {
  /** What the call returned before its stream. */
  value?: unknown
}

export class OwnedSession {
  constructor(native: CoreSession) {
    markRaw(this)
    this.native = markRaw(native)
  }

  readonly native: Raw<CoreSession>
  private closing?: Promise<void>

  /** Whether the machine's deskconnd is older than the terminal site's key's role (user:shell), and so
   * refuses all it does. */
  async refusesKey(): Promise<boolean> {
    return false
  }

  /** The one session an operation runs on, for all it does: a desktop's session picks the direct
   * or the routed one (see managedSession.ts), any other is its own. */
  pin(): Session {
    return this
  }

  async call(uri: string, args: unknown[] = [], kwargs: Dictionary = {}, options: Dictionary = {}) {
    return await this.native
      .call(uri)
      .args(...args)
      .kwargs(kwargs)
      .options(options)
  }

  async callProgress(uri: string, args: unknown[] = [], kwargs: Dictionary = {}) {
    const call = await this.native
      .call(uri)
      .args(...args)
      .kwargs(kwargs)
      .stream()
    let receiver: ((result: Result) => void) | undefined
    const buffered: Result[] = []
    const finalResultPromise = (async () => {
      for await (const result of call.results()) {
        if (!result.progress) return result
        if (receiver) receiver(result)
        else {
          if (buffered.length >= 32) throw new Error('Progress callback was not attached')
          buffered.push(result)
        }
      }
      throw new Error('Progressive call ended without a result')
    })()
    void finalResultPromise.catch(() => {})
    return {
      finalResultPromise,
      registerProgress(callback: (result: Result) => void) {
        receiver = callback
        for (const result of buffered.splice(0)) callback(result)
      },
      cancel: () => call.close(),
    }
  }

  isConnected() {
    return this.native.isConnected()
  }

  onDisconnect(callback: (reason: string) => void | Promise<void>) {
    this.native.onDisconnect((reason) => callback(reason ?? 'Connection closed'))
  }

  leave(): Promise<void> {
    return (this.closing ??= this.native.close())
  }

  close() {
    return this.leave()
  }

  id() {
    return this.native.details.sessionID
  }

  realm() {
    return this.native.details.realm
  }

  authid() {
    return this.native.details.authid
  }

  getSessionDetails() {
    return this.native.details
  }

  /** arg goes with a call that returns its stream, so not with input, which offers one. */
  async openRPCStream(procedure: string, input = false, arg?: Uint8Array): Promise<RPCStreamPair> {
    const cancellation = new AbortController()
    let stream: RPCStream
    let failure: unknown
    let value: unknown
    if (input) {
      const offered = await this.native.offerStream()
      stream = offered.stream
      void this.native.call(procedure).arg(null).arg(offered.reference).signal(cancellation.signal).send()
        .catch((error: unknown) => {
          failure = error
          return stream.close()
        })
    } else {
      const call = this.native.call(procedure).signal(cancellation.signal)
      const result = await (arg ? call.arg(arg) : call)
      value = result.args[0]
      stream = await result.argStream(1)
    }
    const close = async () => {
      cancellation.abort()
      await stream.close()
    }
    return {
      value,
      readable: new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const value = await stream.read()
            if (value === undefined && failure !== undefined) controller.error(failure)
            else if (value === undefined) controller.close()
            else controller.enqueue(value)
          } catch (error) {
            controller.error(failure ?? error)
          }
        },
        cancel: close,
      }),
      writable: new WritableStream<Uint8Array>({
        write: (data) => stream.write(data),
        close: () => stream.writeEof(),
        abort: close,
      }),
    }
  }
}

// The connection to the Hub that its sessions share, trusting certificates with these hashes.
let hub: { pool: TransportPool; hashes?: WebTransportCertHash[] } | undefined

/** Has the next session to the Hub open a new connection, as the shared one may have died
 * unnoticed. Open sessions keep theirs, which closes with the last. */
export function renewHubConnection() {
  const old = hub
  hub = undefined
  void old?.pool.close().catch(() => {})
}

globalThis.addEventListener?.('online', renewHubConnection)

export async function connectTransport(
  url: string,
  realm: string,
  authenticator: ClientAuthenticator,
  hashes?: WebTransportCertHash[],
) {
  const session = await connect(url, realm, {
    authenticator,
    serializer: new MsgPackSerializer(),
    serverCertificateHashes: hashes,
  })
  return new OwnedSession(session)
}

/** Connects to the Hub, over the connection its other sessions use. */
export async function connectHub(
  url: string,
  realm: string,
  authenticator: ClientAuthenticator,
  hashes?: WebTransportCertHash[],
) {
  const attempt = async (retry: boolean): Promise<OwnedSession> => {
    if (hub && hub.hashes !== hashes) renewHubConnection()
    const using = (hub ??= { pool: new TransportPool({ serverCertificateHashes: hashes }), hashes })
    try {
      return new OwnedSession(await connect(url, realm, {
        authenticator,
        serializer: new MsgPackSerializer(),
        transportPool: using.pool,
      }))
    } catch (error) {
      // Its connection was replaced meanwhile, which fails those still waiting for it.
      if (retry && hub !== using) return attempt(false)
      throw error
    }
  }
  return attempt(true)
}
