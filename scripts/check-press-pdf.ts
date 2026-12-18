import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  decodePDFRawStream,
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib'

/**
 * 印刷入稿用 PDF を検査するスクリプト
 *
 * `book/output/press.pdf`（引数でパスを指定できる）が、モノクロ（K 版のみ）の
 * PDF/X-1a として印刷入稿に使える状態かを確かめ、問題があれば一覧を出して終了コード 1 で終わる。
 *
 * - PDF 1.4 以下で、PDF/X-1a の識別情報と出力インテントがある
 * - すべてのページに TrimBox と BleedBox があり、塗り足しがある
 * - フォントがすべて埋め込まれている
 * - ページで使われる色が、グレー（DeviceGray）か K のみの CMYK である
 * - 画像がすべてグレーである
 * - 透明効果（ソフトマスク、不透明度、描画モード、透明グループ）がない
 * - リンクなどの注釈がない
 * - `--outlined` を付けたときは、文字がアウトライン化されている（フォントも、文字を描く命令もない）
 *
 * 色はページを描く命令（コンテンツストリーム）と、そこから参照される画像・フォーム・
 * Type3 フォントのグリフを再帰的にたどって調べる。
 */

export type PressPdfIssue = {
  /** 1 始まりのページ番号。文書全体の問題は 0 */
  page: number
  message: string
}

const defaultPdfPath = 'book/output/press.pdf'

const name = (value: string) => PDFName.of(value)

const isGrayColorSpaceName = (value: string) =>
  value === '/DeviceGray' || value === '/G' || value === '/CalGray'

/** オペランドを数値として読む。数値でなければ NaN を返す。 */
const toNumber = (token: string | undefined) =>
  token === undefined ? Number.NaN : Number(token)

/**
 * コンテンツストリームを、オペランドとオペレーターの並びに分解する。
 * 文字列・16 進文字列・配列・辞書は 1 つのオペランドとして扱い、
 * インライン画像（BI ... ID ... EI）は辞書部分だけを残す。
 */
