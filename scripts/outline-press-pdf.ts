import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFObject,
  PDFObjectCopier,
} from 'pdf-lib'
import { findFullPageImagePages } from './check-press-pdf.ts'

/**
 * 印刷入稿用 PDF の文字をアウトライン化するスクリプト
 *
 * `yarn build:press` で作った `book/output/press.pdf` を Ghostscript（pdfwrite）で作り直し、
 * 文字をすべて図形（パス）にした `book/output/press-outline.pdf` を作る。
 * 入力と出力のパスは引数で指定できる（`node scripts/outline-press-pdf.ts <入力> <出力>`）。
 *
 * Ghostscript で作り直すと PDF/X-1a のラベル（識別情報と出力インテント）が失われるため、
 * 元の PDF に Vivliostyle が付けたラベルを pdf-lib で書き戻す。
 * Ghostscript の -dPDFX と PDFX_def.ps でも付けられるが、ICC プロファイルのパスを
 * PostScript に書き、ファイルの読み込みを許可する必要がある。元の PDF から写せば、
 * book/vivliostyle.config.press.js の pdfx の設定（出力インテントの差し替えを含む）がそのまま残る。
 */

const defaultInputPath = 'book/output/press.pdf'
const defaultOutputPath = 'book/output/press-outline.pdf'

/** 文書情報のうち、PDF/X のラベルとして元の PDF から写す項目 */
const pdfxInfoKeys = ['GTS_PDFXVersion', 'GTS_PDFXConformance', 'Trapped']

/**
 * PDF/X-1a で必須の文書情報のうち、Ghostscript がふつうは元の PDF から引き継ぐ項目。
 * 引き継がれなかったときだけ、元の PDF から写す。
 */
const requiredInfoKeys = ['Title', 'CreationDate', 'ModDate']

/**
 * Ghostscript に渡す引数を返す。
 *
 * - -dNoOutputFonts: フォントを使わず、文字を図形として書き出す。
 * - -dCompatibilityLevel=1.4: PDF/X-1a は PDF 1.4 までの機能しか使えない。
 * - -sColorConversionStrategy=Gray と -sProcessColorModel=DeviceGray: Vivliostyle が
 *   K 版のグレーにした色を、作り直したあともグレーのままにする。
 * - -dAutoRotatePages=/None: 縦書きなどの文字の向きから、ページが回転されないようにする。
 * - 画像の縮小と JPEG への再圧縮をやめ、可逆の Flate で保存する。-dPDFSETTINGS=/prepress は
 *   画像を縮小するため使わない。
 */
export const ghostscriptArgs = (inputPath: string, outputPath: string) => [
  '-dSAFER',
  '-dBATCH',
  '-dNOPAUSE',
  '-dQUIET',
  '-sDEVICE=pdfwrite',
  '-dNoOutputFonts',
  '-dCompatibilityLevel=1.4',
  '-sColorConversionStrategy=Gray',
  '-sProcessColorModel=DeviceGray',
  '-dAutoRotatePages=/None',
  '-dDownsampleMonoImages=false',
  '-dDownsampleGrayImages=false',
  '-dDownsampleColorImages=false',
  '-dAutoFilterGrayImages=false',
  '-dGrayImageFilter=/FlateEncode',
  '-dAutoFilterColorImages=false',
  '-dColorImageFilter=/FlateEncode',
  `-sOutputFile=${outputPath}`,
  inputPath,
]

/** Ghostscript のコマンド名。環境変数 GS で差し替えられる（Windows の gswin64c など）。 */
const ghostscriptCommand = () => process.env.GS || 'gs'

