import * as fs from 'node:fs'
import * as path from 'node:path'

const themeDir = path.resolve(import.meta.dirname, '../../book/theme')

const cssFiles = fs
  .globSync('**/*.css', {
    cwd: themeDir,
    exclude: (file) => file.includes('node_modules'),
  })
  .sort()

test('テーマの CSS を見つけられる', () => {
  expect(cssFiles).toContain(path.join('theme-custom', 'themes', 'styles.css'))
})

// Vivliostyle は、画像の max-width と max-height に単位の混ざった calc() があると 0 とみなし、
// PNG や JPEG の画像が、警告なしに PDF から消える。
test.each(cssFiles)('%s の上限の大きさに calc() を使わない', (file) => {
  const css = fs
    .readFileSync(path.join(themeDir, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  expect(css.match(/max-(?:width|height)\s*:[^;}]*calc\([^;}]*/g)).toBeNull()
})
