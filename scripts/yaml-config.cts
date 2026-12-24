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
 * YAML の値が、文字列として読める値（文字列、数値）か、未指定（null を含む）かを返す。
 */
function isTextOrEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number'
  )
}

/**
 * record のキーのうち、allowedKeys にないもの（綴りの間違いなど）を返す。
 */
function findUnknownKeys(
  record: Record<string, unknown>,
  allowedKeys: readonly string[],
): string[] {
  return Object.keys(record).filter((key) => !allowedKeys.includes(key))
}

/**
 * 設定の誤りをまとめて 1 つのエラーにする。
 * 誤りのある設定でビルドすると意図しない本ができるため、警告ではなくエラーにして止める。
 */
function throwConfigErrors(configName: string, errors: string[]) {
  if (errors.length === 0) return
  throw new Error(
    [
      `${configName} の設定に誤りがあります。直してから、もう一度実行してください。`,
      ...errors.map((error: string) => `- ${error}`),
    ].join('\n'),
  )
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
  isTextOrEmpty,
  findUnknownKeys,
  throwConfigErrors,
  getListFromYaml,
}