/** Ghostscript で文字をアウトライン化した PDF を作る。 */
export const runGhostscript = (
  inputPath: string,
  outputPath: string,
  command = ghostscriptCommand(),
) => {
  const result = spawnSync(command, ghostscriptArgs(inputPath, outputPath), {
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  if (result.error) {
    if ((result.error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(
        `Ghostscript（${command}）が見つかりません。macOS では brew install ghostscript、Ubuntu では sudo apt-get install ghostscript でインストールするか、make pdf_press_outline（Docker）を使ってください。`,
      )
    }
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(
      `Ghostscript が失敗しました（終了コード ${result.status}）。`,
    )
  }
}

const headerOf = (pdfBytes: Uint8Array) =>
  /^%PDF-\d\.\d/.exec(
    Buffer.from(pdfBytes.subarray(0, 8)).toString('latin1'),
  )?.[0]

const infoOf = (doc: PDFDocument) => {
  const info = doc.context.lookup(doc.context.trailerInfo.Info)
  return info instanceof PDFDict ? info : undefined
}

/**
 * Ghostscript で作り直した PDF に、元の PDF の PDF/X のラベルを書き戻す。
 *
 * - 文書情報の GTS_PDFXVersion・GTS_PDFXConformance・Trapped
 * - 文書情報の Title・CreationDate・ModDate（Ghostscript が付けなかったときだけ）
 * - カタログの OutputIntents（ICC プロファイルを含む）
 * - トレーラーの ID（Ghostscript が付けなかったときだけ）
 *
 * Ghostscript が付ける XMP メタデータには PDF/X の識別情報がなく、文書情報と食い違うため取り除く。
 * Vivliostyle が作る印刷入稿用 PDF にも XMP メタデータはない。
 * 保存のしかたは scripts/remove-pdf-links.ts と同じで、オブジェクトストリームを使わず、
 * pdf-lib が %PDF-1.7 にするヘッダーを Ghostscript が書いたものに戻す。
 */
export const restorePdfxLabel = async (
  sourceBytes: Uint8Array,
  outlinedBytes: Uint8Array,
): Promise<Uint8Array> => {
  const source = await PDFDocument.load(sourceBytes, { updateMetadata: false })
  const outlined = await PDFDocument.load(outlinedBytes, {
    updateMetadata: false,
  })
  const sourceInfo = infoOf(source)
  const intents = source.catalog.get(PDFName.of('OutputIntents'))
  if (sourceInfo?.get(PDFName.of('GTS_PDFXVersion')) === undefined) {
    throw new Error(
      '元の PDF に PDF/X の識別情報がありません。yarn build:press で作った PDF を指定してください。',
    )
  }
  if (intents === undefined) {
    throw new Error('元の PDF に PDF/X の出力インテントがありません。')
  }
  const copier = PDFObjectCopier.for(source.context, outlined.context)
  const copy = (value: PDFObject) => copier.copy(value)

  let info = infoOf(outlined)
  if (!info) {
    info = outlined.context.obj({})
    outlined.context.trailerInfo.Info = outlined.context.register(info)
  }
  for (const key of pdfxInfoKeys) {
    const value = sourceInfo.get(PDFName.of(key))
    if (value !== undefined) info.set(PDFName.of(key), copy(value))
  }
  for (const key of requiredInfoKeys) {
    const value = sourceInfo.get(PDFName.of(key))
    if (info.get(PDFName.of(key)) === undefined && value !== undefined) {
      info.set(PDFName.of(key), copy(value))
    }
  }
  outlined.catalog.set(PDFName.of('OutputIntents'), copy(intents))
  outlined.catalog.delete(PDFName.of('Metadata'))
  if (
    outlined.context.trailerInfo.ID === undefined &&
    source.context.trailerInfo.ID !== undefined
  ) {
    outlined.context.trailerInfo.ID = copy(source.context.trailerInfo.ID)
  }

  const bytes = await outlined.save({ useObjectStreams: false })
  const header = headerOf(outlinedBytes)
  if (header) bytes.set(Buffer.from(header, 'latin1'), 0)
  return bytes
}

/**
 * 作り直した PDF で、新たにページ全体が 1 枚の画像になったページの番号を返す。
 * Ghostscript が文字や図形をラスタライズしていないかを確かめるために使う。
 */
export const findRasterizedPages = async (
  sourceBytes: Uint8Array,
  outlinedBytes: Uint8Array,
): Promise<number[]> => {
  const before = new Set(await findFullPageImagePages(sourceBytes))
  const after = await findFullPageImagePages(outlinedBytes)
  return after.filter((page) => !before.has(page))
}

/** 入力の PDF から、文字をアウトライン化した PDF/X-1a を作る。 */
export const outlinePressPdf = async (
  inputPath: string,
  outputPath: string,
  ghostscript: (input: string, output: string) => void = runGhostscript,
) => {
  if (!fs.existsSync(inputPath)) {
    throw new Error(
      `PDF file "${inputPath}" does not exist. 先に yarn build:press を実行してください。`,
    )
  }
  if (path.resolve(inputPath) === path.resolve(outputPath)) {
    throw new Error('入力と出力に同じパスは指定できません。')
  }
  const sourceBytes = fs.readFileSync(inputPath)
  // Ghostscript の出力は、ラベルを付け直す前の一時ファイルとして OS の一時ディレクトリに書く。
  // 出力先の隣に書かないのは、Ubuntu 26.04 の Ghostscript が、ホームディレクトリの下
  // （GitHub Actions の作業ディレクトリ /home/runner/work を含む）にファイルを作れなかったため。
  const temporaryDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'outline-press-pdf-'),
  )
  const temporaryPath = path.join(temporaryDir, 'outlined.pdf')
  try {
    ghostscript(inputPath, temporaryPath)
    const outlinedBytes = fs.readFileSync(temporaryPath)
    const rasterized = await findRasterizedPages(sourceBytes, outlinedBytes)
    if (rasterized.length > 0) {
      throw new Error(
        `Ghostscript がページ全体を画像にしました（${rasterized.join(', ')} ページ）。`,
      )
    }
    fs.writeFileSync(
      outputPath,
      await restorePdfxLabel(sourceBytes, outlinedBytes),
    )
  } finally {
    fs.rmSync(temporaryDir, { recursive: true, force: true })
  }
}

const main = async () => {
  const inputPath = process.argv[2] ?? defaultInputPath
  const outputPath = process.argv[3] ?? defaultOutputPath
  await outlinePressPdf(inputPath, outputPath)
  console.log(`${outputPath}: 文字をアウトライン化した PDF を作りました。`)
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
