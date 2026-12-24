#!/usr/bin/env node

/**
 * 記事ファイルの front matter と book.yml・entry.yml を読み込み、index.md（目次）と
 * authors.md（著者紹介）および colophon.md（奥付）を generated/ に自動生成するスクリプト。
 */

import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  generateAuthors,
  generateColophon,
  generateIndex,
  readArticle,
} from './generate-manuscripts-utils.ts'
import {
  GENERATED_FILE_NAME_MAP,
  getArticleFiles,
  getTocItems,
} from './get-article-entries.ts'
import { loadBookConfig } from './get-book-config.ts'
import { getManuscriptsPaths } from './manuscripts-paths.ts'

/**
 * manuscriptsDir（既定は book/manuscripts）の原稿から、generated/ の 3 つのファイルを作る。
 * @returns 書き出したファイルのパスと、読んだ記事の数
 */
export function generateManuscripts(manuscriptsDir?: string) {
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

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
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