export const tokenizeContentStream = (
  content: Uint8Array,
): Array<{ operator: string; operands: string[] }> => {
  const text = Buffer.from(content).toString('latin1')
  const result: Array<{ operator: string; operands: string[] }> = []
  let operands: string[] = []
  let i = 0
  const isWhite = (c: string) => /[\s\0]/.test(c)
  const isDelimiter = (c: string) => '()<>[]{}/%'.includes(c)

  const readBalanced = (open: string, close: string) => {
    let depth = 0
    const start = i
    while (i < text.length) {
      const c = text[i]
      if (open === '(' && c === '\\') {
        i += 2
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

/** インライン画像の辞書から色空間の名前を取り出す。 */
const inlineImageColorSpace = (dict: string) => {
  const match = /\/(?:CS|ColorSpace)\s*(\/[^\s/[\]<>()]+|\[[^\]]*\])/.exec(dict)
  if (match) return match[1]
  return /\/(?:IM|ImageMask)\s+true/.test(dict) ? 'ImageMask' : undefined
}

export type CheckPressPdfOptions = {
  /** 文字がアウトライン化されている（フォントを使っていない）ことも確かめる */
  outlined?: boolean
}

type Context = {
  doc: PDFDocument
  page: number
  issues: PressPdfIssue[]
  visited: Set<string>
  outlined?: boolean
}

const lookup = (ctx: Context, value: PDFObject | undefined) =>
  value instanceof PDFRef ? ctx.doc.context.lookup(value) : value

const lookupDict = (ctx: Context, value: PDFObject | undefined) => {
  const resolved = lookup(ctx, value)
  if (resolved instanceof PDFDict) return resolved
  if (resolved instanceof PDFRawStream) return resolved.dict
  return undefined
}

const report = (ctx: Context, message: string) => {
  if (
    !ctx.issues.some(
      (issue) => issue.page === ctx.page && issue.message === message,
    )
  ) {
    ctx.issues.push({ page: ctx.page, message })
  }
}

/** 色空間がグレーとして扱えるかを判定する。 */
const isGrayColorSpace = (
  ctx: Context,
  value: PDFObject | undefined,
): boolean => {
  const resolved = lookup(ctx, value)
  if (resolved instanceof PDFName) {
    return isGrayColorSpaceName(resolved.toString())
  }
  if (resolved instanceof PDFArray) {
    const family = lookup(ctx, resolved.get(0))?.toString()
    if (family === '/CalGray') return true
    if (family === '/ICCBased') {
      const n = lookupDict(ctx, resolved.get(1))?.get(name('N'))
      return n instanceof PDFNumber && n.asNumber() === 1
    }
    if (family === '/Indexed' || family === '/I') {
      return isGrayColorSpace(ctx, resolved.get(1))
    }
    if (family === '/Separation') {
      // K 版の特色指定（/Black）だけをグレーとして認める。
      return lookup(ctx, resolved.get(1))?.toString() === '/Black'
    }
  }
  return false
}

/** リソースの色空間名（/CS0 など）を解決して、グレーかどうかを判定する。 */
const isGrayColorSpaceResource = (
  ctx: Context,
  resources: PDFDict | undefined,
  resourceName: string,
) => {
  if (isGrayColorSpaceName(resourceName)) return true
  if (resourceName === '/Pattern') return false
  const colorSpaces = lookupDict(ctx, resources?.get(name('ColorSpace')))
  const value = colorSpaces?.get(name(resourceName.slice(1)))
  return value !== undefined && isGrayColorSpace(ctx, value)
}

/** フォームやページの透明グループを検出する。 */
const checkGroup = (ctx: Context, dict: PDFDict) => {
  const group = lookupDict(ctx, dict.get(name('Group')))
  if (lookup(ctx, group?.get(name('S')))?.toString() === '/Transparency') {
    report(ctx, '透明効果（透明グループ）があります')
  }
}

/** グラフィックス状態の透明効果（不透明度、ソフトマスク、描画モード）を検出する。 */
const checkExtGState = (ctx: Context, dict: PDFDict) => {
  for (const key of ['ca', 'CA']) {
    const alpha = lookup(ctx, dict.get(name(key)))
    if (alpha instanceof PDFNumber && alpha.asNumber() < 1) {
      report(ctx, '透明効果（不透明度）があります')
    }
  }
  const softMask = lookup(ctx, dict.get(name('SMask')))
  if (softMask !== undefined && softMask.toString() !== '/None') {
    report(ctx, '透明効果（ソフトマスク）があります')
  }
  const blendMode = lookup(ctx, dict.get(name('BM')))
  const blendModes =
    blendMode instanceof PDFArray
      ? blendMode.asArray().map((mode) => lookup(ctx, mode)?.toString())
      : [blendMode?.toString()]
  if (
    blendMode !== undefined &&
    !blendModes.some((mode) => mode === '/Normal' || mode === '/Compatible')
  ) {
    report(ctx, `透明効果（描画モード ${blendModes.join(' ')}）があります`)
  }
}

const checkImage = (ctx: Context, dict: PDFDict) => {
  if (dict.get(name('SMask')) !== undefined) {
    report(ctx, '透明効果（ソフトマスク付きの画像）があります')
  }
  if (lookup(ctx, dict.get(name('ImageMask'))) === PDFBool.True) return
  const colorSpace = dict.get(name('ColorSpace'))
  if (colorSpace === undefined) {
    // JPX などで色空間が画像データ側にあるときは判定できないので問題として扱う。
    report(ctx, '色空間が指定されていない画像があります')
    return
  }
  if (!isGrayColorSpace(ctx, colorSpace)) {
    report(
      ctx,
      `グレーではない画像があります（${lookup(ctx, colorSpace)?.toString()}）`,
    )
  }
}

const checkFont = (ctx: Context, fontDict: PDFDict) => {
  const subtype = lookup(ctx, fontDict.get(name('Subtype')))?.toString()
  if (subtype === '/Type3') {
    // Type3 のグリフは描画命令なので、色と画像を再帰的に調べる。
    const charProcs = lookupDict(ctx, fontDict.get(name('CharProcs')))
    const resources = lookupDict(ctx, fontDict.get(name('Resources')))
    for (const [, proc] of charProcs?.entries() ?? []) {
      checkContent(ctx, proc, resources)
    }
    return
  }
  const descendant = lookup(ctx, fontDict.get(name('DescendantFonts')))
  const targets =
    descendant instanceof PDFArray
      ? descendant.asArray().map((font) => lookupDict(ctx, font))
      : [fontDict]
  for (const target of targets) {
    const descriptor = lookupDict(ctx, target?.get(name('FontDescriptor')))
    const embedded = ['FontFile', 'FontFile2', 'FontFile3'].some(
      (key) => descriptor?.get(name(key)) !== undefined,
    )
    if (!embedded) {
      const baseFont = lookup(ctx, target?.get(name('BaseFont')))?.toString()
      report(ctx, `埋め込まれていないフォントがあります（${baseFont}）`)
    }
  }
}

const checkContent = (
  ctx: Context,
  stream: PDFObject | undefined,
  resources: PDFDict | undefined,
) => {
  const streams = lookup(ctx, stream)
  const list =
    streams instanceof PDFArray
      ? streams.asArray().map((item) => lookup(ctx, item))
      : [streams]
  for (const item of list) {
    if (!(item instanceof PDFRawStream)) continue
    const content = decodePDFRawStream(item).decode()
    for (const { operator, operands } of tokenizeContentStream(content)) {
      checkOperator(ctx, operator, operands, resources)
    }
  }
}

const checkOperator = (
  ctx: Context,
  operator: string,
  operands: string[],
  resources: PDFDict | undefined,
) => {
  switch (operator) {
    case 'rg':
    case 'RG':
      report(ctx, 'RGB の色指定があります')
      break
    case 'k':
    case 'K': {
      const [c, m, y] = operands.map(toNumber)
      if (c !== 0 || m !== 0 || y !== 0) {
        report(ctx, 'K 以外の版（C・M・Y）を使う色指定があります')
      }
      break
    }
    case 'cs':
    case 'CS': {
      const colorSpace = operands.at(-1) ?? ''
      if (!isGrayColorSpaceResource(ctx, resources, colorSpace)) {
        report(ctx, `グレーではない色空間を使っています（${colorSpace}）`)
      }
      break
    }
    case 'sh':
      report(ctx, 'グラデーション（シェーディング）があります')
      break
    case 'gs': {
      const stateName = operands.at(-1)
      const states = lookupDict(ctx, resources?.get(name('ExtGState')))
      const state = stateName
        ? lookupDict(ctx, states?.get(name(stateName.slice(1))))
        : undefined
      if (state) checkExtGState(ctx, state)
      break
    }
    case 'BI': {
      const colorSpace = inlineImageColorSpace(operands[0] ?? '')
      if (
        colorSpace !== 'ImageMask' &&
        (colorSpace === undefined ||
          !isGrayColorSpaceResource(ctx, resources, colorSpace))
      ) {
        report(ctx, `グレーではないインライン画像があります（${colorSpace}）`)
      }
      break
    }
    case 'Tf': {
      const fontName = operands.at(-2)
      const fonts = lookupDict(ctx, resources?.get(name('Font')))
      const fontRef = fontName ? fonts?.get(name(fontName.slice(1))) : undefined
      const key = `font:${String(fontRef)}`
      const fontDict = lookupDict(ctx, fontRef)
      if (fontDict && !ctx.visited.has(key)) {
        ctx.visited.add(key)
        checkFont(ctx, fontDict)
        if (ctx.outlined) {
          const baseFont = lookup(ctx, fontDict.get(name('BaseFont')))
          report(
            ctx,
            `アウトライン化されていないフォントがあります（${baseFont?.toString()}）`,
          )
        }
      }
      break
    }
    case 'Tj':
    case 'TJ':
    case "'":
    case '"':
      if (ctx.outlined) {
        report(
          ctx,
          'アウトライン化されていない文字（文字を描く命令）があります',
        )
      }
      break
    case 'Do': {
      const xObjectName = operands.at(-1)
      const xObjects = lookupDict(ctx, resources?.get(name('XObject')))
      const ref = xObjectName
        ? xObjects?.get(name(xObjectName.slice(1)))
        : undefined
      const key = `xobject:${String(ref)}`
      if (ctx.visited.has(key)) break
      ctx.visited.add(key)
      const xObject = lookup(ctx, ref)
      if (!(xObject instanceof PDFRawStream)) break
      const subtype = xObject.dict.get(name('Subtype'))?.toString()
      if (subtype === '/Image') {
        checkImage(ctx, xObject.dict)
      } else if (subtype === '/Form') {
        checkGroup(ctx, xObject.dict)
        const formResources =
          lookupDict(ctx, xObject.dict.get(name('Resources'))) ?? resources
        checkContent(ctx, xObject, formResources)
      }
      break
    }
  }
}

const boxOf = (ctx: Context, pageDict: PDFDict, key: string) => {
  const box = lookup(ctx, pageDict.get(name(key)))
  if (!(box instanceof PDFArray)) return undefined
  const [x1, y1, x2, y2] = box
    .asArray()
    .map((value) => (lookup(ctx, value) as PDFNumber).asNumber())
  return {
    left: Math.min(x1, x2),
    bottom: Math.min(y1, y2),
    right: Math.max(x1, x2),
    top: Math.max(y1, y2),
  }
}

const checkBoxes = (ctx: Context, pageDict: PDFDict) => {
  const trim = boxOf(ctx, pageDict, 'TrimBox')
  const bleed = boxOf(ctx, pageDict, 'BleedBox')
  if (!trim || !bleed) {
    report(ctx, 'TrimBox または BleedBox がありません')
    return
  }
  const hasBleed =
    bleed.left < trim.left &&
    bleed.bottom < trim.bottom &&
    bleed.right > trim.right &&
    bleed.top > trim.top
  if (!hasBleed) {
    report(ctx, '塗り足しがありません（BleedBox が TrimBox より大きくない）')
  }
}

/** 印刷物の一部として認められる注釈（トンボとトラッピング） */
const allowedAnnotationSubtypes = ['/PrinterMark', '/TrapNet']

const checkAnnotations = (ctx: Context, pageDict: PDFDict) => {
  const annots = lookup(ctx, pageDict.get(name('Annots')))
  if (!(annots instanceof PDFArray)) return
  for (const annot of annots.asArray()) {
    const subtype = lookupDict(ctx, annot)?.get(name('Subtype'))?.toString()
    if (!allowedAnnotationSubtypes.includes(subtype ?? '')) {
      report(ctx, `リンクなどの注釈があります（${subtype}）`)
    }
  }
}

const textOf = (value: PDFObject | undefined) =>
  value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined

/**
 * 文書全体の PDF/X-1a の条件（バージョン、識別情報、出力インテント、
 * 文書情報、ファイル ID、暗号化）を調べる。
 */
const checkPdfx = (ctx: Context, pdfBytes: Uint8Array) => {
  const version = /^%PDF-(\d+\.\d+)/.exec(
    Buffer.from(pdfBytes.subarray(0, 16)).toString('latin1'),
  )?.[1]
  if (version === undefined || Number(version) > 1.4) {
    report(ctx, `PDF のバージョンが 1.4 より新しいです（${version}）`)
  }
  const info = lookupDict(ctx, ctx.doc.context.trailerInfo.Info)
  const pdfxVersion = textOf(lookup(ctx, info?.get(name('GTS_PDFXVersion'))))
  if (!pdfxVersion?.startsWith('PDF/X-1a')) {
    report(ctx, `PDF/X-1a の識別情報がありません（${pdfxVersion}）`)
  }
  const intents = lookup(ctx, ctx.doc.catalog.get(name('OutputIntents')))
  const hasPdfxIntent =
    intents instanceof PDFArray &&
    intents.asArray().some((intent) => {
      const dict = lookupDict(ctx, intent)
      return (
        dict?.get(name('S'))?.toString() === '/GTS_PDFX' &&
        dict.get(name('DestOutputProfile')) !== undefined
      )
    })
  if (!hasPdfxIntent) {
    report(ctx, 'PDF/X の出力インテント（ICC プロファイル）がありません')
  }
  // PDF/X-1a では、文書情報の Title・CreationDate・ModDate と、
  // True か False の Trapped が必要。
  const requiredTexts = [
    ['Title', 'タイトル'],
    ['CreationDate', '作成日時'],
    ['ModDate', '更新日時'],
  ] as const
  for (const [key, label] of requiredTexts) {
    if (!textOf(lookup(ctx, info?.get(name(key))))) {
      report(ctx, `文書の${label}（${key}）がありません`)
    }
  }
  const trapped = lookup(ctx, info?.get(name('Trapped')))?.toString()
  if (trapped !== '/True' && trapped !== '/False') {
    report(
      ctx,
      `トラッピングの有無（Trapped）が True か False になっていません（${trapped}）`,
    )
  }
  // ファイル ID は必須で、暗号化は禁止されている。
  const { ID: id, Encrypt: encrypt } = ctx.doc.context.trailerInfo
  const fileId = lookup(ctx, id)
  if (!(fileId instanceof PDFArray) || fileId.size() !== 2) {
    report(ctx, 'ファイル ID（ID）がありません')
  }
  if (encrypt !== undefined) {
    report(ctx, 'PDF が暗号化されています')
  }
}

/**
 * PDF を検査し、見つかった問題を返す。問題がなければ空の配列を返す。
 */
export const checkPressPdf = async (
  pdfBytes: Uint8Array,
  { outlined = false }: CheckPressPdfOptions = {},
): Promise<PressPdfIssue[]> => {
  // 暗号化された PDF も読み込み、問題として報告する。
  const doc = await PDFDocument.load(pdfBytes, {
    updateMetadata: false,
    ignoreEncryption: true,
  })
  const issues: PressPdfIssue[] = []
  checkPdfx({ doc, page: 0, issues, visited: new Set() }, pdfBytes)
  doc.getPages().forEach((page, index) => {
    const ctx: Context = {
      doc,
      page: index + 1,
      issues,
      visited: new Set(),
      outlined,
    }
    const resources = page.node.Resources()
    checkBoxes(ctx, page.node)
    checkAnnotations(ctx, page.node)
    checkGroup(ctx, page.node)
    checkContent(ctx, page.node.get(name('Contents')), resources)
  })
  return issues
}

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

/** 画像（単位正方形）を変換行列で置いたときの外接矩形 */
const imageBounds = (ctm: Matrix) => {
  const points = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([x, y]) => [
    x * ctm[0] + y * ctm[2] + ctm[4],
    x * ctm[1] + y * ctm[3] + ctm[5],
  ])
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return {
    left: Math.min(...xs),
    bottom: Math.min(...ys),
    right: Math.max(...xs),
    top: Math.max(...ys),
  }
}

type Box = NonNullable<ReturnType<typeof boxOf>>

const area = (box: Box) =>
  Math.max(0, box.right - box.left) * Math.max(0, box.top - box.bottom)

const intersect = (a: Box, b: Box): Box => ({
  left: Math.max(a.left, b.left),
  bottom: Math.max(a.bottom, b.bottom),
  right: Math.min(a.right, b.right),
  top: Math.min(a.top, b.top),
})

/** 仕上がりの範囲のうち、これ以上を 1 枚の画像が覆っていたら、ページ全体の画像とみなす */
const fullPageImageRatio = 0.9

/** フォームが自分自身を描くような壊れた PDF で、無限に再帰しないための上限 */
const maxFormDepth = 16

/** コンテンツストリームを変換行列をたどりながら読み、置かれた画像の外接矩形を集める。 */
const collectImageBounds = (
  ctx: Context,
  stream: PDFObject | undefined,
  resources: PDFDict | undefined,
  initial: Matrix,
  bounds: Box[],
  depth = 0,
) => {
  const streams = lookup(ctx, stream)
  const list =
    streams instanceof PDFArray
      ? streams.asArray().map((item) => lookup(ctx, item))
      : [streams]
  let ctm = initial
  const stack: Matrix[] = []
  for (const item of list) {
    if (!(item instanceof PDFRawStream)) continue
    const content = decodePDFRawStream(item).decode()
    for (const { operator, operands } of tokenizeContentStream(content)) {
      if (operator === 'q') {
        stack.push(ctm)
      } else if (operator === 'Q') {
        ctm = stack.pop() ?? ctm
      } else if (operator === 'cm') {
        ctm = multiply(operands.slice(-6).map(toNumber) as Matrix, ctm)
      } else if (operator === 'BI') {
        bounds.push(imageBounds(ctm))
      } else if (operator === 'Do') {
        const xObjectName = operands.at(-1)
        const xObjects = lookupDict(ctx, resources?.get(name('XObject')))
        const xObject = lookup(
          ctx,
          xObjectName ? xObjects?.get(name(xObjectName.slice(1))) : undefined,
        )
        if (!(xObject instanceof PDFRawStream)) continue
        const subtype = xObject.dict.get(name('Subtype'))?.toString()
        if (subtype === '/Image') {
          bounds.push(imageBounds(ctm))
        } else if (subtype === '/Form' && depth < maxFormDepth) {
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
          collectImageBounds(
            ctx,
            xObject,
            formResources,
            multiply(formMatrix, ctm),
            bounds,
            depth + 1,
          )
        }
      }
    }
  }
}

/**
 * 仕上がりの範囲のほとんど（9 割以上）を 1 枚の画像が覆っているページの番号（1 始まり）を返す。
 *
 * Ghostscript で作り直したときに、ページが丸ごとラスタライズされていないかを確かめるために使う。
 * 全面に写真を置いたページも当てはまるため、これだけで問題とは判断せず、
 * 作り直す前の PDF と比べて増えたページを問題として扱う。
 */
export const findFullPageImagePages = async (
  pdfBytes: Uint8Array,
): Promise<number[]> => {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false })
  const pages: number[] = []
  doc.getPages().forEach((page, index) => {
    const ctx: Context = {
      doc,
      page: index + 1,
      issues: [],
      visited: new Set(),
    }
    // getTrimBox は、TrimBox がなければ CropBox、MediaBox の順にたどる。
    const { x, y, width, height } = page.getTrimBox()
    const trim: Box = {
      left: Math.min(x, x + width),
      bottom: Math.min(y, y + height),
      right: Math.max(x, x + width),
      top: Math.max(y, y + height),
    }
    if (area(trim) === 0) return
    const bounds: Box[] = []
    collectImageBounds(
      ctx,
      page.node.get(name('Contents')),
      page.node.Resources(),
      identity,
      bounds,
    )
    if (
      bounds.some(
        (bound) =>
          area(intersect(bound, trim)) / area(trim) >= fullPageImageRatio,
      )
    ) {
      pages.push(index + 1)
    }
  })
  return pages
}

const main = async () => {
  const args = process.argv.slice(2)
  const outlined = args.includes('--outlined')
  const pdfPath = args.find((arg) => !arg.startsWith('--')) ?? defaultPdfPath
  if (!fs.existsSync(pdfPath)) {
    throw new Error(`PDF file "${pdfPath}" does not exist.`)
  }
  const issues = await checkPressPdf(fs.readFileSync(pdfPath), { outlined })
  if (issues.length === 0) {
    console.log(`${pdfPath}: 印刷入稿用 PDF の検査に合格しました。`)
    return
  }
  console.error(`${pdfPath}: 印刷入稿用 PDF に問題があります。`)
  for (const issue of issues) {
    const where = issue.page === 0 ? '文書全体' : `${issue.page} ページ`
    console.error(`- ${where}: ${issue.message}`)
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
