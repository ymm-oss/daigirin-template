import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const { loadBookConfig } = require('../get-book-config.cts') as {
  loadBookConfig: (configPath?: string) => { title: string; author: string }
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
    expect(loadBookConfig(configPath())).toMatchObject({
      title: '本のタイトル',
      author: '著者',
    })
    expect(loadBookConfig(configPath()).title).toBe('本のタイトル')
    expect(loadBookConfig(configPath()).author).toBe('著者')
  })

  test("年号を含むタイトル（ゆめみより '23）をそのまま返す", () => {
    fs.writeFileSync(configPath(), "title: ゆめみより '23\n")
    expect(loadBookConfig(configPath()).title).toBe("ゆめみより '23")
  })

  test('author を省略すると空文字を返す', () => {
    fs.writeFileSync(configPath(), 'title: 本のタイトル\n')
    expect(loadBookConfig(configPath()).author).toBe('')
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
    expect(loadBookConfig().title).not.toBe('')
  })
})

describe('loadBookConfig の生成の設定', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-book-gen-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  function load(yaml: string) {
    const configPath = path.join(tmpDir, 'book.yml')
    fs.writeFileSync(configPath, yaml)
    return loadBookConfig(configPath) as Record<string, unknown>
  }

  test('省略した項目は既定値にする', () => {
    expect(load('title: 本\n')).toEqual({
      title: '本',
      author: '',
      articlesToc: '{title}',
      profileTemplate: '### {author}（{title}）\n\n{profile}',
      editionHistory: '初版',
      copyrightYear: '',
      colophonRows: [],
    })
  })

  test('テンプレートと版の履歴は複数行の改行を保つ', () => {
    const result = load(
      [
        'title: 本',
        'profile_template: |',
        '  ### {author}',
        '',
        '  {profile}',
        'edition_history: |',
        '  2023年5月15日 初版',
        '  2023年6月15日 第二版',
      ].join('\n'),
    )
    expect(result.profileTemplate).toBe('### {author}\n\n{profile}\n')
    expect(result.editionHistory).toBe(
      '2023年5月15日 初版\n2023年6月15日 第二版\n',
    )
  })

  test('空白だけのテンプレートは既定値にする', () => {
    expect(load("title: 本\narticles_toc: '  '\n").articlesToc).toBe('{title}')
  })

  test('引用符なしの数値（copyright_year: 2025）も文字列として読む', () => {
    const result = load(
      [
        'title: 本',
        'copyright_year: 2025',
        'colophon_rows:',
        '  - label: 版',
        '    value: 2',
      ].join('\n'),
    )
    expect(result.copyrightYear).toBe('2025')
    expect(result.colophonRows).toEqual([{ label: '版', value: '2' }])
  })

  test('colophon_rows の値のない項目は空文字にする', () => {
    const result = load('title: 本\ncolophon_rows:\n  - label: 表紙\n')
    expect(result.colophonRows).toEqual([{ label: '表紙', value: '' }])
  })

  test('値を書いていない（null の）項目は、省略したときと同じにする', () => {
    expect(
      load('title: 本\nauthor:\nedition_history:\ncolophon_rows:\n'),
    ).toEqual(load('title: 本\n'))
  })

  test.each([
    ['綴りの違う項目', 'auther: 著者\n', '使えない項目があります（auther）'],
    [
      '文字列でない値',
      'edition_history:\n  - 初版\n',
      'edition_history には文字列を書いてください',
    ],
    [
      '配列でない colophon_rows',
      'colophon_rows:\n  label: 発行\n',
      'colophon_rows には、label と value の組みの配列',
    ],
    [
      'オブジェクトでない行',
      'colophon_rows:\n  - label: 発行\n  - 文字列\n',
      'colophon_rows の 2 番目: label と value を書いてください',
    ],
    [
      '行の綴りの違う項目',
      'colophon_rows:\n  - lable: 発行\n',
      'colophon_rows の 1 番目: 使えない項目があります（lable）',
    ],
    [
      '行の文字列でない値',
      'colophon_rows:\n  - label: 発行\n    value: [a]\n',
      'colophon_rows の 1 番目: value には文字列を書いてください',
    ],
  ])('%sは、理由を添えたエラーにする', (_, yaml, message) => {
    expect(() => load(`title: 本\n${yaml}`)).toThrow(message)
  })

  test('複数の誤りは、まとめて 1 つのエラーにする', () => {
    expect(() => load('title: 本\nauther: a\nauthor: [b]\n')).toThrow(
      /book\.yml の設定に誤りがあります[\s\S]*auther[\s\S]*author には文字列/,
    )
  })
})
