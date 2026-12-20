import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const {
  DEFAULT_ENTRY_CONFIG,
  getArticleFiles,
  getArticleEntries,
  getBookEntries,
  getEntryConfigItems,
  getGeneratedEntryPath,
  getGeneratedFileName,
  getGeneratedTitle,
  getTocItems,
  toEntryFilePath,
  toTocHrefPath,
  uniqueEntryPaths,
} = require('../getArticleEntries.cts') as {
  DEFAULT_ENTRY_CONFIG: Array<Record<string, unknown>>
  getArticleFiles: (articlesDir: string, articlesConfigPath: string) => string[]
  getArticleEntries: (manuscriptsDir?: string) => string[]
  getBookEntries: (manuscriptsDir?: string) => string[]
  getEntryConfigItems: (configPath: string) => Array<Record<string, unknown>>
  getGeneratedEntryPath: (fileName: string, manuscriptsDir?: string) => string
  getGeneratedFileName: (id: 'index' | 'authors' | 'colophon') => string
  getGeneratedTitle: (
    id: 'index' | 'authors' | 'colophon',
    title?: string,
  ) => string
  getTocItems: (manuscriptsDir?: string) => Array<Record<string, unknown>>
  toEntryFilePath: (filePath: string) => string
  toTocHrefPath: (filePath: string) => string
  uniqueEntryPaths: (entryPaths: string[]) => string[]
}

// 設定の誤りの警告（console.warn）をテストの出力に出さず、内容を確かめられるようにする。
let warnSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warnSpy.mockRestore()
})

function warnings() {
  return warnSpy.mock.calls.map((args) => String(args[0]))
}

describe('getArticleFiles', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-articles-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const articlesDir = () => path.join(tmpDir, 'articles')
  const configPath = () => path.join(tmpDir, 'articles.yml')

  function createArticles(...names: string[]) {
    fs.mkdirSync(articlesDir(), { recursive: true })
    for (const name of names) {
      fs.writeFileSync(path.join(articlesDir(), name), '')
    }
  }

  test('articles ディレクトリが存在しない場合は空配列を返す', () => {
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual([])
  })

  test('articles.yml がない場合はアルファベット順で返す', () => {
    createArticles('c.md', 'a.md', 'b.md')
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual(['a.md', 'b.md', 'c.md'])
  })

  test('articles.yml の順番に従って返す', () => {
    createArticles('a.md', 'b.md', 'c.md')
    fs.writeFileSync(configPath(), '- c.md\n- a.md\n- b.md\n')
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual(['c.md', 'a.md', 'b.md'])
  })

  test('articles.yml に存在しないファイルは除外する', () => {
    createArticles('a.md')
    fs.writeFileSync(configPath(), '- a.md\n- missing.md\n')
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual(['a.md'])
  })

  test('articles.yml が空のときはアルファベット順で返す', () => {
    createArticles('b.md', 'a.md')
    fs.writeFileSync(configPath(), '# コメントのみ\n')
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual(['a.md', 'b.md'])
  })

  test('articles.yml のエントリが全て存在しないファイルの場合はアルファベット順で返す', () => {
    createArticles('a.md', 'b.md')
    fs.writeFileSync(configPath(), '- missing1.md\n- missing2.md\n')
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual(['a.md', 'b.md'])
  })

  test('.md 以外のファイルは除外する', () => {
    createArticles('a.md', 'b.txt', 'c.md')
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual(['a.md', 'c.md'])
  })

  test('Windows 改行（CRLF）の articles.yml も正しくパースする', () => {
    createArticles('a.md', 'b.md')
    fs.writeFileSync(configPath(), '- b.md\r\n- a.md\r\n')
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual(['b.md', 'a.md'])
  })
})

