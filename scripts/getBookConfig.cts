/**
 * book.yml から本の情報（タイトルと著者）を取得する共有ユーティリティ。
 * vivliostyle.config.js と generate-manuscripts.cts の両方から使う。
 */

// このファイルが実行時に CommonJS として扱われる。
// import * as fs from 'node:fs' では動かないため、require でインポートする。
const fs = require('node:fs')
const path = require('node:path')
const YAML = require('yaml')

const bookConfigPath = path.join(
  __dirname,
  '../book/manuscripts/config/book.yml',
)

type BookConfig = {
  title: string
  author: string
}

/**
 * book.yml を読み込み、タイトルと著者を返す。
 * タイトルは PDF の文書情報（PDF/X-1a で必須の Title）にも使うため、必須にする。
 * 著者は省略でき、省略したときは空文字を返す。
 */
function loadBookConfig(configPath: string = bookConfigPath): BookConfig {
  const fileName = path.basename(configPath)
  if (!fs.existsSync(configPath)) {
    throw new Error(
      `${fileName} が見つかりません（${configPath}）。本のタイトル（title）と著者（author）を書いた ${fileName} を作成してください。`,
    )
  }
  let parsed: unknown
  try {
    parsed = YAML.parse(fs.readFileSync(configPath, 'utf8'))
  } catch (e) {
    throw new Error(
      `${fileName} の YAML パースに失敗しました。ファイルの記述を確認してください。\n${e instanceof Error ? e.message : String(e)}`,
    )
  }
  const config =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  const title = typeof config.title === 'string' ? config.title.trim() : ''
  if (title === '') {
    throw new Error(`${fileName} に本のタイトル（title）を書いてください。`)
  }
  const author = typeof config.author === 'string' ? config.author.trim() : ''
  return { title, author }
}

/** 本のタイトルを返す。 */
function getTitle(configPath: string = bookConfigPath) {
  return loadBookConfig(configPath).title
}

/** 本の著者（発行者）を返す。 */
function getAuthor(configPath: string = bookConfigPath) {
  return loadBookConfig(configPath).author
}

module.exports = {
  loadBookConfig,
  getTitle,
  getAuthor,
}
