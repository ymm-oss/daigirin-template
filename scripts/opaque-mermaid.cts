/**
 * Mermaid の図（rehype-mermaid が作る SVG の画像）から、透明効果を取り除く。
 * vivliostyle.config.js から、rehype-mermaid のあとに rehype のプラグインとして使う。
 *
 * 印刷入稿用 PDF（PDF/X-1a）は透明効果を使えない。Mermaid は、矢印のラベルの背景、
 * ガントチャートの帯、円グラフなど、図の種類ごとにさまざまな場所で半透明を使う。
 * Mermaid の themeCSS で 1 つずつ打ち消すと、図の種類やバージョンが変わるたびに漏れが出るため、
 * できあがった SVG の文字列を書き換えて、まとめて不透明にする。
 *
 * - 半透明の色（rgba()、hsla()、8 桁・4 桁の 16 進数）は、白の上に重ねたときの不透明な色にする。
 * - 不透明度（opacity、fill-opacity、stroke-opacity、stop-opacity）は 1 にする。
 *   下にある色が分からないため、白の上に重ねた色にはできない。
 *   0 のときは隠すための指定なので、1 にせず、visibility: hidden や fill: none で隠す。
 * - 塗りと線の transparent は none にする。Chrome は transparent を、不透明度 0 の塗りとして PDF に書くため。
 * - フィルター（影の drop-shadow など）を外す。ぼかした影は半透明で描かれるため。
 *   印刷では影がなくても図の意味は変わらない。
 * - shape-rendering: crispEdges を auto にする。Chrome は crispEdges の細い線を、
 *   線の太さの代わりに不透明度を下げた線として PDF に書くため（ガントチャートの目盛りなど）。
 */

const SVG_DATA_URI_PREFIX = 'data:image/svg+xml,'

/** 0〜255 の色の値を、白の上に不透明度 alpha で重ねたときの値にする */
function blendOnWhite(value: number, alpha: number): number {
  const a = Math.min(Math.max(alpha, 0), 1)
  return Math.round(value * a + 255 * (1 - a))
}

/** CSS の数値または百分率を、0〜1 の不透明度として読む */
function parseAlpha(text: string): number {
  const trimmed = text.trim()
  return trimmed.endsWith('%')
    ? Number(trimmed.slice(0, -1)) / 100
    : Number(trimmed)
}

/** CSS の色の値（0〜255 の数値、または百分率）を読む */
function parseChannel(text: string): number {
  const trimmed = text.trim()
  return trimmed.endsWith('%')
    ? (Number(trimmed.slice(0, -1)) / 100) * 255
    : Number(trimmed)
}

/** HSL（色相は度、彩度と明度は 0〜1）を 0〜255 の RGB にする */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

function toRgb([r, g, b]: number[], alpha: number): string {
  return `rgb(${blendOnWhite(r, alpha)}, ${blendOnWhite(g, alpha)}, ${blendOnWhite(b, alpha)})`
}

/** 引数をカンマ、空白、スラッシュ（rgb(0 0 0 / 50%) の形）で分ける */
function splitArgs(args: string): string[] {
  return args
    .split(/[\s,/]+/)
    .map((arg) => arg.trim())
    .filter((arg) => arg !== '')
}

