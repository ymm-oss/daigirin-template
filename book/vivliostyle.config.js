const { getBookEntries } = require('../scripts/get-article-entries.cts')
const { loadBookConfig } = require('../scripts/get-book-config.cts')
const { getMermaidBrowserPath } = require('../scripts/get-mermaid-browser.cts')
const {
  MERMAID_FONT_FAMILY,
  useBundledFonts,
} = require('../scripts/mermaid-fonts.cts')
const { rehypeOpaqueMermaid } = require('../scripts/opaque-mermaid.cts')
// rehype-mermaid と @vivliostyle/vfm は ESM 専用だが、Node.js 22.12 以降は
// トップレベルの await がない ESM を require できる。
const { VFM } = require('@vivliostyle/vfm')
const rehypeMermaid = require('rehype-mermaid').default

const book = loadBookConfig()
const mermaidBrowserPath = getMermaidBrowserPath()
// Linux で、Mermaid の図の日本語が豆腐にならないよう、テーマの Noto Sans JP をブラウザから使えるようにする。
// ブラウザを起動する前（この設定ファイルを読み込んだとき）に設定する必要がある。
useBundledFonts()

module.exports = {
  // 本のタイトルと著者は manuscripts/config/book.yml で設定する。
  title: book.title,
  author: book.author,
  language: 'ja',
  size: 'A5',
  theme: [
    '@vivliostyle/theme-base@2.1.1', // 大技林テーマが 3.0.0 に対応したら削除してください。
    '@vivliostyle/theme-techbook@2.0.2', // 大技林テーマが 3.0.0 に対応したら削除してください。
    'vivliostyle-theme-macneko-techbook@0.5.0',
    '@mitsuharu/vivliostyle-theme-noto-sans-jp@0.1.4',
    'theme/theme-custom',
  ],
  entry: getBookEntries(),
  entryContext: './manuscripts',
  // コードブロック（```mermaid）の Mermaid の図を、SVG の画像（<img>）にして埋め込む。
  // inline-svg にしないのは、図の中の id や CSS が本文やほかの図とぶつからないようにするため。
  documentProcessor: (options, metadata) =>
    VFM(options, metadata)
      .use(rehypeMermaid, {
        strategy: 'img-svg',
        // ガントチャートは、ほかの図と違ってブラウザの画面の幅いっぱいに描かれ、
        // 本文の幅に縮めると文字が読めないほど小さくなる。そのため、本文の幅（A5 で
        // 左右の余白が 18mm のとき約 112mm = 約 420px）に合わせて描く。
        // 図のフォントは、本文と同じ Noto Sans JP にする。
        mermaidConfig: {
          fontFamily: MERMAID_FONT_FAMILY,
          themeVariables: { fontFamily: MERMAID_FONT_FAMILY },
          gantt: { useWidth: 420 },
        },
        launchOptions: mermaidBrowserPath
          ? { executablePath: mermaidBrowserPath }
          : undefined,
      })
      // 印刷入稿用 PDF（PDF/X-1a）は透明効果を使えないため、図の半透明を不透明にする。
      .use(rehypeOpaqueMermaid),
  output: ['output/ebook.pdf'],
  workspaceDir: '.vivliostyle',
  toc: false,
  cover: undefined,
}
