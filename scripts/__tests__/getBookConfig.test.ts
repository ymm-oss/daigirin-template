import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const { loadBookConfig, getTitle, getAuthor } =
  require('../getBookConfig.cts') as {
    loadBookConfig: (configPath?: string) => { title: string; author: string }
    getTitle: (configPath?: string) => string
    getAuthor: (configPath?: string) => string
  }

describe('loadBookConfig', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'daigirin-book-config-test-'),
    )
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const configPath = () => path.join(tmpDir, 'book.yml')

  test('title と author を返し、前後の空白を取り除く', () => {
    fs.writeFileSync(configPath(), "title: ' 本のタイトル '\nauthor: 著者\n")
    expect(loadBookConfig(configPath())).toEqual({
      title: '本のタイトル',
      author: '著者',
    })
    expect(getTitle(configPath())).toBe('本のタイトル')
    expect(getAuthor(configPath())).toBe('著者')
  })

  test("年号を含むタイトル（ゆめみより '23）をそのまま返す", () => {
    fs.writeFileSync(configPath(), "title: ゆめみより '23\n")
    expect(getTitle(configPath())).toBe("ゆめみより '23")
  })

  test('author を省略すると空文字を返す', () => {
    fs.writeFileSync(configPath(), 'title: 本のタイトル\n')
    expect(getAuthor(configPath())).toBe('')
  })

  test('ファイルがない場合はエラーにする', () => {
    expect(() => loadBookConfig(configPath())).toThrow(
      'book.yml が見つかりません',
    )
  })

  test.each([
    ['title がない', 'author: 著者\n'],
    ['title が空', "title: ''\n"],
    ['title が文字列でない', 'title:\n  - a\n'],
    ['空ファイル', ''],
    ['オブジェクトでない', '- item\n'],
  ])('%s場合はエラーにする', (_, content) => {
    fs.writeFileSync(configPath(), content)
    expect(() => loadBookConfig(configPath())).toThrow(
      'book.yml に本のタイトル（title）を書いてください。',
    )
  })

  test('YAML として読めない場合はエラーにする', () => {
    fs.writeFileSync(configPath(), 'title: [\n')
    expect(() => loadBookConfig(configPath())).toThrow(
      'book.yml の YAML パースに失敗しました',
    )
  })

  test('リポジトリの book.yml を読める', () => {
    expect(getTitle()).not.toBe('')
  })
})
