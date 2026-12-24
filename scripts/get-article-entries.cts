/**
 * entry.yml と articles.yml から、本の構成（Vivliostyle の entry）と目次の項目を作る共有ユーティリティ。
 * vivliostyle.config.js と generate-manuscripts.cts の両方から使う。
 */

// このファイルが実行時に CommonJS として扱われる。
// import * as fs from 'node:fs' では動かないため、require でインポートする。
const fs = require('node:fs')
const path = require('node:path')
const { getManuscriptsPaths } = require('./manuscripts-paths.cts')
const {
  readYamlFile,
  isRecord,
  toText,
  findUnknownKeys,
  throwConfigErrors,
  getListFromYaml,
} = require('./yaml-config.cts')

type GeneratedId = 'index' | 'authors' | 'colophon'

type EntryConfigItem =
  | {
      type: 'generated'
      id: GeneratedId
      title: string
      toc: boolean
    }
  | {
      type: 'page'
      title: string
      file: string
      toc: boolean
    }
  | {
      type: 'articles'
      toc: boolean
    }

/** 目次（index.md）に並べる項目。articles は記事の一覧に展開する。 */
type TocItem =
  | { type: 'generated'; title: string; file: string }
  | { type: 'page'; title: string; file: string }
  | { type: 'articles' }

const GENERATED_IDS: readonly GeneratedId[] = ['index', 'authors', 'colophon']

const GENERATED_FILE_NAME_MAP: Record<GeneratedId, string> = {
  index: 'index.md',
  authors: 'authors.md',
  colophon: 'colophon.md',
}

// generated タイプで title 未指定時に使う見出し。
const GENERATED_DEFAULT_TITLE_MAP: Record<GeneratedId, string> = {
  index: '目次',
  authors: '著者紹介',
  colophon: '奥付',
}

// entry.yml がない場合や、有効な項目が 1 つもない場合のフォールバック構成。
const DEFAULT_ENTRY_CONFIG: EntryConfigItem[] = [
  { type: 'generated', id: 'index', title: '', toc: false },
  { type: 'page', title: 'はじめに', file: 'pages/preface.md', toc: true },
  { type: 'articles', toc: true },
  { type: 'generated', id: 'authors', title: '', toc: false },
  { type: 'generated', id: 'colophon', title: '', toc: false },
]

/** entry.yml の項目に書けるキー。 */
const ENTRY_ITEM_KEYS = ['type', 'id', 'title', 'file', 'toc'] as const

function isGeneratedId(value: unknown): value is GeneratedId {
  return GENERATED_IDS.includes(value as GeneratedId)
}

/**
 * 設定ファイルから項目の配列を取り出す。
 * ファイルがない、または空（コメントだけ）のときは undefined を返す。
 * 配列でも、key の配列を持つオブジェクトでもないときはエラーにする。
 */
function readConfigList(
  configPath: string,
  key: string,
): unknown[] | undefined {
  const parsed = readYamlFile(configPath)
  if (parsed === undefined || parsed === null) {
    return undefined
  }
  if (
    !Array.isArray(parsed) &&
    !(isRecord(parsed) && Array.isArray(parsed[key]))
  ) {
    throwConfigErrors(path.basename(configPath), [
      `項目の配列（- で始まる行）、または ${key}: の下に項目の配列を書いてください。`,
    ])
  }
  return getListFromYaml(parsed, key)
}

/**
 * articles.yml または articles ディレクトリから記事ファイルの一覧を取得します。
 * articles.yml に記事が書かれている場合はその順番に従います。
 * articles.yml がない場合、または記事が書かれていない（コメントだけの）場合はアルファベット順で取得します。
 * articles.yml に書かれたファイルがない、.md でない、または重複しているときはエラーにします。
 * @returns 記事ファイル名の配列（articles ディレクトリからの相対パス）
 */
