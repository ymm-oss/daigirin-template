import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'

/**
 * 本文 PDF に表紙画像を挿入するスクリプト
 *
 * 本文 PDF の `book/output/ebook.pdf` と表紙画像の `book/cover/cover.png` が存在する時、
 * 表紙画像を挿入した PDF `book/output/ebook_covered.pdf` を生成します。
 *
 * 表紙画像は本文と製作タイミングが異なる、手動で挿入したい場合も想定できるので、任意機能です。
 * そのため、表紙画像がないときは、何もせずに正常に終わります。
 * 表紙画像があるのに結合できないとき（画像が壊れている、本文 PDF がないなど）は、
 * 表紙のない PDF に気付かず配布しないよう、終了コード 1 で終わります。
 */

// 本文 PDF のパス（入力）
const defaultPdfPath = 'book/output/ebook.pdf'

// 表紙画像 のパス（入力）
const defaultImagePath = 'book/cover/cover.png'

// 表紙画像を挿入した後の PDF のパス（出力）
const defaultOutputPath = 'book/output/ebook_covered.pdf'

// A5 のサイズ
const pageWidth = 419.53
const pageHeight = 595.25

/** 画像を埋め込む (PNG/JPEGを自動判別) */
const embedImage = (pdfDoc: PDFDocument, imagePath: string) => {
  const imageBytes = fs.readFileSync(imagePath)
  if (imagePath.endsWith('.png')) return pdfDoc.embedPng(imageBytes)
  if (imagePath.endsWith('.jpg') || imagePath.endsWith('.jpeg')) {
    return pdfDoc.embedJpg(imageBytes)
  }
  throw new Error('Unsupported image format. Use PNG or JPG.')
}

/**
 * PDF に表紙画像を挿入する
 * @returns 挿入したかどうか。表紙画像がないときは、何もせずに false を返す
 */
export const insertCoverImage = async (
  pdfPath = defaultPdfPath,
  imagePath = defaultImagePath,
  outputPath = defaultOutputPath,
): Promise<boolean> => {
  if (!fs.existsSync(imagePath)) {
    return false
  }
  if (!fs.existsSync(pdfPath)) {
    throw new Error(
      `PDF file "${pdfPath}" does not exist. 先に yarn build を実行してください。`,
    )
  }

  const pdfDoc = await PDFDocument.load(fs.readFileSync(pdfPath))
  const embeddedImage = await embedImage(pdfDoc, imagePath)

  // 新しいページを最初のページに作成する (ページサイズを指定)
  const newPage = pdfDoc.insertPage(0, [pageWidth, pageHeight])

  // 画像をページ全体にスケーリングして描画する
  newPage.drawImage(embeddedImage, {
    x: 0,
    y: 0,
    width: pageWidth,
    height: pageHeight,
  })

  fs.writeFileSync(outputPath, await pdfDoc.save())
  return true
}

const main = async () => {
  if (await insertCoverImage()) {
    console.log(`${defaultOutputPath}: 表紙画像を結合しました。`)
  } else {
    console.log(
      `表紙画像（${defaultImagePath}）がないため、結合しませんでした。`,
    )
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(
      `Error: 表紙画像を結合できませんでした。${error instanceof Error ? error.message : String(error)}`,
    )
    process.exitCode = 1
  })
}
