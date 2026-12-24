import { createRequire } from 'node:module'

type Article = { file: string; title: string; author: string; profile: string }
type TocItem =
  | { type: 'generated'; title: string; file: string }
  | { type: 'page'; title: string; file: string }
  | { type: 'articles' }
type BookConfig = {
  title: string
  author: string
  articlesToc: string
  profileTemplate: string
  editionHistory: string
  copyrightYear: string
  colophonRows: Array<{ label: string; value: string }>
}

const require = createRequire(import.meta.url)
const {
  parseFrontMatter,
  findFirstHeading,
  resolveArticleTitle,
  resolveArticleAuthor,
  readArticle,
  applyTemplate,
  escapeMarkdown,
  escapeLinkText,
  toHardLineBreaks,
  getArticlesTocLabel,
  groupArticlesByAuthor,
  generateIndex,
  generateAuthors,
  generateColophon,
} = require('../generate-manuscripts-utils.cts') as {
  parseFrontMatter: (content: string, label?: string) => Record<string, unknown>
  findFirstHeading: (content: string) => string
  resolveArticleTitle: (
    frontMatter: Record<string, unknown>,
    content: string,
    fileName: string,
  ) => string
  resolveArticleAuthor: (frontMatter: Record<string, unknown>) => string
  readArticle: (file: string, content: string) => Article
  applyTemplate: (template: string, values: Record<string, string>) => string
  escapeMarkdown: (text: string) => string
  escapeLinkText: (text: string) => string
  toHardLineBreaks: (text: string) => string
  getArticlesTocLabel: (article: Article, articlesToc: string) => string
  groupArticlesByAuthor: (
    articles: Article[],
  ) => Map<string, { titles: string[]; profile: string }>
  generateIndex: (
    articles: Article[],
    tocItems: TocItem[],
    book: Pick<BookConfig, 'title' | 'articlesToc'>,
  ) => string
  generateAuthors: (
    articles: Article[],
    book: Pick<BookConfig, 'profileTemplate'>,
  ) => string
  generateColophon: (book: BookConfig) => string
}

const { DEFAULT_PROFILE_TEMPLATE } = require('../get-book-config.cts') as {
  DEFAULT_PROFILE_TEMPLATE: string
}

function article(overrides: Partial<Article> = {}): Article {
  return {
    file: 'sample.md',
    title: '記事タイトル',
    author: '著者名',
    profile: '',
    ...overrides,
  }
}

function book(overrides: Partial<BookConfig> = {}): BookConfig {
  return {
    title: '本',
    author: '発行者',
    articlesToc: '{title}',
    profileTemplate: DEFAULT_PROFILE_TEMPLATE,
    editionHistory: '初版',
    copyrightYear: '',
    colophonRows: [],
    ...overrides,
  }
}

describe('parseFrontMatter', () => {
  test('front matter を正しくパースできる', () => {
    const content = [
      '---',
      'title: タイトル',
      'author: 著者',
      '---',
      '',
      '本文',
    ].join('\n')
    expect(parseFrontMatter(content)).toEqual({
      title: 'タイトル',
      author: '著者',
    })
  })

  test('front matter がない場合は空オブジェクトを返す', () => {
    expect(parseFrontMatter('# 見出し\n\n本文')).toEqual({})
  })

  test('CRLF の front matter もパースできる', () => {
    const content = '---\r\ntitle: タイトル\r\n---\r\n\r\n本文'
    expect(parseFrontMatter(content)).toEqual({ title: 'タイトル' })
  })

  test('BOM 付きのファイルの front matter もパースできる', () => {
    expect(parseFrontMatter('﻿---\ntitle: タイトル\n---\n')).toEqual({
      title: 'タイトル',
    })
  })

  test('中身が空の front matter は空オブジェクトを返す', () => {
    expect(parseFrontMatter('---\n---\n本文')).toEqual({})
  })

  test('front matter がオブジェクトでない場合は空オブジェクトを返す', () => {
    expect(parseFrontMatter('---\n- a\n---\n')).toEqual({})
  })

  test('閉じの --- のあとに文字が続く行は front matter の終わりとみなさない', () => {
    expect(parseFrontMatter('---\ntitle: a\n----\n')).toEqual({})
  })

  test('YAML として読めない場合は label を添えたエラーにする', () => {
    expect(() =>
      parseFrontMatter('---\ntitle: [\n---\n', 'a.md の front matter'),
    ).toThrow('a.md の front matter の YAML パースに失敗しました')
  })
})