describe('entry config utilities', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'daigirin-entry-config-test-'),
    )
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const configPath = () => path.join(tmpDir, 'entry.yml')

  test('entry.yml の構成定義を読み込める', () => {
    fs.writeFileSync(
      configPath(),
      [
        '- type: generated',
        '  id: index',
        '  toc: false',
        '- type: page',
        '  title: はじめに',
        '  file: pages/preface.md',
        '  toc: true',
        '- type: articles',
        '  toc: true',
      ].join('\n'),
    )

    const result = getEntryConfigItems(configPath())
    expect(result).toEqual([
      { type: 'generated', id: 'index', title: '', toc: false },
      { type: 'page', title: 'はじめに', file: 'pages/preface.md', toc: true },
      { type: 'articles', toc: true },
    ])
  })

  test('page の toc が未指定の場合は true になる', () => {
    fs.writeFileSync(
      configPath(),
      '- type: page\n  title: はじめに\n  file: pages/preface.md\n',
    )

    const result = getEntryConfigItems(configPath())
    expect(result).toEqual([
      { type: 'page', title: 'はじめに', file: 'pages/preface.md', toc: true },
    ])
  })

  test('generated の id からファイル名を解決できる', () => {
    expect(getGeneratedFileName('index')).toBe('index.md')
    expect(getGeneratedFileName('authors')).toBe('authors.md')
    expect(getGeneratedFileName('colophon')).toBe('colophon.md')
  })

  test('generated のタイトルは未指定時に既定値を返す', () => {
    expect(getGeneratedTitle('index')).toBe('目次')
    expect(getGeneratedTitle('authors')).toBe('著者紹介')
    expect(getGeneratedTitle('colophon')).toBe('奥付')
    expect(getGeneratedTitle('authors', '執筆者')).toBe('執筆者')
  })

  test('entry 用パスは html を md に変換する', () => {
    expect(toEntryFilePath('pages/preface.html')).toBe('pages/preface.md')
    expect(toEntryFilePath('pages/preface.md')).toBe('pages/preface.md')
  })

  test('目次リンク用パスは md を html に変換する', () => {
    expect(toTocHrefPath('pages/preface.md')).toBe('pages/preface.html')
    expect(toTocHrefPath('pages/preface.html')).toBe('pages/preface.html')
  })

  test('entry パスの重複は先頭のみ残す', () => {
    expect(
      uniqueEntryPaths([
        'generated/index.md',
        'pages/preface.md',
        'pages/preface.md',
        'articles/sample0.md',
        'articles/sample0.md',
      ]),
    ).toEqual(['generated/index.md', 'pages/preface.md', 'articles/sample0.md'])
  })
})

describe('getArticleFiles の articles.yml の誤り', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-articles-warn-'))
    fs.mkdirSync(path.join(tmpDir, 'articles'))
    for (const name of ['a.md', 'b.md', 'note.txt']) {
      fs.writeFileSync(path.join(tmpDir, 'articles', name), '')
    }
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  function run(yaml: string) {
    const configPath = path.join(tmpDir, 'articles.yml')
    fs.writeFileSync(configPath, yaml)
    return getArticleFiles(path.join(tmpDir, 'articles'), configPath)
  }

  test('articles キーの配列も読む', () => {
    expect(run('articles:\n  - b.md\n  - a.md\n')).toEqual(['b.md', 'a.md'])
  })

  test('ないファイルは警告を出して除く', () => {
    expect(run('- a.md\n- missing.md\n')).toEqual(['a.md'])
    expect(warnings()).toEqual([
      'Warning: articles.yml の missing.md が articles ディレクトリにないため、除きます。',
    ])
  })

  test('.md でないファイルは警告を出して除く', () => {
    expect(run('- note.txt\n- a.md\n')).toEqual(['a.md'])
    expect(warnings()[0]).toContain('note.txt は .md ファイルではない')
  })

  test('重複したファイルは警告を出して 1 つにする', () => {
    expect(run('- a.md\n- b.md\n- a.md\n')).toEqual(['a.md', 'b.md'])
    expect(warnings()[0]).toContain('a.md が重複している')
  })

  test('有効なファイルがあれば警告を出さない', () => {
    run('- a.md\n')
    expect(warnings()).toEqual([])
  })

  test('YAML として読めない場合はエラーにする', () => {
    expect(() => run('- [\n')).toThrow(
      'articles.yml の YAML パースに失敗しました',
    )
  })
})

