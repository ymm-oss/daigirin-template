import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const { MERMAID_FONT_FAMILY, defaultFontconfigPath, useBundledFonts } =
  require('../mermaid-fonts.cts') as {
    MERMAID_FONT_FAMILY: string
    defaultFontconfigPath: string
    useBundledFonts: (
      env?: NodeJS.ProcessEnv,
      platform?: NodeJS.Platform,
      fontconfigPath?: string,
    ) => boolean
  }

describe('useBundledFonts', () => {
  test('Linux では、FONTCONFIG_FILE に book/fonts.conf を設定する', () => {
    const env: NodeJS.ProcessEnv = {}
    expect(useBundledFonts(env, 'linux')).toBe(true)
    expect(env.FONTCONFIG_FILE).toBe(defaultFontconfigPath)
  })

  test('macOS と Windows では、何もしない', () => {
    for (const platform of ['darwin', 'win32'] as const) {
      const env: NodeJS.ProcessEnv = {}
      expect(useBundledFonts(env, platform)).toBe(false)
      expect(env.FONTCONFIG_FILE).toBeUndefined()
    }
  })

  test('すでに FONTCONFIG_FILE が設定されていれば、上書きしない', () => {
    const env: NodeJS.ProcessEnv = { FONTCONFIG_FILE: '/etc/my-fonts.conf' }
    expect(useBundledFonts(env, 'linux')).toBe(false)
    expect(env.FONTCONFIG_FILE).toBe('/etc/my-fonts.conf')
  })
})

describe('book/fonts.conf', () => {
  const content = fs.readFileSync(defaultFontconfigPath, 'utf8')

  test('OS の既定の設定を読み込む', () => {
    expect(content).toContain(
      '<include ignore_missing="yes">/etc/fonts/fonts.conf</include>',
    )
  })

  test('テーマの Noto Sans JP のディレクトリを、設定ファイルからの相対パスで足す', () => {
    const dir = content.match(/<dir prefix="relative">([^<]+)<\/dir>/)?.[1]
    expect(dir).toBe(
      '.vivliostyle/themes/node_modules/@mitsuharu/vivliostyle-theme-noto-sans-jp/fonts/Noto_Sans_JP',
    )
    // テーマのインストール先（vivliostyle.config.js の workspaceDir）と一致すること
    expect(path.dirname(defaultFontconfigPath)).toBe(
      path.resolve(__dirname, '../../book'),
    )
  })
})

describe('MERMAID_FONT_FAMILY', () => {
  test('本文と同じ Noto Sans JP を使い、ない環境ではゴシック体にする', () => {
    expect(MERMAID_FONT_FAMILY).toBe('"Noto Sans JP", sans-serif')
  })
})