/** 半透明の色を、白の上に重ねたときの不透明な色にする */
function makeColorsOpaque(value: string): string {
  return (
    value
      // rgba(r, g, b, a)、rgb(r g b / a)
      .replace(/rgba?\(([^()]*)\)/gi, (match, args: string) => {
        const parts = splitArgs(args)
        if (parts.length !== 4) return match
        const alpha = parseAlpha(parts[3])
        if (!Number.isFinite(alpha)) return match
        return toRgb(parts.slice(0, 3).map(parseChannel), alpha)
      })
      // hsla(h, s%, l%, a)、hsl(h s% l% / a)
      .replace(/hsla?\(([^()]*)\)/gi, (match, args: string) => {
        const parts = splitArgs(args)
        if (parts.length !== 4) return match
        const alpha = parseAlpha(parts[3])
        const [h, s, l] = [
          Number.parseFloat(parts[0]),
          parseAlpha(parts[1]),
          parseAlpha(parts[2]),
        ]
        if (![alpha, h, s, l].every(Number.isFinite)) return match
        return toRgb(hslToRgb(h, s, l), alpha)
      })
      // #rrggbbaa、#rgba。id の参照（url(#abcd)）と文字参照（&#8217;）は色ではない。
      .replace(
        /(?<!url\(\s*["']?|&)#([0-9a-f]{8}|[0-9a-f]{4})(?![0-9a-z_-])/gi,
        (_match, hex: string) => {
          const full =
            hex.length === 4
              ? hex
                  .split('')
                  .map((c) => c + c)
                  .join('')
              : hex
          const [r, g, b, a] = [0, 2, 4, 6].map((i) =>
            Number.parseInt(full.slice(i, i + 2), 16),
          )
          return toRgb([r, g, b], a / 255)
        },
      )
  )
}

/**
 * 不透明度 0 で隠している要素を、透明効果を使わずに隠す CSS の宣言。
 * 不透明度を 1 にすると、見えないはずの要素（architecture の図の分岐点など）が現れるため。
 */
const HIDDEN_DECLARATIONS: Record<string, string> = {
  opacity: 'visibility: hidden !important',
  'fill-opacity': 'fill: none !important',
  'stroke-opacity': 'stroke: none !important',
  'stop-opacity': 'stop-color: #fff !important',
}

/** CSS の宣言の並び（{ } の中や style 属性の値）から透明効果を取り除く */
function makeDeclarationsOpaque(css: string): string {
  return (
    makeColorsOpaque(css)
      // opacity: 0.5、fill-opacity: 50% など
      .replace(
        /(^|[^a-z-])((?:fill-|stroke-|stop-)?opacity)\s*:\s*([0-9.]+%?)(\s*!important)?/gi,
        (
          _match,
          before: string,
          property: string,
          value: string,
          important = '',
        ) =>
          parseAlpha(value) === 0
            ? `${before}${HIDDEN_DECLARATIONS[property.toLowerCase()]}`
            : `${before}${property}: 1${important}`,
      )
      // fill: transparent など
      .replace(/(^|[^a-z-])(fill|stroke)(\s*:\s*)transparent/gi, '$1$2$3none')
      // filter: drop-shadow(1px 2px 2px rgb(0, 0, 0)) など。
      // 値の中の括弧は 2 段（drop-shadow の中の rgb）まで読む。
      .replace(
        /(^|[^a-z-])filter\s*:\s*(?:[^;{}()]|\((?:[^()]|\([^()]*\))*\))+/gi,
        '$1filter: none',
      )
      .replace(/(shape-rendering\s*:\s*)crispEdges/gi, '$1auto')
  )
}

const COLOR_ATTRIBUTES = new Set([
  'fill',
  'stroke',
  'color',
  'stop-color',
  'flood-color',
  'lighting-color',
])

/** 開始タグの属性から透明効果を取り除く */
function makeTagOpaque(tag: string): string {
  const hidden: string[] = []
  const opaque = tag.replace(
    /(\s+)([a-z:-]+)(\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
    (match, space, attribute, equal, doubleQuoted, singleQuoted) => {
      const quote = doubleQuoted === undefined ? "'" : '"'
      const value: string = doubleQuoted ?? singleQuoted
      const name: string = attribute.toLowerCase()
      const write = (next: string) =>
        `${space}${attribute}${equal}${quote}${next}${quote}`

      if (name === 'filter') return ''
      if (name === 'style') return write(makeDeclarationsOpaque(value))
      if (Object.hasOwn(HIDDEN_DECLARATIONS, name)) {
        if (parseAlpha(value) === 0) hidden.push(HIDDEN_DECLARATIONS[name])
        return write('1')
      }
      if (COLOR_ATTRIBUTES.has(name)) {
        const isPaint = name === 'fill' || name === 'stroke'
        return isPaint && value.trim().toLowerCase() === 'transparent'
          ? write('none')
          : write(makeColorsOpaque(value))
      }
      if (name === 'shape-rendering' && value.trim() === 'crispEdges') {
        return write('auto')
      }
      return match
    },
  )
  if (hidden.length === 0) return opaque

  // 図の <style> の指定より優先されるよう、属性ではなく style 属性に書く。
  const declarations = hidden.join('; ')
  const stylePattern = /(\sstyle\s*=\s*)(["'])/i
  return stylePattern.test(opaque)
    ? opaque.replace(stylePattern, `$1$2${declarations}; `)
    : opaque.replace(/\s*\/?>$/, (end) => ` style="${declarations}"${end}`)
}

/**
 * SVG の文字列から透明効果を取り除く。
 * 図の中の文字（「Issue #1234」など）を色の指定と取り違えて書き換えないよう、
 * CSS（<style> の { } の中）と、開始タグの属性だけを書き換える。
 */
function makeSvgOpaque(svg: string): string {
  return svg.replace(
    /<!--[\s\S]*?-->|(<style\b[^>]*>)([\s\S]*?)(<\/style>)|<[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi,
    (match, styleOpen?: string, css?: string, styleClose?: string) => {
      if (match.startsWith('<!--')) return match
      if (styleOpen !== undefined && css !== undefined) {
        const opaqueCss = css.replace(/\{[^{}]*\}/g, makeDeclarationsOpaque)
        return `${styleOpen}${opaqueCss}${styleClose}`
      }
      return makeTagOpaque(match)
    },
  )
}

/** SVG のデータ URI の src から透明効果を取り除く。SVG でなければ undefined を返す */
function makeSvgDataUriOpaque(src: string): string | undefined {
  if (!src.startsWith(SVG_DATA_URI_PREFIX)) return undefined
  const svg = decodeURIComponent(src.slice(SVG_DATA_URI_PREFIX.length))
  return SVG_DATA_URI_PREFIX + encodeURIComponent(makeSvgOpaque(svg))
}

type HastNode = {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

/** Mermaid の図の <img>（rehype-mermaid の img-svg が作る、id が mermaid- で始まるもの）か */
function isMermaidImage(node: HastNode): boolean {
  return (
    node.type === 'element' &&
    node.tagName === 'img' &&
    typeof node.properties?.id === 'string' &&
    node.properties.id.startsWith('mermaid-') &&
    typeof node.properties.src === 'string'
  )
}

function visit(node: HastNode) {
  if (isMermaidImage(node) && node.properties) {
    const opaque = makeSvgDataUriOpaque(node.properties.src as string)
    if (opaque) node.properties.src = opaque
  }
  for (const child of node.children ?? []) visit(child)
}

/** rehype のプラグイン。rehype-mermaid（strategy: 'img-svg'）のあとに使う */
function rehypeOpaqueMermaid() {
  return (tree: HastNode) => {
    visit(tree)
  }
}

module.exports = {
  makeSvgOpaque,
  makeSvgDataUriOpaque,
  rehypeOpaqueMermaid,
}
