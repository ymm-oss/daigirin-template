/**
 * Mermaid の図の日本語が豆腐（□）にならないよう、図に使うフォントを決める共有ユーティリティ。
 * vivliostyle.config.js から使う。
 *
 * Mermaid の図は SVG の画像（<img>）として埋め込むため、本文のテーマの Web フォントを使えず、
 * OS に入っているフォントで描かれる。GitHub Actions のランナーや Vivliostyle CLI の Docker イメージには
 * 日本語のフォントがないため、Linux では、テーマに同梱の Noto Sans JP を OS のフォントとして足す（book/fonts.conf）。
 */

// このファイルが実行時に CommonJS として扱われる。
// import * as path from 'node:path' では動かないため、require でインポートする。
const path = require('node:path')

/**
 * Mermaid の図のフォント。本文（テーマ）と同じ Noto Sans JP にそろえる。
 * Noto Sans JP がない環境（Noto Sans JP を入れていない macOS など）では、OS のゴシック体を使う。
 */
const MERMAID_FONT_FAMILY = '"Noto Sans JP", sans-serif'

const defaultFontconfigPath = path.join(__dirname, '../book/fonts.conf')

/**
 * Linux で、ブラウザが book/fonts.conf のフォントの設定を使うよう、環境変数 FONTCONFIG_FILE を設定する。
 * 設定ファイルを読み込んだ Node.js のプロセスから起動するブラウザ（Mermaid の図を描くものと、PDF を作るもの）が、
 * この環境変数を引き継ぐ。
 * macOS と Windows のブラウザは fontconfig を使わないため、何もしない。
 * すでに FONTCONFIG_FILE が設定されているときは、利用者の設定を優先して上書きしない。
 * @returns FONTCONFIG_FILE を設定したかどうか
 */
function useBundledFonts(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  fontconfigPath: string = defaultFontconfigPath,
): boolean {
  if (platform !== 'linux' || env.FONTCONFIG_FILE) {
    return false
  }
  env.FONTCONFIG_FILE = fontconfigPath
  return true
}

module.exports = {
  MERMAID_FONT_FAMILY,
  defaultFontconfigPath,
  useBundledFonts,
}
