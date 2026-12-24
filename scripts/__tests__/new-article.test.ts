import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
type NewArticleOptions = { title?: string; author?: string }
const {
  toArticleName,
  buildArticleContent,
  appendToArticlesConfig,
  createArticle,
} = require('../new-article.cts') as {
  toArticleName: (input: string | undefined) => string
  buildArticleContent: (name: string, options?: NewArticleOptions) => string
  appendToArticlesConfig: (
    content: string,
    fileName: string,
  ) => string | undefined
  createArticle: (
    input: string | undefined,
    options?: NewArticleOptions,
    manuscriptsDir?: string,
  ) => {
    articlePath: string
    imagesDir: string
    addedToArticlesConfig: boolean
  }
}
const { readArticle } = require('../generate-manuscripts-utils.cts') as {
  readArticle: (
    file: string,
    content: string,
  ) => { file: string; title: string; author: string; profile: string }
}
const { getArticleFiles } = require('../get-article-entries.cts') as {
  getArticleFiles: (articlesDir: string, articlesConfigPath: string) => string[]
}

describe('toArticleName', () => {
  test('拡張子 .md を除いた名前を返す', () => {
    expect(toArticleName('your_chapter')).toBe('your_chapter')
    expect(toArticleName('your-chapter.md')).toBe('your-chapter')
    expect(toArticleName(' chapter1 ')).toBe('chapter1')
  })

  test('名前がないときはエラーにする', () => {
    expect(() => toArticleName(undefined)).toThrow(
      '記事のファイル名を指定してください',
    )
    expect(() => toArticleName('.md')).toThrow(
      '記事のファイル名を指定してください',
    )
  })

  test('英数字・ハイフン・アンダースコア以外を含む名前はエラーにする', () => {
    for (const name of ['私の記事', 'my chapter', '../escape', '_hidden']) {
      expect(() => toArticleName(name)).toThrow(
        '英数字、ハイフン（-）、アンダースコア（_）だけ',
      )
    }
  })
})

describe('buildArticleContent', () => {
  test('front matter と見出しに既定のタイトルと著者名を書く', () => {
    const content = buildArticleContent('your_chapter')
    expect(readArticle('your_chapter.md', content)).toEqual({
      file: 'your_chapter.md',
      title: '記事のタイトル',
      author: '著者名',
      profile: '著者の自己紹介文',
    })
    expect(content).toContain('class: content')
    expect(content).toContain('# 記事のタイトル')
    expect(content).toContain('./images_your_chapter/')
  })

  test('指定したタイトルと著者名を使い、YAML や HTML の記号があっても壊れない', () => {
    const content = buildArticleContent('c', {
      title: 'Swift: <async> & #await',
      author: 'ゆめみ 太郎',
    })
    expect(readArticle('c.md', content)).toMatchObject({
      title: 'Swift: &lt;async&gt; & #await',
      author: 'ゆめみ 太郎',
    })
    expect(content).toContain('\n# Swift: &lt;async&gt; & #await\n')
    expect(content).toContain(
      '<div class="doc-title">Swift: &lt;async&gt; &amp; #await</div>',
    )
  })
})

describe('appendToArticlesConfig', () => {
  test('ルートの配列の末尾に書き足し、コメントを残す', () => {
    const content = '# 記事の順番\n- a.md # 最初の記事\n- b.md\n'
    expect(appendToArticlesConfig(content, 'c.md')).toBe(
      '# 記事の順番\n- a.md # 最初の記事\n- b.md\n- c.md\n',
    )
  })

  test('articles: の下の配列にも書き足す', () => {
    expect(appendToArticlesConfig('articles:\n  - a.md\n', 'c.md')).toBe(
      'articles:\n  - a.md\n  - c.md\n',
    )
  })

  test('ファイル名が書かれていないときは書き足さない', () => {
    expect(appendToArticlesConfig('# - a.md\n', 'c.md')).toBeUndefined()
    expect(appendToArticlesConfig('[]\n', 'c.md')).toBeUndefined()
    expect(appendToArticlesConfig('', 'c.md')).toBeUndefined()
  })

  test('YAML として読めないときはエラーにする', () => {
    expect(() => appendToArticlesConfig('- [a.md\n', 'c.md')).toThrow(
      'articles.yml の YAML パースに失敗しました',
    )
  })
})

describe('createArticle', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-new-article-'))
    fs.mkdirSync(path.join(tmpDir, 'articles'))
    fs.mkdirSync(path.join(tmpDir, 'config'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const articlesDir = () => path.join(tmpDir, 'articles')
  const configPath = () => path.join(tmpDir, 'config', 'articles.yml')

  test('記事と画像のディレクトリを作る。articles.yml がなければ自動検出で本に入る', () => {
    const result = createArticle('your_chapter', {}, tmpDir)
    expect(result).toEqual({
      articlePath: path.join(articlesDir(), 'your_chapter.md'),
      imagesDir: path.join(articlesDir(), 'images_your_chapter'),
      addedToArticlesConfig: false,
    })
    expect(fs.statSync(result.imagesDir).isDirectory()).toBe(true)
    expect(fs.existsSync(configPath())).toBe(false)
    expect(getArticleFiles(articlesDir(), configPath())).toEqual([
      'your_chapter.md',
    ])
  })

  test('articles.yml に記事が並んでいれば書き足し、本に入るようにする', () => {
    fs.writeFileSync(path.join(articlesDir(), 'a.md'), '# A\n')
    fs.writeFileSync(configPath(), '- a.md\n')

    const result = createArticle('b', {}, tmpDir)
    expect(result.addedToArticlesConfig).toBe(true)
    expect(getArticleFiles(articlesDir(), configPath())).toEqual([
      'a.md',
      'b.md',
    ])
  })

  test('articles.yml がコメントだけなら書き換えない', () => {
    fs.writeFileSync(configPath(), '# - a.md\n')
    expect(createArticle('b', {}, tmpDir).addedToArticlesConfig).toBe(false)
    expect(fs.readFileSync(configPath(), 'utf8')).toBe('# - a.md\n')
  })

  test('同じ名前の記事があれば、上書きせずにエラーにする', () => {
    const articlePath = path.join(articlesDir(), 'a.md')
    fs.writeFileSync(articlePath, '書きかけの原稿')
    expect(() => createArticle('a.md', {}, tmpDir)).toThrow(
      'a.md はすでに articles ディレクトリにあります。',
    )
    expect(fs.readFileSync(articlePath, 'utf8')).toBe('書きかけの原稿')
  })

  test('articles.yml が読めないときは、記事を作らずにエラーにする', () => {
    fs.writeFileSync(configPath(), '- [a.md\n')
    expect(() => createArticle('b', {}, tmpDir)).toThrow('YAML パース')
    expect(fs.existsSync(path.join(articlesDir(), 'b.md'))).toBe(false)
    expect(fs.existsSync(path.join(articlesDir(), 'images_b'))).toBe(false)
  })
})
