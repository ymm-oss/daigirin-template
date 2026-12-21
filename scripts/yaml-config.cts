/**
 * book/manuscripts/config/ の YAML ファイルを読むための共有ユーティリティ。
 * book.yml、articles.yml、entry.yml の読み込みで、同じエラーメッセージと値の扱いにそろえる。
 */

// このファイルが実行時に CommonJS として扱われる。
// import * as fs from 'node:fs' では動かないため、require でインポートする。
const fs = require('node:fs')
const path = require('node:path')
const YAML = require('yaml')

/**
 * YAML ファイルを読み、パースした値を返す。
 * ファイルがないときは undefined を返す。YAML として読めないときは、ファイル名を添えたエラーにする。
 */
function readYamlFile(filePath: string): unknown {
  if (!fs.existsSync(filePath)) {
    return undefined
  }
  return parseYaml(fs.readFileSync(filePath, 'utf8'), path.basename(filePath))
}

/**
 * YAML の文字列をパースする。読めないときは、label（ファイル名など）を添えたエラーにする。
 */
function parseYaml(content: string, label: string): unknown {
  try {
    return YAML.parse(content)
  } catch (e) {
    throw new Error(
      `${label} の YAML パースに失敗しました。ファイルの記述を確認してください。\n${e instanceof Error ? e.message : String(e)}`,
    )
  }
}

/** 値が（配列ではない）オブジェクトかを返す。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * YAML の値を、前後の空白を除いた文字列にする。
 * `copyright_year: 2025` のように引用符なしで書いた数値も文字列として受け付ける。
 * 文字列と数値以外（未指定、null、配列など）は空文字にする。
 */
function toText(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim()
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  return ''
}

/**
 * ルートの配列、またはルートのオブジェクトの key の配列を取り出す。
 * どちらでもないときは空配列を返す。
 */
function getListFromYaml(parsed: unknown, key: string): unknown[] {
  if (Array.isArray(parsed)) {
    return parsed
  }
  if (isRecord(parsed) && Array.isArray(parsed[key])) {
    return parsed[key]
  }
  return []
}

module.exports = {
  readYamlFile,
  parseYaml,
  isRecord,
  toText,
  getListFromYaml,
}