function getArticleFiles(
  articlesDir: string,
  articlesConfigPath: string,
): string[] {
  if (!fs.existsSync(articlesDir)) {
    return []
  }

  const configName = path.basename(articlesConfigPath)
  // 配列形式・articles キー形式の両方を受け付ける。
  const listed = readConfigList(articlesConfigPath, 'articles') ?? []

  const files: string[] = []
  const errors: string[] = []
  listed.forEach((raw: unknown, index: number) => {
    const file = toText(raw)
    const position = `${index + 1} 番目`
    if (file === '') {
      errors.push(`${position}: ファイル名を書いてください。`)
    } else if (!file.endsWith('.md')) {
      errors.push(`${position}: ${file} は .md ファイルではありません。`)
    } else if (!fs.existsSync(path.join(articlesDir, file))) {
      errors.push(`${position}: ${file} が articles ディレクトリにありません。`)
    } else if (files.includes(file)) {
      errors.push(`${position}: ${file} が重複しています。`)
    } else {
      files.push(file)
    }
  })
  throwConfigErrors(configName, errors)

  if (files.length > 0) {
    return files
  }

  return fs
    .readdirSync(articlesDir)
    .filter((file: string) => file.endsWith('.md'))
    .sort()
}

/**
 * vivliostyle.config.js の entry 配列に渡すための記事エントリを返します。
 * @returns `articles/filename.md` 形式の配列
 */
function getArticleEntries(manuscriptsDir?: string): string[] {
  const { articlesDir, articlesConfigPath } =
    getManuscriptsPaths(manuscriptsDir)
  return getArticleFiles(articlesDir, articlesConfigPath).map(
    (file: string) => `articles/${file}`,
  )
}

/**
 * entry.yml の 1 項目を正規化する。不正な項目は、その理由を返す。
 */
function normalizeEntryConfigItem(
  raw: unknown,
): { item: EntryConfigItem } | { error: string } {
  if (!isRecord(raw)) {
    return { error: 'type などを持つ項目ではありません' }
  }
  // require した isRecord では型が絞り込まれないため、明示する。
  const item = raw as Record<string, unknown>
  const unknownKeys = findUnknownKeys(item, ENTRY_ITEM_KEYS)
  if (unknownKeys.length > 0) {
    return {
      error: `使えない項目があります（${unknownKeys.join('、')}）。使えるのは ${ENTRY_ITEM_KEYS.join('、')} です`,
    }
  }
  const type = toText(item.type)
  // YAML 1.2 では no や off は文字列になる。表示しないつもりで書いた値を、表示すると解釈しない。
  if (
    item.toc !== undefined &&
    item.toc !== null &&
    typeof item.toc !== 'boolean'
  ) {
    return {
      error: `toc は true か false にしてください（${String(item.toc)}）`,
    }
  }
  const toc = typeof item.toc === 'boolean' ? item.toc : true

  if (type === 'generated') {
    if (!isGeneratedId(item.id)) {
      return {
        error: `generated の id は ${GENERATED_IDS.join('、')} のどれかにしてください`,
      }
    }
    return {
      item: { type: 'generated', id: item.id, title: toText(item.title), toc },
    }
  }

  if (type === 'articles') {
    return { item: { type: 'articles', toc } }
  }

  if (type === 'page') {
    const title = toText(item.title)
    const file = toText(item.file)
    if (!title || !file) {
      return { error: 'page には title と file を書いてください' }
    }
    return { item: { type: 'page', title, file, toc } }
  }

  return {
    error: `type は generated、page、articles のどれかにしてください（${type || '未指定'}）`,
  }
}

/**
 * entry.yml から本全体の entry 設定を読み込みます。
 * entry.yml がない、または項目が書かれていない（コメントだけの）ときは既定の構成を返します。
 * 不正な項目や、page の file がないときはエラーにします。
 * @param manuscriptsDir page の file を探すディレクトリ。既定は entry.yml の 2 つ上（book/manuscripts）
 */