describe('getEntryConfigItems の entry.yml の誤り', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-entry-warn-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  function run(yaml: string) {
    const configPath = path.join(tmpDir, 'entry.yml')
    fs.writeFileSync(configPath, yaml)
    return getEntryConfigItems(configPath)
  }

  test('entries キーの配列も読む', () => {
    expect(run('entries:\n  - type: articles\n    toc: false\n')).toEqual([
      { type: 'articles', toc: false },
    ])
  })

  test('ファイルがない場合は既定の構成を返し、警告を出さない', () => {
    expect(getEntryConfigItems(path.join(tmpDir, 'missing.yml'))).toEqual(
      DEFAULT_ENTRY_CONFIG,
    )
    expect(warnings()).toEqual([])
  })

  test.each([
    [
      'type の綴りが違う',
      '- type: artciles\n',
      'type は generated、page、articles のどれか',
    ],
    ['type がない', '- toc: true\n', '（未指定）'],
    [
      'generated の id が違う',
      '- type: generated\n  id: toc\n',
      'generated の id は',
    ],
    [
      'page の file がない',
      '- type: page\n  title: a\n',
      'page には title と file',
    ],
    [
      '項目がオブジェクトでない',
      '- articles\n',
      'type などを持つ項目ではありません',
    ],
  ])('%s項目は、何番目かと理由を警告して除く', (_, item, reason) => {
    const result = run(`- type: articles\n${item}`)
    expect(result).toEqual([{ type: 'articles', toc: true }])
    expect(warnings()[0]).toContain('entry.yml の 2 番目の項目を除きます。')
    expect(warnings()[0]).toContain(reason)
  })

  test('有効な項目がない場合は警告を出して既定の構成を返す', () => {
    expect(run('- type: unknown\n')).toEqual(DEFAULT_ENTRY_CONFIG)
    expect(warnings().at(-1)).toContain('既定の構成を使います')
  })

  test('YAML として読めない場合はエラーにする', () => {
    expect(() => run('- type: [\n')).toThrow(
      'entry.yml の YAML パースに失敗しました',
    )
  })
})

describe('getBookEntries と getTocItems', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-book-entries-'))
    fs.mkdirSync(path.join(tmpDir, 'config'))
    fs.mkdirSync(path.join(tmpDir, 'articles'))
    for (const name of ['b.md', 'a.md']) {
      fs.writeFileSync(path.join(tmpDir, 'articles', name), '')
    }
    fs.writeFileSync(
      path.join(tmpDir, 'config', 'entry.yml'),
      [
        '- type: generated',
        '  id: index',
        '  toc: false',
        '- type: page',
        '  title: はじめに',
        '  file: pages/preface.md',
        '- type: page',
        '  title: はじめに（2 つ目）',
        '  file: pages/preface.html',
        '- type: articles',
        '- type: generated',
        '  id: authors',
        '- type: generated',
        '  id: colophon',
        '  toc: false',
      ].join('\n'),
    )
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  test('entry.yml の順番で entry を作り、重複を除く', () => {
    expect(getBookEntries(tmpDir)).toEqual([
      'generated/index.md',
      'pages/preface.md',
      'articles/a.md',
      'articles/b.md',
      'generated/authors.md',
      'generated/colophon.md',
    ])
  })

  test('edited/ にあるファイルを優先する', () => {
    fs.mkdirSync(path.join(tmpDir, 'edited'))
    fs.writeFileSync(path.join(tmpDir, 'edited', 'colophon.md'), '')
    expect(getBookEntries(tmpDir)).toContain('edited/colophon.md')
    expect(getGeneratedEntryPath('colophon.md', tmpDir)).toBe(
      'edited/colophon.md',
    )
    expect(getGeneratedEntryPath('index.md', tmpDir)).toBe('generated/index.md')
  })

  test('articles.yml の順番で記事の entry を作る', () => {
    fs.writeFileSync(path.join(tmpDir, 'config', 'articles.yml'), '- b.md\n')
    expect(getArticleEntries(tmpDir)).toEqual(['articles/b.md'])
  })

  test('目次には toc: true の項目だけを、リンク用のパスで並べる', () => {
    expect(getTocItems(tmpDir)).toEqual([
      { type: 'page', title: 'はじめに', file: 'pages/preface.html' },
      { type: 'page', title: 'はじめに（2 つ目）', file: 'pages/preface.html' },
      { type: 'articles' },
      { type: 'generated', title: '著者紹介', file: 'generated/authors.html' },
    ])
  })

  test('entry.yml がない場合は既定の構成を使う', () => {
    fs.rmSync(path.join(tmpDir, 'config', 'entry.yml'))
    expect(getBookEntries(tmpDir)).toEqual([
      'generated/index.md',
      'pages/preface.md',
      'articles/a.md',
      'articles/b.md',
      'generated/authors.md',
      'generated/colophon.md',
    ])
  })
})
