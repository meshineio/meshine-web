import { expect, test, vi } from 'vitest'
import { loadManifestIcon, manifestIconFile } from '../manifestIcon'

const call = vi.fn()
vi.mock('@/stores/sessionCache', () => ({ useSessionCacheStore: () => ({ acquire: async () => ({ call }) }) }))

test("an app's icon file loads once for each app list", async () => {
  const icon = manifestIconFile('com.example.office', 'remote', 'icons/app.png')
  call.mockRejectedValueOnce(new Error('Offline'))
  await expect(loadManifestIcon(icon, [])).rejects.toThrow('Offline')
  call.mockResolvedValue({ args: [new Uint8Array([1, 2])] })
  const list: never[] = []
  expect(await loadManifestIcon(icon, list)).toBe('data:image/png;base64,AQI=')
  await loadManifestIcon(icon, list)
  expect(call.mock.calls).toEqual(Array(2).fill(['com.deskconn.manifest.file', ['remote', 'icons/app.png']]))
})