function getEntryConfigItems(
  configPath: string = getManuscriptsPaths().entryConfigPath,
  manuscriptsDir: string = path.dirname(path.dirname(configPath)),
): EntryConfigItem[] {
  // ルート配列と entries 配列のどちらでも読み込めるようにする。
  const listed = readConfigList(configPath, 'entries')
  if (listed === undefined || listed.length === 0) {
    return DEFAULT_ENTRY_CONFIG
  }

  const normalized: EntryConfigItem[] = []
  const errors: string[] = []
  listed.forEach((raw: unknown, index: number) => {
    const position = `${index + 1} 番目`
    const result = normalizeEntryConfigItem(raw)
    if ('error' in result) {
      errors.push(`${position}: ${result.error}。`)
      return
    }
    const { item } = result
    if (
      item.type === 'page' &&
      !fs.existsSync(path.join(manuscriptsDir, toEntryFilePath(item.file)))
    ) {
      errors.push(`${position}: page の file（${item.file}）がありません。`)
      return
    }
    normalized.push(item)
  })
  throwConfigErrors(path.basename(configPath), errors)

  return normalized
}

/**
 * entry.yml の file を vivliostyle entry 用パスに正規化します。
 */
function toEntryFilePath(filePath: string) {
  if (filePath.endsWith('.html')) {
    return `${filePath.slice(0, -'.html'.length)}.md`
  }
  return filePath
}

/**
 * entry.yml の file を目次リンク用パスに正規化します。
 */
function toTocHrefPath(filePath: string) {
  if (filePath.endsWith('.md')) {
    return `${filePath.slice(0, -'.md'.length)}.html`
  }
  return filePath
}

function getGeneratedFileName(id: GeneratedId) {
  return GENERATED_FILE_NAME_MAP[id]
}

function getGeneratedTitle(id: GeneratedId, title?: string) {
  const trimmed = toText(title)
  return trimmed === '' ? GENERATED_DEFAULT_TITLE_MAP[id] : trimmed
}

/**
 * 自動生成ファイルの entry 用パスを返します。
 * 手動編集用ファイル（edited/）が存在する場合はそちらを優先します。
 */
function getGeneratedEntryPath(fileName: string, manuscriptsDir?: string) {
  const { editedDir } = getManuscriptsPaths(manuscriptsDir)
  if (fs.existsSync(path.join(editedDir, fileName))) {
    return `edited/${fileName}`
  }
  return `generated/${fileName}`
}

function uniqueEntryPaths(entryPaths: string[]) {
  // 同一パスは先頭の1件だけ採用し、Vivliostyle の出力衝突を避ける。
  return [...new Set(entryPaths)]
}

/**
 * vivliostyle.config.js の entry を自動生成します。
 */
function getBookEntries(manuscriptsDir?: string): string[] {
  const { entryConfigPath } = getManuscriptsPaths(manuscriptsDir)
  const items = getEntryConfigItems(entryConfigPath)

  return uniqueEntryPaths(
    items.flatMap((item: EntryConfigItem) => {
      if (item.type === 'generated') {
        return [
          getGeneratedEntryPath(getGeneratedFileName(item.id), manuscriptsDir),
        ]
      }

      if (item.type === 'page') {
        return [toEntryFilePath(item.file)]
      }

      return getArticleEntries(manuscriptsDir)
    }),
  )
}

/**
 * 目次（index.md）に並べる項目を返します。entry.yml で toc: true の項目だけを使います。
 */
function getTocItems(manuscriptsDir?: string): TocItem[] {
  const { entryConfigPath } = getManuscriptsPaths(manuscriptsDir)
  const items = getEntryConfigItems(entryConfigPath)

  return items
    .filter((item: EntryConfigItem) => item.toc)
    .map((item: EntryConfigItem): TocItem => {
      if (item.type === 'generated') {
        const fileName = getGeneratedFileName(item.id)
        return {
          type: 'generated',
          title: getGeneratedTitle(item.id, item.title),
          file: toTocHrefPath(getGeneratedEntryPath(fileName, manuscriptsDir)),
        }
      }

      if (item.type === 'page') {
        return {
          type: 'page',
          title: item.title,
          file: toTocHrefPath(item.file),
        }
      }

      return { type: 'articles' }
    })
}

module.exports = {
  GENERATED_FILE_NAME_MAP,
  DEFAULT_ENTRY_CONFIG,
  getArticleFiles,
  getArticleEntries,
  getEntryConfigItems,
  toEntryFilePath,
  toTocHrefPath,
  getGeneratedFileName,
  getGeneratedTitle,
  getGeneratedEntryPath,
  uniqueEntryPaths,
  getBookEntries,
  getTocItems,
}
