#!/usr/bin/env node

/**
 * 記事ファイルの front matter と book.yml・entry.yml を読み込み、index.md（目次）と
 * authors.md（著者紹介）および colophon.md（奥付）を generated/ に自動生成するスクリプト。
 */

const fs = require('node:fs')
const path = require('node:path')
const {
  GENERATED_FILE_NAME_MAP,
  getArticleFiles,
  getTocItems,
} = require('./get-article-entries.cts')
const { loadBookConfig } = require('./get-book-config.cts')
const { getManuscriptsPaths } = require('./manuscripts-paths.cts')
const {
  readArticle,
  generateIndex,
  generateAuthors,
  generateColophon,
} = require('./generate-manuscripts-utils.cts')

/**
 * manuscriptsDir（既定は book/manuscripts）の原稿から、generated/ の 3 つのファイルを作る。
 * @returns 書き出したファイルのパスと、読んだ記事の数
 */
function generateManuscripts(manuscriptsDir?: string) {
  const { articlesDir, articlesConfigPath, bookConfigPath, generatedDir } =
    getManuscriptsPaths(manuscriptsDir)

  const book = loadBookConfig(bookConfigPath)
  const tocItems = getTocItems(manuscriptsDir)
  // 記事ごとに front matter を解決して、生成に必要な情報へ正規化する。
  const articles = getArticleFiles(articlesDir, articlesConfigPath).map(
    (file: string) =>
      readArticle(file, fs.readFileSync(path.join(articlesDir, file), 'utf8')),
  )

  const outputs: Array<[string, string]> = [
    [GENERATED_FILE_NAME_MAP.index, generateIndex(articles, tocItems, book)],
    [GENERATED_FILE_NAME_MAP.authors, generateAuthors(articles, book)],
    [GENERATED_FILE_NAME_MAP.colophon, generateColophon(book)],
  ]

  fs.mkdirSync(generatedDir, { recursive: true })
  const writtenFiles = outputs.map(([fileName, content]) => {
    const filePath = path.join(generatedDir, fileName)
    fs.writeFileSync(filePath, content)
    return filePath
  })

  return { writtenFiles, articleCount: articles.length }
}

if (require.main === module) {
  const { manuscriptsDir } = getManuscriptsPaths()
  try {
    const { writtenFiles, articleCount } = generateManuscripts()
    for (const filePath of writtenFiles) {
      console.log(
        `Generated: manuscripts/${path.relative(manuscriptsDir, filePath)}`,
      )
    }
    console.log(`Processed ${articleCount} article(s).`)
  } catch (e) {
    // 設定の誤りは、スタックトレースではなく、直し方がわかるメッセージだけを出す。
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  }
}

module.exports = {
  generateManuscripts,
}
