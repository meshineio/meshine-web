import { sendRuntime } from '@xconnio/app-engine/bindings/js'

// Only pass a trusted session and grants approved for this app on this device.
export async function loadMeshineApp(
  host: { call(procedure: string, args: string[]): Promise<{ args?: unknown[] }> },
  session: { send(input: string): string },
  id: string,
  grants: Record<string, unknown>,
) {
  const result = await host.call('com.deskconn.manifest.get', [id])
  const bundle = result.args?.[0]
  if (!bundle) throw new Error('Missing Meshine manifest')
  return sendRuntime(session, { op: 'load_bundle', id, bundle, grants })
}
