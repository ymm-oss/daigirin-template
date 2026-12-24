/**
 * Mermaid の図を描くブラウザ（Chrome）の実行ファイルを探す。
 * vivliostyle.config.js から使う。
 *
 * rehype-mermaid は Playwright でブラウザを開いて図を描く。Playwright の Chromium を
 * 別に入れると、Vivliostyle CLI が PDF を作るために入れる Chrome と二重になるため、
 * なるべく Vivliostyle CLI の Chrome か、すでに入っている Chrome を使う。
 *
 * Vivliostyle CLI は、原稿を HTML にしたあとで Chrome を入れる。そのため、Chrome を
 * 入れる前の初回のビルドでは Vivliostyle CLI の Chrome を使えず、ほかの候補を探す。
 */

// このファイルが実行時に CommonJS として扱われる。
// import * as fs from 'node:fs' では動かないため、require でインポートする。
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

/** 実行ファイルを直接指定するための環境変数 */
const MERMAID_BROWSER_PATH_ENV = 'MERMAID_BROWSER_PATH'

/**
 * Vivliostyle CLI が Chrome を入れるディレクトリの候補を返す。
 * - Docker のイメージ（ghcr.io/vivliostyle/cli）では /opt/puppeteer に入っている。
 * - ローカルでは OS のキャッシュディレクトリの vivliostyle/browsers に入る
 *   （@vivliostyle/cli の getCacheDir と同じ場所）。
 */
function getBrowserCacheDirs(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string[] {
  let osCacheDir: string | undefined
  if (platform === 'linux') {
    osCacheDir = env.XDG_CACHE_HOME || path.join(homeDir, '.cache')
  } else if (platform === 'darwin') {
    osCacheDir = path.join(homeDir, 'Library', 'Caches')
  } else if (platform === 'win32') {
    osCacheDir = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local')
  }
  const dirs = ['/opt/puppeteer']
  if (osCacheDir) {
    dirs.push(path.join(osCacheDir, 'vivliostyle', 'browsers'))
  }
  return dirs
}

/**
 * Chrome のディレクトリ（<cacheDir>/chrome/<platform>-<buildId>/）の中にある実行ファイルの、
 * buildId から見た相対パスの候補。@puppeteer/browsers が展開する配置に合わせている。
 */
const CHROME_EXECUTABLES = [
  ['chrome-linux64', 'chrome'],
  // Apple Silicon の Mac の Docker など。Chrome 153 より前は arm64 でも chrome-linux64 に入る。
  ['chrome-linux-arm64', 'chrome'],
  [
    'chrome-mac-arm64',
    'Google Chrome for Testing.app',
    'Contents',
    'MacOS',
    'Google Chrome for Testing',
  ],
  [
    'chrome-mac-x64',
    'Google Chrome for Testing.app',
    'Contents',
    'MacOS',
    'Google Chrome for Testing',
  ],
  ['chrome-win64', 'chrome.exe'],
]

/** buildId の部分（例: 160.0.8195.19）を版として比べ、新しい順に並べる */
function compareBuildDirDesc(a: string, b: string): number {
  const version = (name: string) =>
    (name.split('-').pop() ?? '').split('.').map((n) => Number(n) || 0)
  const va = version(a)
  const vb = version(b)
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const diff = (vb[i] ?? 0) - (va[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/** キャッシュディレクトリから Chrome の実行ファイルを探す。新しい版を優先する */
function findChromeInCacheDir(cacheDir: string): string | undefined {
  const chromeDir = path.join(cacheDir, 'chrome')
  let buildDirs: string[]
  try {
    buildDirs = fs.readdirSync(chromeDir)
  } catch {
    return undefined
  }
  for (const buildDir of [...buildDirs].sort(compareBuildDirDesc)) {
    for (const parts of CHROME_EXECUTABLES) {
      const candidate = path.join(chromeDir, buildDir, ...parts)
      if (fs.existsSync(candidate)) return candidate
    }
  }
  return undefined
}

/** OS に入っている Chrome・Chromium の実行ファイルの候補 */
function getSystemBrowserPaths(
  platform: NodeJS.Platform = process.platform,
): string[] {
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ]
  }
  if (platform === 'linux') {
    // GitHub Actions の ubuntu-latest には /usr/bin/google-chrome が入っている。
    return [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    ]
  }
  if (platform === 'win32') {
    return [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ]
  }
  return []
}

/**
 * Mermaid の図を描くブラウザの実行ファイルを返す。
 * 1. 環境変数 MERMAID_BROWSER_PATH があれば、それを使う。
 * 2. Vivliostyle CLI が入れた Chrome があれば、それを使う。
 * 3. OS に Chrome・Chromium が入っていれば、それを使う。
 * 4. どれもなければ undefined を返し、Playwright が自分で入れたブラウザを使う
 *    （`yarn playwright install chromium-headless-shell` で入れる）。
 */
function getMermaidBrowserPath(
  env: NodeJS.ProcessEnv = process.env,
  cacheDirs: string[] = getBrowserCacheDirs(process.platform, env),
  systemPaths: string[] = getSystemBrowserPaths(process.platform),
): string | undefined {
  const fromEnv = env[MERMAID_BROWSER_PATH_ENV]
  if (fromEnv) {
    if (!fs.existsSync(fromEnv)) {
      throw new Error(
        `${MERMAID_BROWSER_PATH_ENV} に指定したブラウザが見つかりません（${fromEnv}）。`,
      )
    }
    return fromEnv
  }
  for (const cacheDir of cacheDirs) {
    const found = findChromeInCacheDir(cacheDir)
    if (found) return found
  }
  return systemPaths.find((candidate) => fs.existsSync(candidate))
}

module.exports = {
  MERMAID_BROWSER_PATH_ENV,
  getBrowserCacheDirs,
  findChromeInCacheDir,
  getSystemBrowserPaths,
  getMermaidBrowserPath,
}
