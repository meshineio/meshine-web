import { beforeEach, expect, it, vi } from 'vitest'

const connect = vi.hoisted(() => vi.fn())
vi.mock('@xconnio/xconn', async (original) => ({
  ...(await original<typeof import('@xconnio/xconn')>()),
  connect,
}))

// Node has no window to come back online.
const events = new EventTarget()
vi.stubGlobal('addEventListener', events.addEventListener.bind(events))

const { AnonymousAuthenticator, connectHub, connectTransport, renewHubConnection } = await import('../xconn')
const open = (hashes?: WebTransportHash[]) =>
  connectHub('xconn://hub', 'realm', new AnonymousAuthenticator('user', {}), hashes)
const pools = () => connect.mock.calls.map(([, , options]) => options.transportPool)

beforeEach(() => {
  renewHubConnection()
  connect.mockReset().mockResolvedValue({})
})

it('shares a connection between the sessions to the Hub, and no others', async () => {
  await open()
  await open()
  await connectTransport('https://machine/wamp', 'realm', new AnonymousAuthenticator('user', {}))
  const [first, second, standalone] = pools()
  expect(first).toBeDefined()
  expect(second).toBe(first)
  expect(standalone).toBeUndefined()
})

it('uses a new connection once the browser is online again, or trusts other certificates', async () => {
  await open()
  events.dispatchEvent(new Event('online'))
  await open()
  const hashes = [{ algorithm: 'sha-256', value: new Uint8Array(32) }]
  await open(hashes)
  await open(hashes)
  const [before, online, trusted, again] = pools()
  expect(online).not.toBe(before)
  expect(trusted).not.toBe(online)
  expect(again).toBe(trusted)
})

it('connects again, once, if the connection was replaced meanwhile', async () => {
  connect.mockImplementationOnce(async () => {
    renewHubConnection()
    throw new Error('Transport pool closed')
  })
  await open()
  const [replaced, current] = pools()
  expect(current).not.toBe(replaced)

  connect.mockReset().mockImplementation(async () => {
    renewHubConnection()
    throw new Error('Transport pool closed')
  })
  await expect(open()).rejects.toThrow('Transport pool closed')
  expect(connect).toHaveBeenCalledTimes(2)
})

it('reports a failure to connect without trying again', async () => {
  connect.mockRejectedValue(new Error('authentication_failed'))
  await expect(open()).rejects.toThrow('authentication_failed')
  expect(connect).toHaveBeenCalledTimes(1)
})
