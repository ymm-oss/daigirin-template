import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const { copyGeneratedToEdited, parseOptions } =
  require('../prepare-editable-manuscripts.cts') as {
    copyGeneratedToEdited: (
      options: { force: boolean },
      manuscriptsDir?: string,
    ) => { copied: string[]; skipped: string[]; generatedExists: boolean }
    parseOptions: (argv: string[]) => { force: boolean }
  }

describe('parseOptions', () => {
  test('--force があれば force にする', () => {
    expect(parseOptions(['--force'])).toEqual({ force: true })
    expect(parseOptions([])).toEqual({ force: false })
  })
})

describe('copyGeneratedToEdited', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-edited-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  function write(relativePath: string, content: string) {
    const filePath = path.join(tmpDir, relativePath)
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, content)
  }

  function read(relativePath: string) {
    return fs.readFileSync(path.join(tmpDir, relativePath), 'utf8')
  }

  test('generated/ がない場合は何もしない', () => {
    expect(copyGeneratedToEdited({ force: false }, tmpDir)).toEqual({
      copied: [],
      skipped: [],
      generatedExists: false,
    })
    expect(fs.existsSync(path.join(tmpDir, 'edited'))).toBe(false)
  })

  test('generated/ の .md だけを edited/ にコピーする', () => {
    write('generated/index.md', '目次')
    write('generated/authors.md', '著者紹介')
    write('generated/memo.txt', 'メモ')

    const result = copyGeneratedToEdited({ force: false }, tmpDir)

    expect(result.copied).toEqual(['authors.md', 'index.md'])
    expect(read('edited/index.md')).toBe('目次')
    expect(fs.existsSync(path.join(tmpDir, 'edited/memo.txt'))).toBe(false)
  })

  test('force でない場合は、手で直した edited/ のファイルを上書きしない', () => {
    write('generated/index.md', '新しい目次')
    write('edited/index.md', '手で直した目次')

    const result = copyGeneratedToEdited({ force: false }, tmpDir)

    expect(result).toEqual({
      copied: [],
      skipped: ['index.md'],
      generatedExists: true,
    })
    expect(read('edited/index.md')).toBe('手で直した目次')
  })

  test('force の場合は edited/ のファイルを上書きする', () => {
    write('generated/index.md', '新しい目次')
    write('edited/index.md', '手で直した目次')

    const result = copyGeneratedToEdited({ force: true }, tmpDir)

    expect(result.copied).toEqual(['index.md'])
    expect(read('edited/index.md')).toBe('新しい目次')
  })
})
