/**
 * entry.yml と articles.yml から、本の構成（Vivliostyle の entry）と目次の項目を作る共有ユーティリティ。
 * vivliostyle.config.js と generate-manuscripts.cts の両方から使う。
 */

// このファイルが実行時に CommonJS として扱われる。
// import * as fs from 'node:fs' では動かないため、require でインポートする。
const fs = require('node:fs')
const path = require('node:path')
const { getManuscriptsPaths } = require('./manuscriptsPaths.cts')
const {
  readYamlFile,
  isRecord,
  toText,
  getListFromYaml,
} = require('./yamlConfig.cts')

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

function isGeneratedId(value: unknown): value is GeneratedId {
  return GENERATED_IDS.includes(value as GeneratedId)
}

/** 設定の誤りを、ビルドを止めずに知らせる。 */
function warn(message: string) {
  console.warn(`Warning: ${message}`)
}

/**
 * articles.yml または articles ディレクトリから記事ファイルの一覧を取得します。
 * articles.yml が存在し、有効なエントリがある場合はその順番に従います。
 * 存在しない場合、または有効なエントリがない場合はアルファベット順で取得します。
 * articles.yml に書かれたファイルがないときや、.md でないときは、警告を出して除きます。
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
  const listed = getListFromYaml(readYamlFile(articlesConfigPath), 'articles')
    .map(toText)
    .filter((file: string) => file !== '')

  const validFiles: string[] = []
  for (const file of listed) {
    if (!file.endsWith('.md')) {
      warn(`${configName} の ${file} は .md ファイルではないため、除きます。`)
    } else if (!fs.existsSync(path.join(articlesDir, file))) {
      warn(
        `${configName} の ${file} が articles ディレクトリにないため、除きます。`,
      )
    } else if (validFiles.includes(file)) {
      warn(
        `${configName} に ${file} が重複しているため、2 つ目以降を除きます。`,
      )
    } else {
      validFiles.push(file)
    }
  }
  if (validFiles.length > 0) {
    return validFiles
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
  const type = toText(item.type)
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
 * 不正な項目は警告を出して除きます。有効な項目がないときは既定の構成を返します。
 */
function getEntryConfigItems(
  configPath: string = getManuscriptsPaths().entryConfigPath,
): EntryConfigItem[] {
  const parsed = readYamlFile(configPath)
  if (parsed === undefined) {
    return DEFAULT_ENTRY_CONFIG
  }

  const configName = path.basename(configPath)
  // ルート配列と entries 配列のどちらでも読み込めるようにする。
  const normalized: EntryConfigItem[] = []
  getListFromYaml(parsed, 'entries').forEach((raw: unknown, index: number) => {
    const result = normalizeEntryConfigItem(raw)
    if ('error' in result) {
      warn(
        `${configName} の ${index + 1} 番目の項目を除きます。${result.error}。`,
      )
      return
    }
    normalized.push(result.item)
  })

  if (normalized.length === 0) {
    warn(`${configName} に有効な項目がないため、既定の構成を使います。`)
    return DEFAULT_ENTRY_CONFIG
  }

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
