/**
 * Client side of uploading a file over deskconn's stream-based file-transfer
 * protocol (see services/fileStream.ts). Each upload opens its own stream and
 * does its own key exchange, so — unlike the old shared-session-key RPC this
 * replaces — nothing here is shared across windows/callers.
 */
import { type Session } from '@/services/xconn'
import { uploadFile, type UploadProgress } from '@/services/fileStream'
import { notifyFileChanged } from '@/utils/fileChanges'
import { joinPath } from '@/utils/filePath'

export type { UploadProgress }

export async function uploadFileToPath(
  session: Session,
  realm: string,
  destDir: string,
  fileName: string,
  file: Blob,
  onProgress?: (progress: UploadProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  await uploadFile(session, realm, destDir, fileName, file, onProgress, signal)
  notifyFileChanged(realm, joinPath(destDir, fileName))
}

// What was dropped, which has to be taken from the event before anything is awaited. A folder also
// appears as a file, but can't be read as one.
export function droppedItems(data: DataTransfer): (File | FileSystemDirectoryEntry)[] {
  return Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .map((item) => {
      const entry = item.webkitGetAsEntry()
      return entry?.isDirectory ? (entry as FileSystemDirectoryEntry) : item.getAsFile()
    })
    .filter((item) => item !== null)
}
