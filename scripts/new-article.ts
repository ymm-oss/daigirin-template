#!/usr/bin/env node

/**
 * 新しい記事のひな形（front matter 付きの Markdown ファイル）と、画像を置くディレクトリを作るスクリプト。
 * articles.yml に記事を並べているときは、そこにもファイル名を書き足す。
 *
 * 使い方: node ./scripts/new-article.ts <ファイル名> [--title <タイトル>] [--author <著者名>]
 */

import * as fs from 'node:fs'
import * as path from 'node:path'
import { parseArgs } from 'node:util'
import * as YAML from 'yaml'
import { escapeMarkdown } from './generate-manuscripts-utils.ts'
import { isMain } from './is-main.ts'
import { getManuscriptsPaths } from './manuscripts-paths.ts'

type NewArticleOptions = {
  title?: string
  author?: string
}

const DEFAULT_TITLE = '記事のタイトル'
const DEFAULT_AUTHOR = '著者名'
const DEFAULT_PROFILE = '著者の自己紹介文'

// ファイル名は目次のリンク（URL）や画像のディレクトリ名にも使うため、空白や日本語を避ける。
const ARTICLE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

/**
 * 引数のファイル名から、拡張子を除いた記事の名前を返す。使えない名前はエラーにする。
 */
export function toArticleName(input: string | undefined): string {
  const name = (input ?? '').trim().replace(/\.md$/, '')
  if (name === '') {
    throw new Error(
      '記事のファイル名を指定してください（例: yarn new:article your_chapter）。',
    )
  }
  if (!ARTICLE_NAME_PATTERN.test(name)) {
    throw new Error(
      `ファイル名（${name}）には、英数字、ハイフン（-）、アンダースコア（_）だけを使ってください。先頭は英数字にしてください。`,
    )
  }
  return name
}

/** HTML の中に書く文字列をエスケープする。 */
function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * 記事のひな形の本文を作る。サンプルの記事（sample0.md）と同じ構成にする。
 */
export function buildArticleContent(
  name: string,
  options: NewArticleOptions = {},
) {
  const title = options.title?.trim() || DEFAULT_TITLE
  const author = options.author?.trim() || DEFAULT_AUTHOR
  // タイトルや著者名に : や # があっても壊れないよう、front matter は YAML として書き出す。
  const frontMatter = YAML.stringify(
    { class: 'content', title, author, profile: DEFAULT_PROFILE },
    { lineWidth: 0 },
  )
  return [
    '---',
    frontMatter.trimEnd(),
    '---',
    '',
    '<div class="doc-header">',
    `  <div class="doc-title">${escapeHtml(title)}</div>`,
    `  <div class="doc-author">${escapeHtml(author)}</div>`,
    '</div>',
    '',
    // Array<Int> などのタイトルが、HTML のタグとみなされて消えないようにする。
    `# ${escapeMarkdown(title)}`,
    '',
    'ここに本文を書きます。',
    '',
    `画像は\`images_${name}/\`に置き、次のように参照します。`,
    '',
    `<!-- ![画像の説明](./images_${name}/image.png) -->`,
    '',
  ].join('\n')
}

/**
 * articles.yml の内容に記事のファイル名を書き足した内容を返す。
 * ファイル名が 1 つも書かれていない（コメントだけの）ときは、アルファベット順で自動的に
 * 本に入るため、書き足さずに undefined を返す。コメントは残す。
 */
export function appendToArticlesConfig(
  content: string,
  fileName: string,
): string | undefined {
  const doc: YAML.Document = YAML.parseDocument(content)
  if (doc.errors.length > 0) {
    throw new Error(
      `articles.yml の YAML パースに失敗しました。ファイルの記述を確認してください。\n${doc.errors[0].message}`,
    )
  }
  const list = YAML.isSeq(doc.contents)
    ? doc.contents
    : YAML.isMap(doc.contents)
      ? doc.contents.get('articles', true)
      : undefined
  if (!YAML.isSeq(list) || list.items.length === 0) {
    return undefined
  }
  list.add(fileName)
  return doc.toString()
}

/**
 * 記事のひな形と画像のディレクトリを作り、必要なら articles.yml に書き足す。
 * すでに同じ名前の記事があるときは、上書きせずにエラーにする。
 */
export function createArticle(
  input: string | undefined,
  options: NewArticleOptions = {},
  manuscriptsDir?: string,
) {
  const name = toArticleName(input)
  const fileName = `${name}.md`
  const { articlesDir, articlesConfigPath } =
    getManuscriptsPaths(manuscriptsDir)
  const articlePath = path.join(articlesDir, fileName)
  const imagesDir = path.join(articlesDir, `images_${name}`)

  if (fs.existsSync(articlePath)) {
    throw new Error(`${fileName} はすでに articles ディレクトリにあります。`)
  }

  // 書き込む前に articles.yml を読んでおき、YAML の誤りで止まるときに記事だけが残らないようにする。
  const updatedConfig = fs.existsSync(articlesConfigPath)
    ? appendToArticlesConfig(
        fs.readFileSync(articlesConfigPath, 'utf8'),
        fileName,
      )
    : undefined

  fs.mkdirSync(imagesDir, { recursive: true })
  fs.writeFileSync(articlePath, buildArticleContent(name, options))
  if (updatedConfig !== undefined) {
    fs.writeFileSync(articlesConfigPath, updatedConfig)
  }

  return {
    articlePath,
    imagesDir,
    addedToArticlesConfig: updatedConfig !== undefined,
  }
}

if (isMain(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({
      args: process.argv.slice(2),
      options: {
        title: { type: 'string' },
        author: { type: 'string' },
        // 参加表明の PR を作るとき（.github/scripts/create-entry-pr.sh）に、一時ディレクトリへ書き出すために使う。
        'manuscripts-dir': { type: 'string' },
      },
      allowPositionals: true,
    })
    const { manuscriptsDir } = getManuscriptsPaths(values['manuscripts-dir'])
    const { articlePath, imagesDir, addedToArticlesConfig } = createArticle(
      positionals[0],
      { title: values.title, author: values.author },
      manuscriptsDir,
    )
    const relative = (p: string) =>
      `manuscripts/${path.relative(manuscriptsDir, p)}`
    console.log(`Created: ${relative(articlePath)}`)
    console.log(`Created: ${relative(imagesDir)}/`)
    if (addedToArticlesConfig) {
      console.log('Updated: manuscripts/config/articles.yml')
    }
  } catch (e) {
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  }
}
