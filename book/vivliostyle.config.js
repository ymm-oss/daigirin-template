const { getBookEntries } = require('../scripts/getArticleEntries.cts')
const { getTitle, getAuthor } = require('../scripts/getBookConfig.cts')

module.exports = {
  // 本のタイトルと著者は manuscripts/config/book.yml で設定する。
  title: getTitle(),
  author: getAuthor(),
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
  output: ['output/ebook.pdf'],
  workspaceDir: '.vivliostyle',
  toc: false,
  cover: undefined,
}
