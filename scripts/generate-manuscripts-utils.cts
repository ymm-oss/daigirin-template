/**
 * 目次（index.md）・著者紹介（authors.md）・奥付（colophon.md）の本文を作る関数群。
 * ファイルを読み書きせず、文字列を受け取って文字列を返す。
 */

const { parseYaml, isRecord, toText } = require('./yaml-config.cts')

/** 生成に使う記事の情報。 */
type Article = {
  /** articles ディレクトリからの相対パス（例: sample0.md）。 */
  file: string
  /** 記事タイトル（Markdown）。 */
  title: string
  /** 著者名（Markdown）。 */
  author: string
  /** 自己紹介（Markdown）。 */
  profile: string
}

type TocItem =
  | { type: 'generated'; title: string; file: string }
  | { type: 'page'; title: string; file: string }
  | { type: 'articles' }

type ColophonRow = {
  label: string
  value: string
}

/** 生成に使う book.yml の設定（get-book-config.cts の loadBookConfig の戻り値）。 */
type BookConfig = {
  title: string
  author: string
  articlesToc: string
  profileTemplate: string
  editionHistory: string
  copyrightYear: string
  colophonRows: ColophonRow[]
}

// 生成するファイルの先頭。柱（ページ上部の見出し）を出さず、手で編集しないよう注意を書く。
const GENERATED_HEADER = [
  '---',
  'class: exclude-hashira',
  '---',
  '',
  '<!-- このファイルは自動生成されます。直接編集しないでください。 -->',
  '',
]

const AUTHORS_FALLBACK_TITLE = '無題'
const AUTHORS_FALLBACK_PROFILE = '著者の自己紹介を記述してください。'

// 先頭の front matter（--- と --- で囲んだ YAML）。中身が空でもよい。
const FRONT_MATTER_PATTERN =
  /^﻿?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/

/**
 * 記事本文先頭の front matter を抽出してオブジェクト化する。
 * front matter がない、またはオブジェクトでないときは空オブジェクトを返す。
 * YAML として読めないときは、label（ファイル名）を添えたエラーにする。
 */
function parseFrontMatter(
  content: string,
  label = 'front matter',
): Record<string, unknown> {
  const match = content.match(FRONT_MATTER_PATTERN)
  if (!match) return {}
  const parsed = parseYaml(match[1] ?? '', label)
  return isRecord(parsed) ? parsed : {}
}

/**
 * 本文の最初の H1 見出しを返す。front matter とコードブロックの中は見ない。
 * 見つからないときは空文字を返す。
 */
function findFirstHeading(content: string) {
  const body = content.replace(FRONT_MATTER_PATTERN, '')
  let fence: string | null = null
  for (const line of body.split(/\r?\n/)) {
    // ``` や ~~~ で囲んだコードブロックの中のコメント（# ...）を見出しと間違えない。
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (fence === null) {
        fence = marker
      } else if (marker[0] === fence[0] && marker.length >= fence.length) {
        fence = null
      }
      continue
    }
    if (fence !== null) continue

    const headingMatch = line.match(/^ {0,3}#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/)
    if (headingMatch) {
      return headingMatch[1].trim()
    }
  }
  return ''
}

/**
 * 文字列を、Markdown や HTML の記法として解釈されず、そのままの文字で表示される Markdown にする。
 * 例: Array<Int> の <Int> は、そのまま書くと HTML のタグとみなされて表示されない。
 * バックスラッシュでエスケープしないのは、book.yml のテンプレートで HTML のブロックの中に
 * 埋め込まれると、バックスラッシュがそのまま表示されるため。文字参照はどちらでも正しく表示される。
 * snake_case の _ や C# の # など、記法にならない文字は、生成したファイルを読みやすくするため変えない。
 */
function escapeMarkdown(text: string) {
  return text.replace(
    /[<>\\`*$[\]]|&(?=#?\w+;)|~(?=~)|(?<=~)~|(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])|\{(?=[^{}]*\|)|(?<=^|\s)#(?=#*\s*$)/g,
    (char: string) => {
      if (char === '<') return '&lt;'
      if (char === '>') return '&gt;'
      if (char === '&') return '&amp;'
      return `&#${char.charCodeAt(0)};`
    },
  )
}

