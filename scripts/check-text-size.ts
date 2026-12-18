import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib'
import {
  identity,
  type Matrix,
  multiply,
  tokenizeContentStream,
} from './check-press-pdf.ts'

/**
 * PDF の中の小さすぎる文字を探すスクリプト
 *
 * `book/output/ebook.pdf`（引数でパスを指定できる）の各ページで、実際に描かれる文字の大きさ
 * （フォントサイズに、文字とページの変換行列の拡大率を掛けたもの）を調べ、
 * しきい値より小さい文字があるページを警告として出す。
 *
 * 1 ページより高い図（Mermaid の図など）は、テーマの CSS でページの高さまで縮めて表示される。
 * 縮めすぎると図の中の文字が読めなくなるため、それを見つけるために使う。
 * 図が画像（PNG や JPEG）のときは、中の文字を調べられない。
 *
 * 警告にとどめ、終了コードは 0 にする。`--strict` を付けたときだけ、見つかったら終了コード 1 にする。
 */

/** これより小さい文字を警告する（pt）。本文は 7.5pt、ノンブルや脚注は 6pt 前後。 */
export const defaultMinTextSize = 4

const defaultPdfPath = 'book/output/ebook.pdf'

/** フォームが自分自身を描くような壊れた PDF で、無限に再帰しないための上限 */
const maxFormDepth = 16

export type SmallTextPage = {
  /** 1 始まりのページ番号 */
  page: number
  /** そのページでいちばん小さい文字の大きさ（pt） */
  minSize: number
  /** しきい値より小さい文字を描く命令の数 */
  count: number
}

type Context = {
  doc: PDFDocument
}

const name = (value: string) => PDFName.of(value)

const lookup = (ctx: Context, value: PDFObject | undefined) =>
  value instanceof PDFRef ? ctx.doc.context.lookup(value) : value

const lookupDict = (ctx: Context, value: PDFObject | undefined) => {
  const resolved = lookup(ctx, value)
  if (resolved instanceof PDFDict) return resolved
  if (resolved instanceof PDFRawStream) return resolved.dict
  return undefined
}

/** 変換行列で、長さが何倍になるか（面積の拡大率の平方根） */
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

const textShowingOperators = new Set(['Tj', 'TJ', "'", '"'])

/**
 * コンテンツストリームを変換行列をたどりながら読み、文字を描く命令ごとに、
 * 実際に描かれる文字の大きさ（pt）を集める。フォーム XObject の中も再帰的にたどる。
 */
const collectTextSizes = (
  ctx: Context,
  stream: PDFObject | undefined,
  resources: PDFDict | undefined,
  initial: Matrix,
  sizes: number[],
  depth = 0,
) => {
  const streams = lookup(ctx, stream)
  const list =
    streams instanceof PDFArray
      ? streams.asArray().map((item) => lookup(ctx, item))
      : [streams]
  let ctm = initial
  let fontSize = 0
  let textMatrix: Matrix = identity
  const stack: Array<{ ctm: Matrix; fontSize: number }> = []
  for (const item of list) {
    if (!(item instanceof PDFRawStream)) continue
    const content = decodePDFRawStream(item).decode()
    for (const { operator, operands } of tokenizeContentStream(content)) {
      if (operator === 'q') {
        // フォントサイズはグラフィックス状態の一部なので、q と Q で保存・復元される。
        stack.push({ ctm, fontSize })
      } else if (operator === 'Q') {
        const saved = stack.pop()
        if (saved) ({ ctm, fontSize } = saved)
      } else if (operator === 'cm') {
        ctm = multiply(operands.slice(-6).map(Number) as Matrix, ctm)
      } else if (operator === 'BT') {
        textMatrix = identity
      } else if (operator === 'Tf') {
        fontSize = Number(operands.at(-1))
      } else if (operator === 'Tm') {
        textMatrix = operands.slice(-6).map(Number) as Matrix
      } else if (textShowingOperators.has(operator)) {
        // Td・TD・T* は文字の位置を動かすだけで、大きさは変えないため追わない。
        const size = Math.abs(fontSize) * scaleOf(multiply(textMatrix, ctm))
        if (Number.isFinite(size) && size > 0) sizes.push(size)
      } else if (operator === 'Do' && depth < maxFormDepth) {
        const xObjectName = operands.at(-1)
        const xObjects = lookupDict(ctx, resources?.get(name('XObject')))
        const xObject = lookup(
          ctx,
          xObjectName ? xObjects?.get(name(xObjectName.slice(1))) : undefined,
        )
        if (
          !(xObject instanceof PDFRawStream) ||
          xObject.dict.get(name('Subtype'))?.toString() !== '/Form'
        ) {
          continue
        }
        const matrix = lookup(ctx, xObject.dict.get(name('Matrix')))
        const formMatrix =
          matrix instanceof PDFArray
            ? (matrix
                .asArray()
                .map((value) =>
                  (lookup(ctx, value) as PDFNumber).asNumber(),
                ) as Matrix)
            : identity
        const formResources =
          lookupDict(ctx, xObject.dict.get(name('Resources'))) ?? resources
        collectTextSizes(
          ctx,
          xObject,
          formResources,
          multiply(formMatrix, ctm),
          sizes,
          depth + 1,
        )
      }
    }
  }
}

/**
 * しきい値（pt）より小さい文字があるページを返す。なければ空の配列を返す。
 */
export const findSmallTextPages = async (
  pdfBytes: Uint8Array,
  minSize: number = defaultMinTextSize,
): Promise<SmallTextPage[]> => {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false })
  const ctx: Context = { doc }
  const result: SmallTextPage[] = []
  doc.getPages().forEach((page, index) => {
    const sizes: number[] = []
    collectTextSizes(
      ctx,
      page.node.get(name('Contents')),
      page.node.Resources(),
      identity,
      sizes,
    )
    const small = sizes.filter((size) => size < minSize)
    if (small.length > 0) {
      result.push({
        page: index + 1,
        minSize: Math.min(...small),
        count: small.length,
      })
    }
  })
  return result
}

const main = async () => {
  const args = process.argv.slice(2)
  const strict = args.includes('--strict')
  const pdfPath = args.find((arg) => !arg.startsWith('--')) ?? defaultPdfPath
  if (!fs.existsSync(pdfPath)) {
    throw new Error(`PDF file "${pdfPath}" does not exist.`)
  }
  const pages = await findSmallTextPages(fs.readFileSync(pdfPath))
  if (pages.length === 0) {
    console.log(
      `${pdfPath}: ${defaultMinTextSize}pt より小さい文字はありませんでした。`,
    )
    return
  }
  // GitHub Actions では、::warning:: の行が実行結果の画面に警告として表示される。
  const prefix = process.env.GITHUB_ACTIONS === 'true' ? '::warning::' : ''
  for (const { page, minSize, count } of pages) {
    console.warn(
      `${prefix}${pdfPath} の ${page} ページに、${defaultMinTextSize}pt より小さい文字があります（最小 ${minSize.toFixed(1)}pt、${count} か所）。図が縮められて、読めなくなっていないか確かめてください。`,
    )
  }
  if (strict) process.exitCode = 1
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
