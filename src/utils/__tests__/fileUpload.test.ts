import { expect, it } from 'vitest'
import { droppedItems } from '../fileUpload'

function item(kind: string, name: string, isDirectory = false) {
  return { kind, getAsFile: () => new File(['x'], name), webkitGetAsEntry: () => ({ isDirectory, name }) }
}

it('takes dropped files and folders, leaving out text', () => {
  const items = [item('file', 'a.txt'), item('file', 'folder', true), item('string', 'text')]
  const dropped = droppedItems({ items } as unknown as DataTransfer)
  expect(dropped.map((d) => d.name)).toEqual(['a.txt', 'folder'])
  expect(dropped.map((d) => d instanceof File)).toEqual([true, false])
})