/**
 * 記事タイトルを決定し、Markdown として返す。
 * front matter の title、本文中の H1、ファイル名（拡張子なし）の順で採用する。
 * front matter の title とファイル名は記法を含まない文字列として扱い、
 * H1 は、本文の見出しと同じ表示になるよう、書かれた Markdown のまま使う。
 */
function resolveArticleTitle(
  frontMatter: Record<string, unknown>,
  content: string,
  fileName: string,
) {
  return (
    escapeMarkdown(toText(frontMatter.title)) ||
    findFirstHeading(content) ||
    escapeMarkdown(fileName.replace(/\.md$/, ''))
  )
}

/**
 * front matter から著者名を取得し、Markdown として返す。
 * 値がない場合は空文字を返す。
 */
function resolveArticleAuthor(frontMatter: Record<string, unknown>) {
  return escapeMarkdown(toText(frontMatter.author))
}

/**
 * 記事ファイルの内容から、生成に使う記事の情報を作る。
 */
function readArticle(file: string, content: string): Article {
  const frontMatter = parseFrontMatter(content, `${file} の front matter`)
  return {
    file,
    title: resolveArticleTitle(frontMatter, content, file),
    author: resolveArticleAuthor(frontMatter),
    profile: toText(frontMatter.profile),
  }
}

/**
 * テンプレート文字列の {key} を与えられた値で置換する。
 * 1 回の走査で置き換えるため、値の中に {author} などが含まれていても、さらに置き換えない。
 * values にないプレースホルダーはそのまま残す。
 */
function applyTemplate(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (placeholder: string, key: string) =>
    Object.hasOwn(values, key) ? values[key] : placeholder,
  )
}

/**
 * Markdown のリンクの文字列（[...] の中）で特別な意味を持つ文字をエスケープする。
 * タイトルに [ や ] があっても、リンクが壊れないようにする。
 * すでにバックスラッシュでエスケープされている文字は、二重にエスケープしない。
 */
