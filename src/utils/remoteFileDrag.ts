/** Dragging an item of a machine's list to another folder or machine (see EmbeddedDesktopFiles.vue). */
import { ref } from 'vue'
import { type Session } from '@/services/xconn'
import { requestRange, retryLost, type UploadSource } from '@/services/fileStream'
import { createFileBrowser } from '@/utils/fileBrowse'

export const REMOTE_FILE_TYPE = 'application/x-deskconn-file'

export type RemoteFile = { realm: string; path: string }

/** What's being dragged from a list of this page, if anything. */
export const dragged = ref<RemoteFile | null>(null)
/** What was last moved, for the list it left: that may be another tab's. */
export const movedOut = ref<RemoteFile | null>(null)

/** Null for anything but what a list's drag carries: another page may offer the same type. */
export function parseRemoteFile(data: string): RemoteFile | null {
  try {
    const { realm, path } = JSON.parse(data)
    return typeof realm === 'string' && realm && typeof path === 'string' && path ? { realm, path } : null
  } catch {
    return null
  }
}

/** The permissions in a mode as the machine writes it ("-rwxr-xr-x"), always its owner's to write;
 * 0, the machine's default, if there are none. A link's own say nothing. */
export function permissions(mode: string): number {
  if (!/^[^L].*[rwx-]{9}$/.test(mode)) return 0
  return [...mode.slice(-9)].reduce((bits, c) => (bits << 1) | (c === '-' ? 0 : 1), 0) | 0o200
}

/** The file on its machine, to upload to another: read a part at a time, through the browser. */
export async function remoteFile(session: Session, { realm, path }: RemoteFile): Promise<UploadSource> {
  // Its size now, not when it was listed.
  const { size, type } = await createFileBrowser(session).browseFiles(path)
  if (type !== 'file') throw new Error('It isn’t a file or a folder.')
  return {
    size,
    read: (offset, length, signal) => retryLost(session, async (on) => {
      const { stream } = await requestRange(on, realm, path, offset, length, signal)
      const reader = stream.getReader()
      const parts: Uint8Array<ArrayBuffer>[] = []
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return new Blob(parts)
        parts.push(value.slice())
      }
    }, signal),
  }
}
