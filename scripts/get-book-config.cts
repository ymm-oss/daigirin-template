/**
 * book.yml から本の情報と、目次・著者紹介・奥付の生成の設定を読む共有ユーティリティ。
 * vivliostyle.config.js と generate-manuscripts.cts の両方から使う。
 */

// このファイルが実行時に CommonJS として扱われる。
// import * as path from 'node:path' では動かないため、require でインポートする。
const path = require('node:path')
const { getManuscriptsPaths } = require('./manuscripts-paths.cts')
const { readYamlFile, isRecord, toText } = require('./yaml-config.cts')

type ColophonRow = {
  label: string
  value: string
}

type BookConfig = {
  /** 本のタイトル（必須）。 */
  title: string
  /** 本の著者（発行者）。省略したときは空文字。 */
  author: string
  /** 目次の記事の項目のテンプレート。{title}、{author}、{file} を使える。 */
  articlesToc: string
  /** 著者紹介のテンプレート。{author}、{title}、{profile} を使える。 */
  profileTemplate: string
  /** 奥付の版の履歴。 */
  editionHistory: string
  /** 奥付の著作権表示の年。省略したときは空文字。 */
  copyrightYear: string
  /** 奥付の行。 */
  colophonRows: ColophonRow[]
}

const DEFAULT_ARTICLES_TOC = '{title}'
const DEFAULT_PROFILE_TEMPLATE = '### {author}（{title}）\n\n{profile}'
const DEFAULT_EDITION_HISTORY = '初版'

/**
 * 複数行を書ける値（テンプレートや版の履歴）を返す。
 * 空白だけの文字列や、文字列と数値以外の値は、既定値にする。
 * YAML の `|` で書いた複数行の改行を保つため、前後の空白は取り除かない。
 */
function toMultilineText(value: unknown, defaultValue: string) {
  if (toText(value) === '') {
    return defaultValue
  }
  return typeof value === 'string' ? value : String(value)
}

/** 奥付の行を、label と value の組みの配列にする。オブジェクトでない行は捨てる。 */
function toColophonRows(value: unknown): ColophonRow[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter(isRecord).map((row: Record<string, unknown>) => ({
    label: toText(row.label),
    value: toText(row.value),
  }))
}

/**
 * book.yml を読み込み、本の情報と生成の設定を返す。
 * タイトルは PDF の文書情報（PDF/X-1a で必須の Title）にも使うため、必須にする。
 * ほかの項目は省略でき、省略したときは既定値を使う。
 */
function loadBookConfig(
  configPath: string = getManuscriptsPaths().bookConfigPath,
): BookConfig {
  const fileName = path.basename(configPath)
  const parsed = readYamlFile(configPath)
  if (parsed === undefined) {
    throw new Error(
      `${fileName} が見つかりません（${configPath}）。本のタイトル（title）と著者（author）を書いた ${fileName} を作成してください。`,
    )
  }
  const config = isRecord(parsed) ? parsed : {}
  const title = toText(config.title)
  if (title === '') {
    throw new Error(`${fileName} に本のタイトル（title）を書いてください。`)
  }
  return {
    title,
    author: toText(config.author),
    articlesToc: toMultilineText(config.articles_toc, DEFAULT_ARTICLES_TOC),
    profileTemplate: toMultilineText(
      config.profile_template,
      DEFAULT_PROFILE_TEMPLATE,
    ),
    editionHistory: toMultilineText(
      config.edition_history,
      DEFAULT_EDITION_HISTORY,
    ),
    copyrightYear: toText(config.copyright_year),
    colophonRows: toColophonRows(config.colophon_rows),
  }
}

module.exports = {
  DEFAULT_ARTICLES_TOC,
  DEFAULT_PROFILE_TEMPLATE,
  DEFAULT_EDITION_HISTORY,
  loadBookConfig,
}
