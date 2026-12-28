import { beforeEach, expect, it, vi } from 'vitest'
import type { Session } from '@/services/xconn'

const { pages, uploadFile, createFolders } = vi.hoisted(() => ({
  pages: {} as Record<string, unknown>,
  uploadFile: vi.fn(),
  createFolders: vi.fn(),
}))
vi.mock('@/services/fileStream', () => ({ uploadFile, createFolders }))
vi.mock('@/utils/remoteFileDrag', async (original) => ({ ...(await original<object>()), remoteFile: vi.fn() }))
vi.mock('@/utils/fileBrowse', () => ({
  createFileBrowser: () => ({ browseFiles: async (path: string, cursor = '') => pages[path + cursor] }),
}))
import { readRemoteFolder, writeFolder } from '../folderCopy'

const session = {} as Session
const signal = new AbortController().signal
const entry = (path: string, type = 'file', size = 1) => ({
  name: path.split('/').pop(), path, type, size, is_dir: type === 'directory', is_symlink: type === 'symlink',
  mode: type === 'directory' ? 'drwxr-x---' : '-rwxr-xr-x',
})
const file = (path: string) => ({ path, size: 4, mode: 0o755, open: async () => new Blob(['data']) })

beforeEach(() => {
  for (const key of Object.keys(pages)) delete pages[key]
  uploadFile.mockReset()
  createFolders.mockReset()
})

it('lists every page and level of a folder, counting links instead of following them', async () => {
  pages['/p'] = { mode: 'drwx------', entries: [entry('/p/sub', 'directory')], has_more: true, next_cursor: '#2' }
  pages['/p#2'] = { mode: 'drwx------', entries: [entry('/p/a'), entry('/p/link', 'symlink'), entry('/p/pipe', 'other')] }
  pages['/p/sub'] = { entries: [entry('/p/sub/b'), entry('/p/sub/empty', 'directory')] }
  pages['/p/sub/empty'] = { entries: [] }
  const tree = await readRemoteFolder(session, { realm: 'office', path: '/p' }, signal)
  expect(tree.mode).toBe(0o700)
  expect(tree.folders).toEqual([{ path: 'sub', mode: 0o750 }, { path: 'sub/empty', mode: 0o750 }])
  expect(tree.files.map((f) => [f.path, f.mode])).toEqual([['a', 0o755], ['sub/b', 0o755]])
  expect(tree.skipped).toBe(2)
})

it.each(['..', '../x', 'a\\b', ''])('refuses the name %j, which could land outside the folder', async (name) => {
  pages['/p'] = { mode: '', entries: [{ ...entry('/p/a'), name }] }
  await expect(readRemoteFolder(session, { realm: 'office', path: '/p' }, signal)).rejects.toThrow('can’t be copied')
})

it('writes everything under the folder, ending at the full size', async () => {
  const progress = vi.fn()
  await writeFolder(session, 'pc', '/home', 'p', { folders: [{ path: 'sub', mode: 0 }], mode: 0o700, files: [file('a'), file('sub/b')], skipped: 0 }, progress, signal)
  expect(createFolders).toHaveBeenCalledWith(session, 'pc', '/home', [{ path: 'p', mode: 0o700 }, { path: 'p/sub', mode: 0 }], signal)
  expect(uploadFile.mock.calls.map((c) => [c[3], c[7]])).toEqual([['p/a', 0o755], ['p/sub/b', 0o755]])
  expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({ sent: 8, total: 8, filesDone: 2 }))
})

it('stops at the first failure and says which file it was', async () => {
  uploadFile.mockRejectedValue(new Error('disk full'))
  const files = Array.from({ length: 20 }, (_, i) => file(`f${i}`))
  await expect(writeFolder(session, 'pc', '/home', 'p', { folders: [], mode: 0, files, skipped: 0 }, () => {}, signal)).rejects.toThrow('f0: disk full')
  expect(uploadFile.mock.calls.length).toBeLessThanOrEqual(4)
})
