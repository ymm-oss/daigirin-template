import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const { generateManuscripts } = require('../generate-manuscripts.cts') as {
  generateManuscripts: (manuscriptsDir?: string) => {
    writtenFiles: string[]
    articleCount: number
  }
}

describe('generateManuscripts', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-generate-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  function writeFile(relativePath: string, content: string) {
    const filePath = path.join(tmpDir, relativePath)
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, content)
  }

  function readGenerated(fileName: string) {
    return fs.readFileSync(path.join(tmpDir, 'generated', fileName), 'utf8')
  }

  function writeArticle(fileName: string, frontMatter: string[], body = '') {
    writeFile(
      `articles/${fileName}`,
      ['---', ...frontMatter, '---', '', body].join('\n'),
    )
  }

  test('book.yml・entry.yml・articles.yml と記事から 3 つのファイルを作る', () => {
    writeFile(
      'config/book.yml',
      [
        'title: テスト本',
        'author: 発行者',
        "articles_toc: '{title} | {author}'",
        'copyright_year: 2025',
        'colophon_rows:',
        '  - label: 印刷',
        '    value: 印刷所',
      ].join('\n'),
    )
    writeFile(
      'config/entry.yml',
      [
        '- type: generated',
        '  id: index',
        '  toc: false',
        '- type: page',
        '  title: はじめに',
        '  file: pages/preface.md',
        '- type: articles',
        '- type: generated',
        '  id: authors',
        '  toc: false',
      ].join('\n'),
    )
    writeFile('config/articles.yml', '- b.md\n- a.md\n')
    writeFile('pages/preface.md', '# はじめに\n')
    writeArticle('a.md', ['title: 記事A', 'author: 著者1', 'profile: 紹介1'])
    writeArticle('b.md', ['author: 著者2'], '# 記事B\n')

    const result = generateManuscripts(tmpDir)

    expect(result.articleCount).toBe(2)
    expect(result.writtenFiles.map((f) => path.relative(tmpDir, f))).toEqual([
      path.join('generated', 'index.md'),
      path.join('generated', 'authors.md'),
      path.join('generated', 'colophon.md'),
    ])
    expect(readGenerated('index.md')).toContain(
      [
        '# テスト本',
        '',
        '<nav id="toc" role="doc-toc">',
        '',
        '## 目次',
        '',
        '1. [はじめに](../pages/preface.html)',
        '1. [記事B | 著者2](../articles/b.html)',
        '1. [記事A | 著者1](../articles/a.html)',
      ].join('\n'),
    )
    expect(readGenerated('authors.md')).toContain(
      '### 著者2（記事B）\n\n著者の自己紹介を記述してください。',
    )
    expect(readGenerated('authors.md')).toContain('### 著者1（記事A）\n\n紹介1')
    expect(readGenerated('colophon.md')).toContain('© 2025 発行者')
    expect(readGenerated('colophon.md')).toContain('印刷所')
  })

  test('edited/ にあるファイルは、目次のリンクを edited/ に向ける', () => {
    writeFile('config/book.yml', 'title: 本\n')
    writeFile(
      'config/entry.yml',
      '- type: generated\n  id: authors\n  title: 執筆者\n',
    )
    writeFile('edited/authors.md', '# 手で直した著者紹介\n')

    generateManuscripts(tmpDir)

    expect(readGenerated('index.md')).toContain(
      '1. [執筆者](../edited/authors.html)',
    )
  })

  test('記事がなくても、3 つのファイルを作る', () => {
    writeFile('config/book.yml', 'title: 本\n')

    const result = generateManuscripts(tmpDir)

    expect(result.articleCount).toBe(0)
    expect(readGenerated('authors.md')).toContain('著者情報がありません')
  })

  test('book.yml がない場合はエラーにする', () => {
    expect(() => generateManuscripts(tmpDir)).toThrow(
      'book.yml が見つかりません',
    )
  })

  test('articles.yml に誤りがある場合は、ファイルを作らずにエラーにする', () => {
    writeFile('config/book.yml', 'title: 本\n')
    writeFile('config/articles.yml', '- missing.md\n')
    writeArticle('a.md', ['title: 記事A'])

    expect(() => generateManuscripts(tmpDir)).toThrow(
      'articles.yml の設定に誤りがあります。',
    )
    expect(fs.existsSync(path.join(tmpDir, 'generated'))).toBe(false)
  })

  test('記事の front matter が読めない場合はファイル名を添えたエラーにする', () => {
    writeFile('config/book.yml', 'title: 本\n')
    writeArticle('broken.md', ['title: ['])

    expect(() => generateManuscripts(tmpDir)).toThrow(
      'broken.md の front matter の YAML パースに失敗しました',
    )
  })

  test('リポジトリの原稿から生成できる', () => {
    // 実際の book/manuscripts を一時ディレクトリにコピーして生成し、リポジトリを汚さない。
    const repoManuscripts = path.join(__dirname, '../../book/manuscripts')
    for (const dir of ['config', 'articles', 'pages']) {
      fs.cpSync(path.join(repoManuscripts, dir), path.join(tmpDir, dir), {
        recursive: true,
      })
    }

    const result = generateManuscripts(tmpDir)

    expect(result.articleCount).toBeGreaterThan(0)
    expect(readGenerated('index.md')).toContain('../articles/')
  })
})
