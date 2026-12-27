// 印刷入稿版の設定ファイル（Docker・ローカル共通）
const config = require('./vivliostyle.config.js')

// グレースケールへの変換。@vivliostyle/cli の createBuiltinGrayConversion() と
// createBuiltinGrayConversionReplacement() が返す値と同じもの。
// @vivliostyle/cli は ESM 専用で、この CommonJS の設定ファイルからは require できないため、
// 関数を呼ばずに値を直接書いている。
const grayConversion = { kind: 'builtin', destination: 'DeviceGray' }

module.exports = {
  ...config,
  theme: [...config.theme, 'theme/theme-press'],
  output: {
    path: './output/press.pdf',
    // press-ready（preflight）は Vivliostyle CLI 11.5.0 で非推奨になったため、
    // CLI 自身の後処理でグレースケールにする。
    // https://github.com/vivliostyle/vivliostyle-cli/issues/949
    pdfPostprocess: {
      // 文字・線・背景などの色を K 版のグレーに変換する。
      cmyk: { fallback: grayConversion },
      // 画像を DeviceGray に変換する。
      replaceImage: [grayConversion],
      // PDF/X-1a のラベル（識別情報と出力インテント）を付ける。中身を変換する機能ではないため、
      // 色・フォント・透明効果は scripts/check-press-pdf.ts で確かめ、リンクの注釈は
      // scripts/remove-pdf-links.ts で取り除いて、PDF/X-1a の条件に合わせている。
      // 出力インテントは、日本のオフセット印刷（コート紙）の印刷条件で、再配布が認められている
      // Japan Color 2011 Coated にする（book/icc/README.md）。印刷所から指定があれば、そのプロファイルに差し替える。
      // パスの基準は entryContext（./manuscripts）。
      pdfx: {
        version: 'X-1a:2003',
        outputIntent: '../icc/JapanColor2011Coated.icc',
      },
    },
  },
}
