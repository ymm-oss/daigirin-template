/**
 * book/manuscripts/ の中のディレクトリとファイルのパスをまとめる共有ユーティリティ。
 * テストでは一時ディレクトリを manuscriptsDir に渡して、同じ構成を作って使う。
 */

// このファイルが実行時に CommonJS として扱われる。
// import * as path from 'node:path' では動かないため、require でインポートする。
const path = require('node:path')

const defaultManuscriptsDir = path.join(__dirname, '../book/manuscripts')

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
function getManuscriptsPaths(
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

module.exports = {
  defaultManuscriptsDir,
  getManuscriptsPaths,
}
