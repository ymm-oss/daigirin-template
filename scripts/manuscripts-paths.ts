/**
 * book/manuscripts/ の中のディレクトリとファイルのパスをまとめる共有ユーティリティ。
 * テストでは一時ディレクトリを manuscriptsDir に渡して、同じ構成を作って使う。
 */

import * as path from 'node:path'

export const defaultManuscriptsDir = path.join(
  import.meta.dirname,
  '../book/manuscripts',
)

type ManuscriptsPaths = {
  manuscriptsDir: string
  articlesDir: string
  generatedDir: string
  editedDir: string
  articlesConfigPath: string
  bookConfigPath: string
  entryConfigPath: string
}

/** manuscriptsDir（既定は book/manuscripts）の中の各パスを返す。 */
export function getManuscriptsPaths(
  manuscriptsDir: string = defaultManuscriptsDir,
): ManuscriptsPaths {
  const configDir = path.join(manuscriptsDir, 'config')
  return {
    manuscriptsDir,
    articlesDir: path.join(manuscriptsDir, 'articles'),
    generatedDir: path.join(manuscriptsDir, 'generated'),
    editedDir: path.join(manuscriptsDir, 'edited'),
    articlesConfigPath: path.join(configDir, 'articles.yml'),
    bookConfigPath: path.join(configDir, 'book.yml'),
    entryConfigPath: path.join(configDir, 'entry.yml'),
  }
}