describe('findFirstHeading', () => {
  test('最初の H1 を返す', () => {
    expect(findFirstHeading('本文\n\n# 見出し1\n\n# 見出し2')).toBe('見出し1')
  })

  test('H2 以下は見出しとみなさない', () => {
    expect(findFirstHeading('## 小見出し\n')).toBe('')
  })

  test('閉じの # を取り除く', () => {
    expect(findFirstHeading('# 見出し ##\n')).toBe('見出し')
  })

  test('コードブロックの中のコメントは見出しとみなさない', () => {
    const content = [
      '```bash',
      '# インストールする',
      'yarn install',
      '```',
      '',
      '~~~~',
      '# これも違う',
      '~~~~',
      '',
      '# 本当の見出し',
    ].join('\n')
    expect(findFirstHeading(content)).toBe('本当の見出し')
  })

  test('長いフェンスの中にある短いフェンスでは、コードブロックを閉じない', () => {
    const content = ['````md', '```', '# 中', '```', '````', '# 外'].join('\n')
    expect(findFirstHeading(content)).toBe('外')
  })

  test('front matter の中の行は見出しとみなさない', () => {
    expect(findFirstHeading('---\n# comment: x\n---\n本文')).toBe('')
  })
})

describe('resolveArticleTitle', () => {
  test('front matter の title を優先して使う', () => {
    const result = resolveArticleTitle(
      { title: 'FMタイトル' },
      '---\ntitle: FMタイトル\n---\n\n# H1タイトル',
      'sample.md',
    )
    expect(result).toBe('FMタイトル')
  })

  test('front matter の title がなければ H1 を記事タイトルとして使う', () => {
    const result = resolveArticleTitle(
      {},
      ['---', 'author: 著者', '---', '', '# 記事タイトル', '本文'].join('\n'),
      'sample.md',
    )
    expect(result).toBe('記事タイトル')
  })

  test('title が空白だけの場合も H1 を使う', () => {
    expect(resolveArticleTitle({ title: '  ' }, '# H1', 'a.md')).toBe('H1')
  })

  test('front matter も H1 もない場合はファイル名（拡張子なし）を使う', () => {
    const result = resolveArticleTitle({}, '本文のみ', 'my-article.md')
    expect(result).toBe('my-article')
  })

  test('front matter の title は記法として解釈されないようにし、H1 は書かれた Markdown のまま使う', () => {
    expect(resolveArticleTitle({ title: 'Array<Int> 入門' }, '', 'a.md')).toBe(
      'Array&lt;Int&gt; 入門',
    )
    expect(resolveArticleTitle({}, '# `Array<Int>` 入門', 'a.md')).toBe(
      '`Array<Int>` 入門',
    )
  })
})

describe('resolveArticleAuthor', () => {
  test('front matter の author を返す', () => {
    expect(resolveArticleAuthor({ author: ' 著者名 ' })).toBe('著者名')
  })

  test('author がない場合は空文字を返す', () => {
    expect(resolveArticleAuthor({})).toBe('')
  })

  test('author が文字列や数値以外の場合は空文字を返す', () => {
    expect(resolveArticleAuthor({ author: ['a'] })).toBe('')
  })
})

