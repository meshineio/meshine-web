import { expect, it } from 'vitest'
import { parseRemoteFile, permissions } from '../remoteFileDrag'

it('reads a dragged file, and nothing else', () => {
  const file = { realm: 'office', path: '/home/me/config.yaml' }
  expect(parseRemoteFile(JSON.stringify(file))).toEqual(file)
  for (const bad of ['', 'null', '{}', '{"realm":"a","path":1}']) expect(parseRemoteFile(bad)).toBeNull()
})

it('reads permissions from a mode as Go writes it', () => {
  expect(permissions('-rwxr-x--x')).toBe(0o751)
  expect(permissions('drwxr-xr-x')).toBe(0o755)
  expect(permissions('ur-xr--r--')).toBe(0o744)
  expect(permissions('Lrwxrwxrwx')).toBe(0)
  expect(permissions('')).toBe(0)
})
