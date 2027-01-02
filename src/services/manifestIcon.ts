import { bounded } from '@/services/openRuntime'
import { useCapabilitiesStore, type Capability } from '@/stores/capabilities'
import { useSessionCacheStore } from '@/stores/sessionCache'

/** What AppIcon shows for an app's own PNG file. */
export function manifestIconFile(realm: string, appId: string, path: string): string {
  return `manifest:${realm}/${appId}/${path}`
}

function parse(icon: string) {
  const [realm, appId, ...path] = icon.slice('manifest:'.length).split('/')
  return { realm: realm!, appId: appId!, path: path.join('/') }
}

/** The app list an icon comes with. A new one can mean that the app's files changed, or that the
 * desktop is back. */
export function manifestIconList(icon: string): Capability[] | null | undefined {
  return icon.startsWith('manifest:') ? useCapabilitiesStore().byRealm[parse(icon).realm] : undefined
}

const loads = new WeakMap<Capability[], Map<string, Promise<string>>>()

/** A URL for an icon from manifestIconFile, which loads once for each app list. */
export function loadManifestIcon(icon: string, list: Capability[]): Promise<string> {
  if (!loads.has(list)) loads.set(list, new Map())
  const icons = loads.get(list)!
  if (!icons.has(icon)) icons.set(icon, fetchIcon(icon))
  return icons.get(icon)!
}

async function fetchIcon(icon: string): Promise<string> {
  const { realm, appId, path } = parse(icon)
  const session = await bounded(useSessionCacheStore().acquire(realm))
  if (!session) throw new Error('Desktop is offline.')
  const result = await bounded(session.call('com.deskconn.manifest.file', [appId, path]))
  const bytes = Array.from(result.args?.[0] as Uint8Array, (byte) => String.fromCharCode(byte))
  return `data:image/png;base64,${btoa(bytes.join(''))}`
}