describe('readArticle', () => {
  test('front matter から記事の情報を作る', () => {
    const content = [
      '---',
      'title: タイトル',
      'author: 著者',
      'profile: 自己紹介',
      '---',
    ].join('\n')
    expect(readArticle('a.md', content)).toEqual({
      file: 'a.md',
      title: 'タイトル',
      author: '著者',
      profile: '自己紹介',
    })
  })

  test('front matter が読めない場合はファイル名を添えたエラーにする', () => {
    expect(() => readArticle('broken.md', '---\ntitle: [\n---\n')).toThrow(
      'broken.md の front matter の YAML パースに失敗しました',
    )
  })
})

describe('applyTemplate', () => {
  test('複数の変数を置換できる', () => {
    const result = applyTemplate('{title}({author})[{file}]', {
      title: '記事タイトル',
      author: '著者名',
      file: 'sample',
    })
    expect(result).toBe('記事タイトル(著者名)[sample]')
  })

  test('同じ変数が複数箇所にある場合も全て置換する', () => {
    const result = applyTemplate('{title} - {title}', { title: 'ABC' })
    expect(result).toBe('ABC - ABC')
  })

  test('値の中のプレースホルダーは置換しない', () => {
    const result = applyTemplate('{title} / {author}', {
      title: '{author} の使い方',
      author: '著者名',
    })
    expect(result).toBe('{author} の使い方 / 著者名')
  })

  test('値にない変数はそのまま残す', () => {
    expect(applyTemplate('{title} {unknown}', { title: 'A' })).toBe(
      'A {unknown}',
    )
  })

  test('$& などの置換パターンを値に含めてもそのまま出す', () => {
    expect(applyTemplate('{title}', { title: '$& $1' })).toBe('$& $1')
  })
})

