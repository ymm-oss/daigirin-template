import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isMain } from '../is-main.ts'

const scriptsDir = path.resolve(import.meta.dirname, '..')

describe('isMain', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-is-main-test-')),
    )
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const createFile = (name: string) => {
    const filePath = path.join(tmpDir, name)
    fs.writeFileSync(filePath, '')
    return filePath
  }

  test('実行されたファイルなら true、import されたファイルなら false を返す', () => {
    const entry = createFile('entry.ts')
    const imported = createFile('imported.ts')
    expect(isMain(pathToFileURL(entry).href, entry)).toBe(true)
    expect(isMain(pathToFileURL(imported).href, entry)).toBe(false)
  })

  test('シンボリックリンクを含むパスで実行されても true を返す', () => {
    const entry = createFile('entry.ts')
    const link = path.join(tmpDir, 'link')
    fs.symlinkSync(tmpDir, link, 'dir')
    expect(isMain(pathToFileURL(entry).href, path.join(link, 'entry.ts'))).toBe(
      true,
    )
  })

  test('実行されたファイルがないときは false を返す', () => {
    const entry = createFile('entry.ts')
    expect(isMain(pathToFileURL(entry).href, path.join(tmpDir, 'none'))).toBe(
      false,
    )
  })

  test('検査のスクリプトを、シンボリックリンクを含むパスで実行しても検査する', () => {
    const link = path.join(tmpDir, 'scripts')
    fs.symlinkSync(scriptsDir, link, 'dir')
    const result = spawnSync(
      process.execPath,
      [path.join(link, 'check-press-pdf.ts'), path.join(tmpDir, 'none.pdf')],
      { encoding: 'utf8' },
    )
    expect(result.stderr).toContain('does not exist')
    expect(result.status).toBe(1)
  })
})
