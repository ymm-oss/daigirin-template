import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib'

/**
 * PDF からリンクの注釈を取り除くスクリプト
 *
 * PDF/X では、印刷される範囲にリンクの注釈を置けない。
 * Chromium は <a href> ごとにリンクの注釈を書き出すため、
 * 印刷入稿用 PDF（`book/output/press.pdf`。引数でパスを指定できる）から取り除く。
 *
 * Vivliostyle の公式の例のように <a> を <span> に置き換えると、
 * テーマが a 要素に付けている URL の脚注や相互参照の番号（図1 など）が消えるため、
 * HTML は変えずに、できあがった PDF から注釈だけを取り除いている。
 */

const defaultPdfPath = 'book/output/press.pdf'

/**
 * PDF のバイト列からリンクの注釈を取り除き、取り除いた数と新しいバイト列を返す。
 * PDF/X-1a は PDF 1.4 までの機能しか使えないため、オブジェクトストリーム（PDF 1.5）を使わずに保存する。
 * Vivliostyle が書き込んだ文書情報（PDF/X の識別情報を含む）を変えないよう、メタデータは更新しない。
 * pdf-lib は保存時にヘッダーを必ず %PDF-1.7 にする（PDFWriter で固定されている）ため、
 * 保存後に元のヘッダーを書き戻す。どちらも同じ長さなので、相互参照表のオフセットは変わらない。
 */
export const removePdfLinks = async (
  pdfBytes: Uint8Array,
): Promise<{ removed: number; bytes: Uint8Array }> => {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false })
  const header = /^%PDF-\d\.\d/.exec(
    Buffer.from(pdfBytes.subarray(0, 8)).toString('latin1'),
  )?.[0]
  let removed = 0
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (!annots) continue
    const kept = annots.asArray().filter((annot) => {
      const dict = doc.context.lookup(annot)
      const isLink =
        dict instanceof PDFDict &&
        dict.get(PDFName.of('Subtype'))?.toString() === '/Link'
      if (isLink) {
        removed++
        // ページから外した注釈が、参照されないままファイルに残らないようにする。
        if (annot instanceof PDFRef) doc.context.delete(annot)
      }
      return !isLink
    })
    if (kept.length === 0) {
      page.node.delete(PDFName.of('Annots'))
    } else {
      page.node.set(PDFName.of('Annots'), doc.context.obj(kept))
    }
  }
  if (removed === 0) return { removed, bytes: pdfBytes }
  const bytes = await doc.save({ useObjectStreams: false })
  if (header) bytes.set(Buffer.from(header, 'latin1'), 0)
  return { removed, bytes }
}

const main = async () => {
  const pdfPath = process.argv[2] ?? defaultPdfPath
  if (!fs.existsSync(pdfPath)) {
    throw new Error(`PDF file "${pdfPath}" does not exist.`)
  }
  const { removed, bytes } = await removePdfLinks(fs.readFileSync(pdfPath))
  if (removed > 0) fs.writeFileSync(pdfPath, bytes)
  console.log(`${pdfPath}: リンクの注釈を ${removed} 個取り除きました。`)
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
