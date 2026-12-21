import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFObject,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib'
import { tokenizeContentStream } from './check-press-pdf.ts'

/**
 * PDF の中の豆腐（字形がなく □ などで描かれた文字）を探すスクリプト
 *
 * `book/output/ebook.pdf`（引数でパスを指定できる）の各ページで、フォントに字形がない文字を探し、
 * 見つかったページを、直し方とあわせてエラーとして出し、終了コード 1 で終わる。
 *
 * ブラウザ（Chrome）は、使えるフォントのどれにも字形がない文字を、フォントの .notdef（グリフ 0）で描く。
 * Vivliostyle CLI の Docker イメージでは、.notdef の代わりに、豆腐を描くための
 * Adobe NotDef フォントで描く。そのため、次のどちらかで描かれた文字を豆腐とみなす。
 * - Type0 フォント（Chrome が書き出すフォント）のグリフ 0
 * - 名前に NotDef を含むフォント
 * Mermaid の図は OS のフォントで描かれるため、日本語のフォントがない環境で作ると、図の日本語が豆腐になる。
 */

const defaultPdfPath = 'book/output/ebook.pdf'

/** フォームが自分自身を描くような壊れた PDF で、無限に再帰しないための上限 */
const maxFormDepth = 16

export type MissingGlyphPage = {
  /** 1 始まりのページ番号 */
  page: number
  /** 豆腐を描いたフォントの名前（サブセットの接頭辞 ABCDEF+ を除く） */
  fonts: string[]
  /** 豆腐の文字の数 */
  count: number
}

type FontInfo = {
  name: string
  /** 文字のコードから、豆腐かどうかを判定する。判定できないフォントは undefined */
  isMissing: ((code: number) => boolean) | undefined
  /** 1 文字のコードのバイト数 */
  bytesPerCode: number
}

const name = (value: string) => PDFName.of(value)

const textShowingOperators = new Set(['Tj', 'TJ', "'", '"'])

/** 文字列のオペランド（<...> や (...)、TJ の配列）から、文字列のバイト列を取り出す */
export const decodeTextStrings = (operand: string): Uint8Array[] =>
  (operand.match(/<[0-9A-Fa-f\s]*>|\((?:\\[\s\S]|[^\\)])*\)/g) ?? []).map(
    (token) => {
      if (token.startsWith('<')) {
        const hex = token.slice(1, -1).replace(/\s/g, '')
        // 奇数桁の 16 進文字列は、最後に 0 を補う（PDF の仕様）。
        return Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex')
      }
      return decodeLiteralString(token.slice(1, -1))
    },
  )

/** リテラル文字列（(...) の中身）のエスケープを解いて、バイト列にする */
const decodeLiteralString = (body: string): Uint8Array => {
  const bytes: number[] = []
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c !== '\\') {
      bytes.push(c.charCodeAt(0) & 0xff)
      continue
    }
    const next = body[++i]
    const escapes: Record<string, number> = {
      n: 0x0a,
      r: 0x0d,
      t: 0x09,
      b: 0x08,
      f: 0x0c,
    }
    if (next === undefined) break
    if (next in escapes) {
      bytes.push(escapes[next])
    } else if (/[0-7]/.test(next)) {
      const octal = /^[0-7]{1,3}/.exec(body.slice(i))?.[0] ?? next
      bytes.push(Number.parseInt(octal, 8) & 0xff)
      i += octal.length - 1
    } else if (next === '\r' || next === '\n') {
      // 行末の \ は、改行を取り除く（続きの行）。
      if (next === '\r' && body[i + 1] === '\n') i++
    } else {
      bytes.push(next.charCodeAt(0) & 0xff)
    }
  }
  return Uint8Array.from(bytes)
}

type Context = { doc: PDFDocument; fonts: Map<PDFObject, FontInfo> }

const lookup = (ctx: Context, value: PDFObject | undefined) =>
  value instanceof PDFRef ? ctx.doc.context.lookup(value) : value

const lookupDict = (ctx: Context, value: PDFObject | undefined) => {
  const resolved = lookup(ctx, value)
  if (resolved instanceof PDFDict) return resolved
  if (resolved instanceof PDFRawStream) return resolved.dict
  return undefined
}

/** フォントの辞書から、豆腐の判定に使う情報を作る */
const readFont = (ctx: Context, font: PDFDict): FontInfo => {
  const baseFont = font.get(name('BaseFont'))
  const fontName = (
    baseFont instanceof PDFName ? baseFont.decodeText() : ''
  ).replace(/^[A-Z]{6}\+/, '')
  if (/notdef/i.test(fontName)) {
    return { name: fontName, isMissing: () => true, bytesPerCode: 1 }
  }
  if (font.get(name('Subtype'))?.toString() !== '/Type0') {
    // Chrome は文字を Type0 フォントで書き出す。それ以外のフォントは、コードと字形の対応がわからないため判定しない。
    return { name: fontName, isMissing: undefined, bytesPerCode: 1 }
  }
  const encoding = font.get(name('Encoding'))?.toString()
  const descendants = lookup(ctx, font.get(name('DescendantFonts')))
  const cidFont =
    descendants instanceof PDFArray
      ? lookupDict(ctx, descendants.get(0))
      : undefined
  if ((encoding !== '/Identity-H' && encoding !== '/Identity-V') || !cidFont) {
    return { name: fontName, isMissing: undefined, bytesPerCode: 2 }
  }
  // Identity-H では、コードが CID になる。CID から字形（グリフ）への対応は CIDToGIDMap で決まり、
  // 省略や Identity のときは CID がそのままグリフになる。グリフ 0 は .notdef（豆腐）。
  const map = lookup(ctx, cidFont.get(name('CIDToGIDMap')))
  if (map instanceof PDFRawStream) {
    const table = decodePDFRawStream(map).decode()
    return {
      name: fontName,
      isMissing: (cid) =>
        2 * cid + 1 >= table.length ||
        (table[2 * cid] << 8) + table[2 * cid + 1] === 0,
      bytesPerCode: 2,
    }
  }
  return { name: fontName, isMissing: (cid) => cid === 0, bytesPerCode: 2 }
}

