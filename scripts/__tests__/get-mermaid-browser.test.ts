import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const {
  getBrowserCacheDirs,
  findChromeInCacheDir,
  getSystemBrowserPaths,
  getMermaidBrowserPath,
} = require('../get-mermaid-browser.cts') as {
  getBrowserCacheDirs: (
    platform?: NodeJS.Platform,
    env?: NodeJS.ProcessEnv,
    homeDir?: string,
  ) => string[]
  findChromeInCacheDir: (cacheDir: string) => string | undefined
  getSystemBrowserPaths: (platform?: NodeJS.Platform) => string[]
  getMermaidBrowserPath: (
    env?: NodeJS.ProcessEnv,
    cacheDirs?: string[],
    systemPaths?: string[],
  ) => string | undefined
}

describe('getBrowserCacheDirs', () => {
  test('Docker のイメージの /opt/puppeteer を最初に探す', () => {
    expect(getBrowserCacheDirs('linux', {}, '/home/user')[0]).toBe(
      '/opt/puppeteer',
    )
  })

  test('Linux では XDG_CACHE_HOME の vivliostyle/browsers を探す', () => {
    expect(
      getBrowserCacheDirs('linux', { XDG_CACHE_HOME: '/cache' }, '/home/user'),
    ).toEqual(['/opt/puppeteer', '/cache/vivliostyle/browsers'])
  })

  test('Linux で XDG_CACHE_HOME がなければ ~/.cache を探す', () => {
    expect(getBrowserCacheDirs('linux', {}, '/home/user')).toEqual([
      '/opt/puppeteer',
      '/home/user/.cache/vivliostyle/browsers',
    ])
  })

  test('macOS では ~/Library/Caches を探す', () => {
    expect(getBrowserCacheDirs('darwin', {}, '/Users/user')).toEqual([
      '/opt/puppeteer',
      '/Users/user/Library/Caches/vivliostyle/browsers',
    ])
  })

  test('対応していない OS では /opt/puppeteer だけを探す', () => {
    expect(getBrowserCacheDirs('aix', {}, '/home/user')).toEqual([
      '/opt/puppeteer',
    ])
  })
})

describe('getSystemBrowserPaths', () => {
  test('Linux では /usr/bin/google-chrome を最初に探す', () => {
    expect(getSystemBrowserPaths('linux')[0]).toBe('/usr/bin/google-chrome')
  })

  test('対応していない OS では候補がない', () => {
    expect(getSystemBrowserPaths('aix')).toEqual([])
  })
})

describe('Chrome の実行ファイルを探す', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-mermaid-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const touch = (...parts: string[]) => {
    const file = path.join(tmpDir, ...parts)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '')
    return file
  }

  describe('findChromeInCacheDir', () => {
    test('Linux の Chrome を見つける', () => {
      const chrome = touch(
        'chrome',
        'linux-160.0.8195.19',
        'chrome-linux64',
        'chrome',
      )
      expect(findChromeInCacheDir(tmpDir)).toBe(chrome)
    })

    test('Linux（arm64）の Chrome を見つける', () => {
      const chrome = touch(
        'chrome',
        'linux_arm-160.0.8195.19',
        'chrome-linux-arm64',
        'chrome',
      )
      expect(findChromeInCacheDir(tmpDir)).toBe(chrome)
    })

    test('macOS の Chrome for Testing を見つける', () => {
      const chrome = touch(
        'chrome',
        'mac_arm-160.0.8195.19',
        'chrome-mac-arm64',
        'Google Chrome for Testing.app',
        'Contents',
        'MacOS',
        'Google Chrome for Testing',
      )
      expect(findChromeInCacheDir(tmpDir)).toBe(chrome)
    })

    test('複数の版があれば、新しい版を選ぶ（文字列ではなく数値で比べる）', () => {
      touch('chrome', 'linux-99.0.1.1', 'chrome-linux64', 'chrome')
      const newer = touch(
        'chrome',
        'linux-160.0.8195.19',
        'chrome-linux64',
        'chrome',
      )
      expect(findChromeInCacheDir(tmpDir)).toBe(newer)
    })

    test('chrome ディレクトリがなければ undefined を返す', () => {
      expect(findChromeInCacheDir(tmpDir)).toBeUndefined()
    })

    test('実行ファイルのない版のディレクトリは飛ばす', () => {
      fs.mkdirSync(path.join(tmpDir, 'chrome', 'linux-170.0.0.0'), {
        recursive: true,
      })
      const chrome = touch(
        'chrome',
        'linux-160.0.8195.19',
        'chrome-linux64',
        'chrome',
      )
      expect(findChromeInCacheDir(tmpDir)).toBe(chrome)
    })
  })

  describe('getMermaidBrowserPath', () => {
    test('MERMAID_BROWSER_PATH があれば、それを最優先で使う', () => {
      const fromEnv = touch('my-chrome')
      touch('cache', 'chrome', 'linux-1.0.0.0', 'chrome-linux64', 'chrome')
      expect(
        getMermaidBrowserPath(
          { MERMAID_BROWSER_PATH: fromEnv },
          [path.join(tmpDir, 'cache')],
          [],
        ),
      ).toBe(fromEnv)
    })

    test('MERMAID_BROWSER_PATH のファイルがなければエラーにする', () => {
      const missing = path.join(tmpDir, 'missing-chrome')
      expect(() =>
        getMermaidBrowserPath({ MERMAID_BROWSER_PATH: missing }, [], []),
      ).toThrow(`MERMAID_BROWSER_PATH に指定したブラウザが見つかりません`)
    })

    test('Vivliostyle CLI の Chrome を、OS の Chrome より優先する', () => {
      const cached = touch(
        'cache',
        'chrome',
        'linux-1.0.0.0',
        'chrome-linux64',
        'chrome',
      )
      const system = touch('system-chrome')
      expect(
        getMermaidBrowserPath({}, [path.join(tmpDir, 'cache')], [system]),
      ).toBe(cached)
    })

    test('キャッシュの候補を順に探す', () => {
      const second = touch(
        'second',
        'chrome',
        'linux-1.0.0.0',
        'chrome-linux64',
        'chrome',
      )
      expect(
        getMermaidBrowserPath(
          {},
          [path.join(tmpDir, 'first'), path.join(tmpDir, 'second')],
          [],
        ),
      ).toBe(second)
    })

    test('Vivliostyle CLI の Chrome がなければ、OS の Chrome を使う', () => {
      const system = touch('system-chrome')
      expect(
        getMermaidBrowserPath(
          {},
          [path.join(tmpDir, 'cache')],
          [path.join(tmpDir, 'missing'), system],
        ),
      ).toBe(system)
    })

    test('どれもなければ undefined を返す（Playwright のブラウザを使う）', () => {
      expect(
        getMermaidBrowserPath(
          {},
          [path.join(tmpDir, 'cache')],
          [path.join(tmpDir, 'missing')],
        ),
      ).toBeUndefined()
    })
  })
})
