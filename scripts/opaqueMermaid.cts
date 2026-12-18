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
 * - 塗りと線の transparent は none にする。Chrome は transparent を、不透明度 0 の塗りとして PDF に書くため。
 * - フィルター（影の drop-shadow など）を外す。ぼかした影は半透明で描かれるため。
 * - shape-rendering: crispEdges を auto にする。Chrome は crispEdges の細い線を、
 *   線の太さの代わりに不透明度を下げた線として PDF に書くため（ガントチャートの目盛りなど）。
 *   印刷では影がなくても図の意味は変わらない。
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

/** SVG の文字列から透明効果を取り除く */
function makeSvgOpaque(svg: string): string {
  return (
    svg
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
      // #rrggbbaa、#rgba。id の参照（url(#id)、href='#id'）と区別するため、
      // 16 進数の文字だけからなる 8 桁・4 桁のものに限る。
      .replace(
        /#([0-9a-f]{8}|[0-9a-f]{4})(?![0-9a-z_-])/gi,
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
      // CSS の opacity: 0.5、fill-opacity: 50% など
      .replace(
        /(^|[^a-z-])((?:fill-|stroke-|stop-)?opacity)\s*:\s*[0-9.]+%?/gi,
        '$1$2: 1',
      )
      // 属性の opacity="0.5"、fill-opacity='0.5' など
      .replace(
        /(\s)((?:fill-|stroke-|stop-)?opacity)\s*=\s*(["'])[^"']*\3/gi,
        '$1$2=$31$3',
      )
      // CSS の fill: transparent、属性の stroke='transparent' など
      .replace(
        /(^|[^a-z-])(fill|stroke)(\s*:\s*|\s*=\s*["'])transparent/gi,
        '$1$2$3none',
      )
      // CSS の filter: drop-shadow(1px 2px 2px rgb(0, 0, 0)) など。
      // 値の中の括弧は 2 段（drop-shadow の中の rgb）まで読む。
      .replace(
        /(^|[^a-z-])filter\s*:\s*(?:[^;{}()]|\((?:[^()]|\([^()]*\))*\))+/gi,
        '$1filter: none',
      )
      // 属性の filter="url(#id)"
      .replace(/\sfilter\s*=\s*(["'])[^"']*\1/gi, '')
      // CSS の shape-rendering: crispEdges、属性の shape-rendering="crispEdges"
      .replace(/(shape-rendering)(\s*:\s*|\s*=\s*["'])crispEdges/gi, '$1$2auto')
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
