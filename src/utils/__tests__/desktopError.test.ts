import { expect, it } from 'vitest'
import { ApplicationError } from '@/services/xconn'
import { isFileNotFoundError } from '../desktopError'

it('tells a missing file from other errors by the text deskconnd sends with them', () => {
  const error = (text: string) => new ApplicationError('wamp.error.invalid_argument', { args: [text] })
  expect(isFileNotFoundError(error('lstat /home/me/a.txt: no such file or directory'))).toBe(true)
  expect(isFileNotFoundError(error('CreateFile C:\\a.txt: The system cannot find the file specified.'))).toBe(true)
  expect(isFileNotFoundError(error('lstat /root/a.txt: permission denied'))).toBe(false)
})