function escapeLinkText(text: string) {
  return text.replace(/\\[!-/:-@[-`{-~]|[\\[\]]/g, (match: string) =>
    match.length > 1 ? match : `\\${match}`,
  )
}

/**
 * 記事目次ラベルを生成する。
 * book.yml の articles_toc テンプレートを適用し、空なら title を使う。
 */
function getArticlesTocLabel(article: Article, articlesToc: string) {
  const label = applyTemplate(articlesToc, {
    title: article.title,
    author: article.author,
    file: article.file.replace(/\.md$/, ''),
  }).trim()

  return label || article.title
}

/** 目次の 1 項目（Markdown の番号付きリスト）を作る。 */
function tocLine(title: string, href: string) {
  return `1. [${escapeLinkText(title)}](${href})`
}

/**
 * index.md（目次ページ）本文を生成する。
 * 固定ページ項目と articles 展開項目を1つの目次へ組み立てる。
 */
function generateIndex(
  articles: Article[],
  tocItems: TocItem[],
  book: Pick<BookConfig, 'title' | 'articlesToc'>,
) {
  // entry.yml 由来の tocItems をそのまま走査し、articles は展開して出力する。
  // 目次（index.md）は generated/ に置くため、リンクは ../ から始める。
  const tocLines = tocItems.flatMap((item: TocItem) => {
    if (item.type === 'articles') {
      return articles.map((article: Article) =>
        tocLine(
          getArticlesTocLabel(article, book.articlesToc),
          `../articles/${article.file.replace(/\.md$/, '.html')}`,
        ),
      )
    }
    return [tocLine(escapeMarkdown(item.title), `../${item.file}`)]
  })

  return [
    ...GENERATED_HEADER,
    `# ${escapeMarkdown(book.title)}`,
    '',
    '<nav id="toc" role="doc-toc">',
    '',
    '## 目次',
    '',
    ...tocLines,
    '',
    '</nav>',
    '',
  ].join('\n')
}

/**
 * 書いた改行のとおりに改行されるよう、改行を <br> にする（版の履歴やプロフィール）。
 * Markdown では 1 つの改行は空白と同じになり、複数行で書いても 1 行につながってしまうため。
 * 空行は段落の区切りとして残す。
 * すでに行末に <br> やスペース 2 つを書いていても、改行が二重にならないよう取り除いてからつなぐ。
 */
function toHardLineBreaks(text: string) {
  return text
    .trim()
    .split(/\r?\n(?:[ \t]*\r?\n)+/)
    .map((paragraph: string) =>
      paragraph
        .split(/\r?\n/)
        .map((line: string) =>
          line.replace(/(?:\s*<br\s*\/?>)+\s*$/i, '').trimEnd(),
        )
        .join('<br>\n'),
    )
    .join('\n\n')
}

/**
 * 著者ごとに記事タイトルをまとめる。著者の順番は最初の記事の順番にする。
 * profile は、その著者の記事のうち最初の空でない値を使う。著者のない記事は除く。
 */
function groupArticlesByAuthor(articles: Article[]) {
  const authorMap = new Map<string, { titles: string[]; profile: string }>()
  for (const article of articles) {
    if (!article.author) continue

    const entry = authorMap.get(article.author) ?? { titles: [], profile: '' }
    if (article.title) {
      entry.titles.push(article.title)
    }
    if (!entry.profile && article.profile) {
      entry.profile = article.profile
    }
    authorMap.set(article.author, entry)
  }
  return authorMap
}

/**
 * authors.md（著者紹介ページ）本文を生成する。
 * 著者ごとに記事タイトルを集約し、プロフィールテンプレートへ反映する。
 */
function generateAuthors(
  articles: Article[],
  book: Pick<BookConfig, 'profileTemplate'>,
) {
  const authorMap = groupArticlesByAuthor(articles)

  const sections =
    authorMap.size === 0
      ? [
          '著者情報がありません。各記事の front matter に `author` と `profile` を設定してください。',
          '',
        ]
      : [...authorMap].flatMap(([author, { titles, profile }]) => [
          applyTemplate(book.profileTemplate, {
            author,
            title:
              titles.length > 0 ? titles.join('、') : AUTHORS_FALLBACK_TITLE,
            profile: profile
              ? toHardLineBreaks(profile)
              : AUTHORS_FALLBACK_PROFILE,
          }),
          '',
        ])

  return [
    ...GENERATED_HEADER,
    '<section class="authors-section">',
    '',
    '## 著者紹介',
    '',
    ...sections,
    '</section>',
    '',
  ].join('\n')
}

/**
 * colophon.md（奥付ページ）本文を生成する。
 * 設定値が未指定の項目は、loadBookConfig が既定値で補完している。
 */
function generateColophon(
  book: Pick<
    BookConfig,
    'title' | 'author' | 'editionHistory' | 'copyrightYear' | 'colophonRows'
  >,
) {
  const yearPart = book.copyrightYear ? `${book.copyrightYear} ` : ''

  // label と value は HTML として書き出す（リンクなどの HTML を書けるよう、エスケープしない）。
  const rowLines = book.colophonRows.flatMap((row: ColophonRow) => [
    '  <div class="colophon-row">',
    `    <div class="colophon-label">${row.label}</div>`,
    `    <div class="colophon-value">${row.value}</div>`,
    '  </div>',
  ])

  // 文字列配列で組み立てることで、テンプレート変更時の差分を追いやすくする。
  return [
    ...GENERATED_HEADER,
    '<!-- markdownlint-disable MD041 -->',
    '<hr class="page-break" />',
    '<!-- markdownlint-enable MD041 -->',
    '',
    '<section class="colophon">',
    '',
    `## ${escapeMarkdown(book.title)}`,
    '',
    toHardLineBreaks(book.editionHistory),
    '',
    '---',
    '',
    '<div class="colophon-container">',
    ...rowLines,
    '</div>',
    '',
    '---',
    '',
    '<!-- textlint-disable ja-technical-writing/ja-no-mixed-period -->',
    '',
    `© ${yearPart}${escapeMarkdown(book.author)}`,
    '',
    '<!-- textlint-enable: ja-technical-writing/ja-no-mixed-period -->',
    '',
    '</section>',
    '',
  ].join('\n')
}

module.exports = {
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
}
