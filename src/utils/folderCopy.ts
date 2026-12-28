/** Copying a whole folder to a machine, from another machine or from the computer. */
import { type Session } from '@/services/xconn'
import { createFolders, uploadFile, type UploadProgress, type UploadSource } from '@/services/fileStream'
import { formatDesktopError } from '@/utils/desktopError'
import { createFileBrowser } from '@/utils/fileBrowse'
import { permissions, remoteFile, type RemoteFile } from '@/utils/remoteFileDrag'

type TreeFile = { path: string; size: number; mode: number; open: () => Promise<Blob | UploadSource> }

/** Paths are relative to the folder itself, separated by '/' whatever the machine. */
export type FolderTree = {
  folders: { path: string; mode: number }[]
  /** The folder's own permissions; 0, as for all of these, for the machine's default. */
  mode: number
  files: TreeFile[]
  /** Links and devices, which are left out. */
  skipped: number
}

// The other machine names these: one with a separator could be written outside the folder.
function childPath(parent: string, name: string): string {
  if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) throw new Error(`“${name}” can’t be copied: its name has a slash.`)
  return parent ? `${parent}/${name}` : name
}

// Says which of the folder's items it was.
async function naming<T>(path: string, work: Promise<T>): Promise<T> {
  try {
    return await work
  } catch (err) {
    throw path ? new Error(`${path}: ${formatDesktopError(err, 'couldn’t be copied')}`) : err
  }
}

// Browsed folder by folder: the machine's recursive listing doesn't tell links from files.
export async function readRemoteFolder(session: Session, source: RemoteFile, signal: AbortSignal): Promise<FolderTree> {
  const { browseFiles } = createFileBrowser(session)
  const tree: FolderTree = { folders: [], mode: 0, files: [], skipped: 0 }
  const waiting = [{ path: source.path, relative: '' }]
  for (let folder = waiting.pop(); folder; folder = waiting.pop()) {
    const { path, relative } = folder
    let cursor: string | undefined
    do {
      signal.throwIfAborted()
      const page = await naming(relative, browseFiles(path, cursor, 1000))
      if (!relative) tree.mode = permissions(page.mode)
      for (const entry of page.entries ?? []) {
        if (entry.is_symlink || (!entry.is_dir && entry.type !== 'file')) {
          tree.skipped++
          continue
        }
        const child = childPath(relative, entry.name)
        if (entry.is_dir) {
          tree.folders.push({ path: child, mode: permissions(entry.mode) })
          waiting.push({ path: entry.path, relative: child })
        } else {
          tree.files.push({
            path: child,
            size: entry.size,
            mode: permissions(entry.mode),
            open: () => remoteFile(session, { realm: source.realm, path: entry.path }),
          })
        }
      }
      cursor = page.has_more ? page.next_cursor : undefined
    } while (cursor)
  }
  return tree
}

export async function readLocalFolder(source: FileSystemDirectoryEntry, signal: AbortSignal): Promise<FolderTree> {
  const tree: FolderTree = { folders: [], mode: 0, files: [], skipped: 0 }
  const waiting = [{ entry: source, relative: '' }]
  for (let folder = waiting.pop(); folder; folder = waiting.pop()) {
    const { entry, relative } = folder
    const reader = entry.createReader()
    // It hands them out some at a time, then none.
    for (;;) {
      signal.throwIfAborted()
      const entries = await naming(relative, new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject)))
      if (!entries.length) break
      for (const item of entries) {
        const child = childPath(relative, item.name)
        if (item.isDirectory) {
          tree.folders.push({ path: child, mode: 0 })
          waiting.push({ entry: item as FileSystemDirectoryEntry, relative: child })
        } else {
          const file = await naming(child, new Promise<File>((resolve, reject) => (item as FileSystemFileEntry).file(resolve, reject)))
          tree.files.push({ path: child, size: file.size, mode: 0, open: async () => file })
        }
      }
    }
  }
  return tree
}

/** Writes the tree as a new folder called `name` in `dir`. */
export async function writeFolder(
  session: Session,
  realm: string,
  dir: string,
  name: string,
  tree: FolderTree,
  onProgress: (progress: UploadProgress & { filesDone: number }) => void,
  signal: AbortSignal,
): Promise<void> {
  await createFolders(session, realm, dir, [
    { path: name, mode: tree.mode },
    ...tree.folders.map(({ path, mode }) => ({ path: `${name}/${path}`, mode })),
  ], signal)

  const total = tree.files.reduce((sum, file) => sum + file.size, 0)
  const start = Date.now()
  let sent = 0
  let filesDone = 0
  const count = (size: number) => {
    let counted = 0
    return (p: { sent: number; total: number }) => {
      const now = (size * p.sent) / Math.max(1, p.total)
      sent += now - counted
      counted = now
      if (p.sent >= p.total) filesDone++
      onProgress({ sent: Math.round(sent), total, speed: sent / Math.max(0.001, (Date.now() - start) / 1000), filesDone })
    }
  }

  // A few at once, as each small file is mostly waiting for the machines to answer.
  const abort = new AbortController()
  const stop = AbortSignal.any([signal, abort.signal])
  const waiting = tree.files.values()
  const errors: unknown[] = []
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (const file of waiting) {
      if (stop.aborted) return
      try {
        await naming(file.path, (async () => {
          const written = count(file.size)
          await uploadFile(session, realm, dir, `${name}/${file.path}`, await file.open(), (p) => {
            if (p.sent < p.total) written(p)
          }, stop, file.mode)
          written({ sent: 1, total: 1 })
        })())
      } catch (err) {
        errors.push(err)
        abort.abort()
        return
      }
    }
  }))
  if (errors.length) throw errors[0]
  signal.throwIfAborted()
}
