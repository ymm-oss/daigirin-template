import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFName,
  type PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib'

/**
 * PDF の中身（オブジェクトの参照、コンテンツストリーム、フォーム）を読む共有ユーティリティ。
 * 印刷入稿用 PDF、文字の大きさ、豆腐の検査などから使う。
 */

/** 読んでいる PDF。検査ごとの状態を足した型も、そのまま渡せる。 */
export type PdfContext = { doc: PDFDocument }

export const name = (value: string) => PDFName.of(value)

/** 参照なら、参照先のオブジェクトを返す。 */
export const lookup = (ctx: PdfContext, value: PDFObject | undefined) =>
  value instanceof PDFRef ? ctx.doc.context.lookup(value) : value

/** 辞書か、ストリームの辞書を返す。どちらでもなければ undefined を返す。 */
export const lookupDict = (ctx: PdfContext, value: PDFObject | undefined) => {
  const resolved = lookup(ctx, value)
  if (resolved instanceof PDFDict) return resolved
  if (resolved instanceof PDFRawStream) return resolved.dict
  return undefined
}

/** 文字を描くオペレーター */
export const textShowingOperators: ReadonlySet<string> = new Set([
  'Tj',
  'TJ',
  "'",
  '"',
])

export type ContentOperation = { operator: string; operands: string[] }

/**
 * コンテンツストリームを、オペランドとオペレーターの並びに分解する。
 * 文字列・16 進文字列・配列・辞書は 1 つのオペランドとして扱い、
 * インライン画像（BI ... ID ... EI）は辞書部分だけを残す。
 */
export const tokenizeContentStream = (
  content: Uint8Array,
): ContentOperation[] => {
  const text = Buffer.from(content).toString('latin1')
  const result: ContentOperation[] = []
  let operands: string[] = []
  let i = 0
  const isWhite = (c: string) => /[\s\0]/.test(c)
  const isDelimiter = (c: string) => '()<>[]{}/%'.includes(c)

  const readBalanced = (open: string, close: string): string => {
    let depth = 0
    const start = i
    while (i < text.length) {
      const c = text[i]
      if (open === '(' && c === '\\') {
        i += 2
        continue
      }
      if (open !== '(' && c === '(') {
        // 配列や辞書の中の文字列にある ] や >> を、配列や辞書の終わりとみなさない。
        readBalanced('(', ')')
        continue
      }
      if (text.startsWith(open, i)) depth++
      else if (text.startsWith(close, i)) {
        depth--
        if (depth === 0) {
          i += close.length
          return text.slice(start, i)
        }
      }
      i += open.length === 2 && text.startsWith(open, i) ? 2 : 1
    }
    return text.slice(start)
  }

  while (i < text.length) {
    const c = text[i]
    if (isWhite(c)) {
      i++
    } else if (c === '%') {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++
    } else if (c === '(') {
      operands.push(readBalanced('(', ')'))
    } else if (text.startsWith('<<', i)) {
      operands.push(readBalanced('<<', '>>'))
    } else if (c === '<') {
      const end = text.indexOf('>', i)
      operands.push(text.slice(i, end + 1))
      i = end + 1
    } else if (c === '[') {
      operands.push(readBalanced('[', ']'))
    } else if (c === '/') {
      const start = i
      i++
      while (i < text.length && !isWhite(text[i]) && !isDelimiter(text[i])) i++
      operands.push(text.slice(start, i))
    } else {
      const start = i
      while (i < text.length && !isWhite(text[i]) && !isDelimiter(text[i])) i++
      if (i === start) {
        i++
        continue
      }
      const token = text.slice(start, i)
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(token)) {
        operands.push(token)
      } else if (token === 'BI') {
        // インライン画像。ID までを辞書として読み、EI までの画像データを読み飛ばす。
        const idIndex = text.indexOf('ID', i)
        const dict = text.slice(i, idIndex)
        const eiMatch = /\sEI(?=[\s\0]|$)/.exec(text.slice(idIndex + 3))
        i =
          eiMatch === null
            ? text.length
            : idIndex + 3 + eiMatch.index + eiMatch[0].length
        result.push({ operator: 'BI', operands: [dict] })
        operands = []
      } else {
        result.push({ operator: token, operands })
        operands = []
      }
    }
  }
  return result
}

/**
 * コンテンツストリーム（ページの Contents のように、配列のこともある）の命令を、順に返す。
 */
export function* readOperations(
  ctx: PdfContext,
  stream: PDFObject | undefined,
): Generator<ContentOperation> {
  const streams = lookup(ctx, stream)
  const list =
    streams instanceof PDFArray
      ? streams.asArray().map((item) => lookup(ctx, item))
      : [streams]
  for (const item of list) {
    if (!(item instanceof PDFRawStream)) continue
    yield* tokenizeContentStream(decodePDFRawStream(item).decode())
  }
}

/** Do の命令のオペランドから、描かれる XObject（画像やフォーム）の参照を返す。 */
export const xObjectRef = (
  ctx: PdfContext,
  resources: PDFDict | undefined,
  operands: string[],
) => {
  const xObjectName = operands.at(-1)
  const xObjects = lookupDict(ctx, resources?.get(name('XObject')))
  return xObjectName ? xObjects?.get(name(xObjectName.slice(1))) : undefined
}

/** フォーム XObject の中で使うリソースを返す。フォームになければ、呼び出し元のものを使う。 */
export const formResources = (
  ctx: PdfContext,
  form: PDFRawStream,
  resources: PDFDict | undefined,
) => lookupDict(ctx, form.dict.get(name('Resources'))) ?? resources

export type Matrix = [number, number, number, number, number, number]

export const identity: Matrix = [1, 0, 0, 1, 0, 0]

/** PDF の変換行列の積（m を適用してから n を適用する） */
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
]

/** フォーム XObject の変換行列を返す。 */
export const formMatrix = (ctx: PdfContext, form: PDFRawStream): Matrix => {
  const matrix = lookup(ctx, form.dict.get(name('Matrix')))
  return matrix instanceof PDFArray
    ? (matrix
        .asArray()
        .map((value) => (lookup(ctx, value) as PDFNumber).asNumber()) as Matrix)
    : identity
}

/** フォームが自分自身を描くような壊れた PDF で、無限に再帰しないための上限 */
export const maxFormDepth = 16
