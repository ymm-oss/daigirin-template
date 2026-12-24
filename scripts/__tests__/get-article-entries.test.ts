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
} = require('../get-article-entries.cts') as {
  DEFAULT_ENTRY_CONFIG: Array<Record<string, unknown>>
  getArticleFiles: (articlesDir: string, articlesConfigPath: string) => string[]
  getArticleEntries: (manuscriptsDir?: string) => string[]
  getBookEntries: (manuscriptsDir?: string) => string[]
  getEntryConfigItems: (
    configPath: string,
    manuscriptsDir?: string,
  ) => Array<Record<string, unknown>>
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

  test('articles.yml に存在しないファイルがある場合はエラーにする', () => {
    createArticles('a.md')
    fs.writeFileSync(configPath(), '- a.md\n- missing.md\n')
    expect(() => getArticleFiles(articlesDir(), configPath())).toThrow(
      '2 番目: missing.md が articles ディレクトリにありません。',
    )
  })

  test('articles.yml が空のときはアルファベット順で返す', () => {
    createArticles('b.md', 'a.md')
    fs.writeFileSync(configPath(), '# コメントのみ\n')
    const result = getArticleFiles(articlesDir(), configPath())
    expect(result).toEqual(['a.md', 'b.md'])
  })

  test('articles.yml のエントリが全て存在しないファイルの場合は、すべての誤りをエラーにする', () => {
    createArticles('a.md', 'b.md')
    fs.writeFileSync(configPath(), '- missing1.md\n- missing2.md\n')
    expect(() => getArticleFiles(articlesDir(), configPath())).toThrow(
      [
        'articles.yml の設定に誤りがあります。直してから、もう一度実行してください。',
        '- 1 番目: missing1.md が articles ディレクトリにありません。',
        '- 2 番目: missing2.md が articles ディレクトリにありません。',
      ].join('\n'),
    )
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
    fs.mkdirSync(path.join(tmpDir, 'pages'))
    fs.writeFileSync(path.join(tmpDir, 'pages', 'preface.md'), '')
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

    const result = getEntryConfigItems(configPath(), tmpDir)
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

    const result = getEntryConfigItems(configPath(), tmpDir)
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
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-articles-error-'))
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

  test.each([
    [
      '.md でないファイル',
      '- a.md\n- note.txt\n',
      '2 番目: note.txt は .md ファイルではありません。',
    ],
    [
      '重複したファイル',
      '- a.md\n- b.md\n- a.md\n',
      '3 番目: a.md が重複しています。',
    ],
    ['空の項目', "- a.md\n- ''\n", '2 番目: ファイル名を書いてください。'],
    [
      '配列でない内容',
      'a.md\n',
      '項目の配列（- で始まる行）、または articles: の下に項目の配列を書いてください。',
    ],
  ])('%sはエラーにする', (_, yaml, message) => {
    expect(() => run(yaml)).toThrow(message)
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
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-entry-error-'))
    fs.mkdirSync(path.join(tmpDir, 'pages'))
    fs.writeFileSync(path.join(tmpDir, 'pages', 'preface.md'), '')
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  function run(yaml: string) {
    const configPath = path.join(tmpDir, 'entry.yml')
    fs.writeFileSync(configPath, yaml)
    return getEntryConfigItems(configPath, tmpDir)
  }

  test('entries キーの配列も読む', () => {
    expect(run('entries:\n  - type: articles\n    toc: false\n')).toEqual([
      { type: 'articles', toc: false },
    ])
  })

  test('ファイルがない場合は既定の構成を返す', () => {
    expect(getEntryConfigItems(path.join(tmpDir, 'missing.yml'))).toEqual(
      DEFAULT_ENTRY_CONFIG,
    )
  })

  test('項目が書かれていない（コメントだけの）場合は既定の構成を返す', () => {
    expect(run('# コメントだけ\n')).toEqual(DEFAULT_ENTRY_CONFIG)
  })

  test('page の file は .html で書いても .md のファイルを探す', () => {
    expect(
      run('- type: page\n  title: はじめに\n  file: pages/preface.html\n'),
    ).toEqual([
      {
        type: 'page',
        title: 'はじめに',
        file: 'pages/preface.html',
        toc: true,
      },
    ])
  })

  test.each([
    [
      'type の綴りが違う',
      '- type: artciles\n',
      'type は generated、page、articles のどれかにしてください（artciles）',
    ],
    ['type がない', '- toc: true\n', '（未指定）'],
    [
      'toc が true でも false でもない',
      '- type: articles\n  toc: no\n',
      'toc は true か false にしてください（no）',
    ],
    [
      '使えない項目がある',
      '- type: articles\n  tco: false\n',
      '使えない項目があります（tco）',
    ],
    [
      'generated の id が違う',
      '- type: generated\n  id: toc\n',
      'generated の id は',
    ],
    [
      'page の file がない',
      '- type: page\n  title: a\n',
      'page には title と file を書いてください',
    ],
    [
      'page の file のファイルがない',
      '- type: page\n  title: a\n  file: pages/missing.md\n',
      'page の file（pages/missing.md）がありません。',
    ],
    [
      '項目がオブジェクトでない',
      '- articles\n',
      'type などを持つ項目ではありません',
    ],
  ])('%s場合は、何番目かと理由をエラーにする', (_, item, reason) => {
    expect(() => run(`- type: articles\n${item}`)).toThrow(
      `entry.yml の設定に誤りがあります。直してから、もう一度実行してください。\n- 2 番目: `,
    )
    expect(() => run(`- type: articles\n${item}`)).toThrow(reason)
  })

  test('配列でない内容はエラーにする', () => {
    expect(() => run('type: articles\n')).toThrow(
      'entries: の下に項目の配列を書いてください。',
    )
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
    fs.mkdirSync(path.join(tmpDir, 'pages'))
    fs.writeFileSync(path.join(tmpDir, 'pages', 'preface.md'), '')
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