describe('escapeMarkdown', () => {
  // 実際に本を作るときと同じ VFM で HTML にして、元の文字のまま表示されることを確かめる。
  const { VFM } = require('@vivliostyle/vfm') as {
    VFM: (options: { partial: boolean }) => {
      process: (markdown: string) => Promise<unknown>
    }
  }
  const toDisplayedText = async (markdown: string) =>
    String(await VFM({ partial: true }).process(markdown))
      .replace(/<[^>]*>/g, '')
      .replace(/&#x3C;/g, '<')
      .replace(/&#x26;/g, '&')
      .trim()

  test.each([
    'Array<Int> と Result<T, E>',
    '__init__ と _private と *ポインター*',
    '`code` と $x$ と ~~取り消し~~',
    '{漢字|かんじ} と [入門] と C:\\temp',
    '&lt; と A & B',
    'C #',
  ])(
    '%s が、見出しとリンクの両方で、そのままの文字で表示される',
    async (text) => {
      const escaped = escapeMarkdown(text)
      expect(await toDisplayedText(`# ${escaped}`)).toBe(text)
      expect(
        await toDisplayedText(`1. [${escapeLinkText(escaped)}](a.html)`),
      ).toBe(text)
    },
  )

  test('記法にならない文字は変えない', () => {
    const text = "ゆめみより '23: snake_case と C# と A & B と {title}"
    expect(escapeMarkdown(text)).toBe(text)
  })
})

describe('escapeLinkText', () => {
  test('すでにエスケープされた文字は、二重にエスケープしない', () => {
    expect(escapeLinkText('Array\\<Int\\> \\[a\\]')).toBe(
      'Array\\<Int\\> \\[a\\]',
    )
  })

  test('末尾の \\ がリンクの ] を打ち消さないようにする', () => {
    expect(escapeLinkText('a\\')).toBe('a\\\\')
  })

  test('[ と ] と \\ をエスケープする', () => {
    expect(escapeLinkText('[draft] a\\b')).toBe('\\[draft\\] a\\\\b')
  })
})

describe('getArticlesTocLabel', () => {
  test('articles_toc テンプレートの変数を展開できる', () => {
    expect(getArticlesTocLabel(article(), '{title}({author})')).toBe(
      '記事タイトル(著者名)',
    )
  })

  test('articles_toc で {file} を拡張子なしで展開できる', () => {
    expect(
      getArticlesTocLabel(
        article({ file: 'sample-file.md' }),
        '{file}:{title}',
      ),
    ).toBe('sample-file:記事タイトル')
  })

  test('複数行のテンプレート（YAML の |）の末尾の改行を取り除く', () => {
    expect(getArticlesTocLabel(article(), '{title} | {author}\n')).toBe(
      '記事タイトル | 著者名',
    )
  })

  test('展開した結果が空の場合は title を使う', () => {
    expect(getArticlesTocLabel(article({ author: '' }), '{author}')).toBe(
      '記事タイトル',
    )
  })
})

describe('groupArticlesByAuthor', () => {
  test('著者ごとに記事をまとめ、最初の空でない profile を使う', () => {
    const result = groupArticlesByAuthor([
      article({ author: 'A', title: '1' }),
      article({ author: 'B', title: '2', profile: 'Bの紹介' }),
      article({ author: 'A', title: '3', profile: 'Aの紹介' }),
      article({ author: 'A', title: '4', profile: '使わない' }),
      article({ author: '', title: '5' }),
    ])
    expect([...result]).toEqual([
      ['A', { titles: ['1', '3', '4'], profile: 'Aの紹介' }],
      ['B', { titles: ['2'], profile: 'Bの紹介' }],
    ])
  })
})

describe('generateIndex', () => {
  test('articles_toc 設定を反映する', () => {
    const result = generateIndex([article()], [{ type: 'articles' }], {
      title: '書籍タイトル',
      articlesToc: '{title}({author})',
    })
    expect(result).toContain('[記事タイトル(著者名)](../articles/sample.html)')
  })

  test('entry.yml の順番で、articles を記事に展開して並べる', () => {
    const result = generateIndex(
      [
        article({ file: 'a.md', title: 'A' }),
        article({ file: 'b.md', title: 'B' }),
      ],
      [
        { type: 'page', title: 'はじめに', file: 'pages/preface.html' },
        { type: 'articles' },
        {
          type: 'generated',
          title: '著者紹介',
          file: 'generated/authors.html',
        },
      ],
      { title: '本', articlesToc: '{title}' },
    )
    expect(result).toContain(
      [
        '1. [はじめに](../pages/preface.html)',
        '1. [A](../articles/a.html)',
        '1. [B](../articles/b.html)',
        '1. [著者紹介](../generated/authors.html)',
      ].join('\n'),
    )
  })

  test('サブディレクトリの記事は、そのパスでリンクする', () => {
    const result = generateIndex(
      [article({ file: 'part1/a.md' })],
      [{ type: 'articles' }],
      { title: '本', articlesToc: '{title}' },
    )
    expect(result).toContain('](../articles/part1/a.html)')
  })

  test('タイトルの [ ] をエスケープしてリンクを壊さない', () => {
    const result = generateIndex(
      [article({ title: '[入門] Swift' })],
      [{ type: 'articles' }],
      { title: '本', articlesToc: '{title}' },
    )
    expect(result).toContain('1. [\\[入門\\] Swift](../articles/sample.html)')
  })

  test('書籍タイトルを H1 として含み、生成ファイルの注意書きを先頭に置く', () => {
    const result = generateIndex([], [], {
      title: 'テスト本',
      articlesToc: '{title}',
    })
    expect(result.startsWith('---\nclass: exclude-hashira\n---\n')).toBe(true)
    expect(result).toContain('自動生成されます')
    expect(result).toContain('# テスト本')
  })
})

describe('toHardLineBreaks', () => {
  test('改行を <br> にし、前後の空白行は取り除く', () => {
    expect(toHardLineBreaks('\n1 行目\n2 行目\n')).toBe('1 行目<br>\n2 行目')
  })

  test('空行は段落の区切りとして残す', () => {
    expect(toHardLineBreaks('a\nb\n\n  \nc\r\nd')).toBe('a<br>\nb\n\nc<br>\nd')
  })

  test('行末の <br> やスペース 2 つを取り除き、改行を二重にしない', () => {
    expect(toHardLineBreaks('a<br>\nb <BR />\nc  \nd')).toBe(
      'a<br>\nb<br>\nc<br>\nd',
    )
  })

  test('1 行だけのときはそのまま返す', () => {
    expect(toHardLineBreaks('初版')).toBe('初版')
  })
})

describe('generateAuthors', () => {
  test('profile の改行を <br> にし、書いた改行のとおりに改行する', () => {
    const result = generateAuthors(
      [article({ profile: '1 行目の自己紹介です。\n2 行目の自己紹介です。' })],
      book(),
    )
    expect(result).toContain(
      '\n\n1 行目の自己紹介です。<br>\n2 行目の自己紹介です。\n',
    )
  })

  test('著者のセクションを生成する', () => {
    const result = generateAuthors([article({ profile: '自己紹介文' })], book())
    expect(result).toContain('### 著者名（記事タイトル）\n\n自己紹介文')
  })

  test('author が空の記事はスキップする', () => {
    const result = generateAuthors([article({ author: '' })], book())
    expect(result).toContain('著者情報がありません')
  })

  test('同一著者の複数記事をまとめる', () => {
    const result = generateAuthors(
      [
        article({ title: '記事A', author: '著者X', profile: 'プロフィール' }),
        article({ title: '記事B', author: '著者X' }),
      ],
      book(),
    )
    expect(result).toContain('### 著者X（記事A、記事B）')
    // 著者セクションは1つだけ
    expect(result.split('著者X').length - 1).toBe(1)
  })

  test('profile がない場合は、書くよう促す文を入れる', () => {
    const result = generateAuthors([article()], book())
    expect(result).toContain('著者の自己紹介を記述してください。')
  })

  test('profile_template を反映し、記事タイトルの中の {profile} は置換しない', () => {
    const result = generateAuthors(
      [article({ title: '{profile} を書く', profile: '紹介' })],
      book({ profileTemplate: '{author}: {title} / {profile}' }),
    )
    expect(result).toContain('著者名: {profile} を書く / 紹介')
  })
})

describe('generateColophon', () => {
  test('書籍タイトルと発行者を含む', () => {
    const result = generateColophon(
      book({ title: 'テスト本', author: '発行者名' }),
    )
    expect(result).toContain('## テスト本')
    expect(result).toContain('© 発行者名')
  })

  test('edition_history を反映する', () => {
    const result = generateColophon(book({ editionHistory: '第2版' }))
    expect(result).toContain('第2版')
  })

  test('edition_history の改行を <br> にし、1 行につながらないようにする', () => {
    const result = generateColophon(
      book({ editionHistory: '2023年5月15日 初版\n2023年6月15日 第二版\n' }),
    )
    expect(result).toContain(
      '\n2023年5月15日 初版<br>\n2023年6月15日 第二版\n\n---',
    )
  })

  test('行末に <br> やスペース 2 つを書いていても、改行を二重にしない', () => {
    const result = generateColophon(
      book({
        editionHistory: '初版<br>\r\n2刷 <BR />\n第二版  \n第二版2刷',
      }),
    )
    expect(result).toContain('初版<br>\n2刷<br>\n第二版<br>\n第二版2刷\n')
  })

  test('書籍タイトルと発行者の < > がタグとして消えないようにする', () => {
    const result = generateColophon(book({ title: 'A<B>', author: 'C<D>' }))
    expect(result).toContain('## A&lt;B&gt;')
    expect(result).toContain('© C&lt;D&gt;')
  })

  test('copyright_year を © 表示に含める', () => {
    const result = generateColophon(book({ copyrightYear: '2025' }))
    expect(result).toContain('© 2025 発行者')
  })

  test('colophon_rows の内容を含む', () => {
    const result = generateColophon(
      book({ colophonRows: [{ label: '発行日', value: '2025年1月1日' }] }),
    )
    expect(result).toContain(
      [
        '  <div class="colophon-row">',
        '    <div class="colophon-label">発行日</div>',
        '    <div class="colophon-value">2025年1月1日</div>',
        '  </div>',
      ].join('\n'),
    )
  })
})
