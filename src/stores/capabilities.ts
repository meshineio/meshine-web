import { ref } from 'vue'
import { defineStore } from 'pinia'

import type { Session } from '@/services/xconn'
import { useSessionCacheStore } from '@/stores/sessionCache'
import { formatDesktopError, isNoSuchProcedureException } from '@/utils/desktopError'
import { encryptedCall, withKeys } from '@/utils/encryptedCall'
import { decryptPayload } from '@/utils/encryption'

const PROCEDURE_LIST = 'com.deskconn.capabilities.list'
const PROCEDURE_WATCH = 'com.deskconn.capabilities.watch'
const PROCEDURE_SET = 'com.deskconn.admin.capabilities.set'

/** One app the machine's owner/admin can turn on or off (deskconnd's capabilities.list). */
export interface Capability {
  id: string
  name: string
  enabled: boolean
  /** Apps this one can't work without: turning one off turns this off too. */
  requires: string[]
  /** The procedure to exchange keys with before calling the app's procedures. */
  key_exchange?: string
  /** A manifest app: its UI is YAML the client renders (see RuntimeApp). */
  manifest?: boolean
  /** A manifest app's icon: a shared icon's name, the path of its own PNG file, or an https URL,
   * which the site's security policy blocks. */
  icon?: string
}

export const useCapabilitiesStore = defineStore('capabilities', () => {
  const sessionCacheStore = useSessionCacheStore()

  /** Per realm: missing until the machine answers, null if its deskconnd is too old to have
   * capabilities. */
  const byRealm = ref<Record<string, Capability[] | null>>({})

  /** reached, if given, rejects if the machine turns out to be offline: that fails this too, and
   * says nothing about its capabilities. */
  async function fetch(realm: string, reached?: Promise<unknown>) {
    const session = await sessionCacheStore.acquire(realm)
    if (!session) return
    try {
      byRealm.value[realm] =
        (await encryptedCall<Capability[]>(session, PROCEDURE_LIST)) ?? []
    } catch {
      try {
        await reached
      } catch {
        return
      }
      // Older deskconnd without capabilities: every app stays available.
      // One that has listed them before just failed this time: keep that list.
      byRealm.value[realm] ??= null
    }
  }

  const followed = new WeakSet<Session>()

  /** Keeps realm's list current until session ends, as apps are added, removed, enabled or
   * disabled. */
  async function follow(realm: string, session: Session) {
    if (followed.has(session)) return
    followed.add(session)
    let answered = false
    while (session.isConnected()) {
      try {
        await withKeys(session, async ({ session: pinned, keys }) => {
          const call = await pinned.callProgress(PROCEDURE_WATCH)
          call.registerProgress((result) => {
            if (!session.isConnected()) return
            const list = decryptPayload(result.args?.[0] as Uint8Array, keys.decryptKey)
            byRealm.value[realm] = JSON.parse(new TextDecoder().decode(list)) ?? []
            answered = true
          })
          await call.finalResultPromise
        })
      } catch (err) {
        // Older deskconnd can't be watched. One that answered before is only restarting.
        if (!answered && isNoSuchProcedureException(err)) break
      }
      // deskconnd ends each watch after a while, and losing the path to it does too.
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
    followed.delete(session)
  }

  /** Enables or disables an app; throws a readable message (e.g. not an owner/admin). */
  async function set(realm: string, id: string, enabled: boolean) {
    const session = await sessionCacheStore.acquire(realm)
    if (!session) throw new Error('Desktop is offline.')
    try {
      byRealm.value[realm] =
        (await encryptedCall<Capability[]>(session, PROCEDURE_SET, { id, enabled })) ?? []
    } catch (err) {
      throw new Error(formatDesktopError(err))
    }
  }

  /** False only for an app the machine reports as disabled; unknown apps (Settings,
   * viewers) and older machines count as enabled. */
  function isEnabled(realm: string, id: string): boolean {
    return byRealm.value[realm]?.find((c) => c.id === id)?.enabled ?? true
  }

  /** For apps served outside deskconnd (media-app's Pictures, Videos, Documents): only
   * shown while the machine lists them as enabled, i.e. while their process runs. Older
   * machines, without capabilities, serve them themselves. Not before the machine has
   * answered, or they'd show for a moment on one without them. */
  function isListed(realm: string, id: string): boolean {
    const list = byRealm.value[realm]
    return list === null || (list?.find((c) => c.id === id)?.enabled ?? false)
  }

  /** The app's key exchange; undefined on older machines, which serve every app with
   * deskconnd's own. */
  function keyExchange(realm: string, id: string): string | undefined {
    return byRealm.value[realm]?.find((c) => c.id === id)?.key_exchange
  }

  return { byRealm, fetch, follow, set, isEnabled, isListed, keyExchange }
})