const getFont = (ctx: Context, value: PDFObject | undefined) => {
  const dict = lookupDict(ctx, value)
  if (!dict) return undefined
  const key = value ?? dict
  const cached = ctx.fonts.get(key)
  if (cached) return cached
  const info = readFont(ctx, dict)
  ctx.fonts.set(key, info)
  return info
}

/**
 * コンテンツストリームを読み、豆腐の文字を、描いたフォントの名前ごとに数える。
 * フォーム XObject（SVG の図など）の中も再帰的にたどる。
 */
const collectMissingGlyphs = (
  ctx: Context,
  stream: PDFObject | undefined,
  resources: PDFDict | undefined,
  missing: Map<string, number>,
  depth = 0,
) => {
  const streams = lookup(ctx, stream)
  const list =
    streams instanceof PDFArray
      ? streams.asArray().map((item) => lookup(ctx, item))
      : [streams]
  let font: FontInfo | undefined
  const stack: Array<FontInfo | undefined> = []
  for (const item of list) {
    if (!(item instanceof PDFRawStream)) continue
    const content = decodePDFRawStream(item).decode()
    for (const { operator, operands } of tokenizeContentStream(content)) {
      if (operator === 'q') {
        // フォントはグラフィックス状態の一部なので、q と Q で保存・復元される。
        stack.push(font)
      } else if (operator === 'Q') {
        font = stack.pop()
      } else if (operator === 'Tf') {
        const fontName = operands.at(-2)
        const fonts = lookupDict(ctx, resources?.get(name('Font')))
        font = fontName
          ? getFont(ctx, fonts?.get(name(fontName.slice(1))))
          : undefined
      } else if (textShowingOperators.has(operator)) {
        const isMissing = font?.isMissing
        const operand = operands.at(-1)
        if (!font || !isMissing || !operand) continue
        for (const bytes of decodeTextStrings(operand)) {
          for (
            let i = 0;
            i + font.bytesPerCode <= bytes.length;
            i += font.bytesPerCode
          ) {
            const code =
              font.bytesPerCode === 2
                ? (bytes[i] << 8) + bytes[i + 1]
                : bytes[i]
            if (isMissing(code)) {
              missing.set(font.name, (missing.get(font.name) ?? 0) + 1)
            }
          }
        }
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
        const formResources =
          lookupDict(ctx, xObject.dict.get(name('Resources'))) ?? resources
        collectMissingGlyphs(ctx, xObject, formResources, missing, depth + 1)
      }
    }
  }
}

/**
 * 豆腐の文字があるページを返す。なければ空の配列を返す。
 */
export const findMissingGlyphPages = async (
  pdfBytes: Uint8Array,
): Promise<MissingGlyphPage[]> => {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false })
  const ctx: Context = { doc, fonts: new Map() }
  const result: MissingGlyphPage[] = []
  doc.getPages().forEach((page, index) => {
    const missing = new Map<string, number>()
    collectMissingGlyphs(
      ctx,
      page.node.get(name('Contents')),
      page.node.Resources(),
      missing,
    )
    if (missing.size > 0) {
      result.push({
        page: index + 1,
        fonts: [...missing.keys()],
        count: [...missing.values()].reduce((a, b) => a + b, 0),
      })
    }
  })
  return result
}

/** 見つかったページの一覧と、直し方を書いたエラーメッセージを作る */
export const formatMissingGlyphsMessage = (
  pdfPath: string,
  pages: MissingGlyphPage[],
): string =>
  [
    `${pdfPath} に、フォントに字形がなく、豆腐（□）で表示される文字があります。`,
    ...pages.map(
      ({ page, fonts, count }) =>
        `- ${page} ページ（${count} 文字、フォント: ${fonts.join('、')}）`,
    ),
    '',
    'PDF を作った環境に、その文字を表示できるフォントがありません。次を確かめてください。',
    '- Mermaid の図の文字: 図は OS のフォントで描かれます。Linux では book/fonts.conf でテーマの Noto Sans JP を使います。FONTCONFIG_FILE を設定していないか、テーマのフォントのディレクトリが変わっていないかを確かめてください。',
    '- 本文の文字: Noto Sans JP にない文字（絵文字や、まれな漢字・記号など）です。別の文字に置き換えるか、その文字を含むフォントを指定してください。',
  ].join('\n')

const main = async () => {
  const pdfPath =
    process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? defaultPdfPath
  if (!fs.existsSync(pdfPath)) {
    throw new Error(`PDF file "${pdfPath}" does not exist.`)
  }
  const pages = await findMissingGlyphPages(fs.readFileSync(pdfPath))
  if (pages.length === 0) {
    console.log(`${pdfPath}: 豆腐（□）で表示される文字はありませんでした。`)
    return
  }
  const message = formatMissingGlyphsMessage(pdfPath, pages)
  console.error(message)
  // GitHub Actions では、::error:: の行が実行結果の画面にエラーとして表示される。
  // 複数行を 1 つのエラーにするため、改行を %0A にする。
  if (process.env.GITHUB_ACTIONS === 'true') {
    console.log(
      `::error::${message.replaceAll('%', '%25').replaceAll('\n', '%0A')}`,
    )
  }
  process.exitCode = 1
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
