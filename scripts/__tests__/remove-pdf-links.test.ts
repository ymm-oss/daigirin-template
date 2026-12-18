import { PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { removePdfLinks } from '../remove-pdf-links.ts'

/** 指定した種類の注釈を持つ 1 ページの PDF を、PDF 1.4 のヘッダーで作る。 */
const createPdf = async (subtypes: string[]) => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const info = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict)
  info.set(PDFName.of('GTS_PDFXVersion'), PDFString.of('PDF/X-1a:2003'))
  if (subtypes.length > 0) {
    const annots = subtypes.map((subtype) =>
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: subtype,
          Rect: [0, 0, 10, 10],
        }),
      ),
    )
    page.node.set(PDFName.of('Annots'), doc.context.obj(annots))
  }
  const bytes = await doc.save({ useObjectStreams: false })
  bytes.set(Buffer.from('%PDF-1.4', 'latin1'), 0)
  return bytes
}

const annotSubtypesOf = async (pdf: Uint8Array) => {
  const doc = await PDFDocument.load(pdf)
  const annots = doc.getPage(0).node.Annots()
  return (annots?.asArray() ?? []).map((annot) =>
    doc.context.lookup(annot, PDFDict).get(PDFName.of('Subtype'))?.toString(),
  )
}

describe('removePdfLinks', () => {
  it('リンクの注釈を取り除き、ほかの注釈は残す', async () => {
    const { removed, bytes } = await removePdfLinks(
      await createPdf(['Link', 'PrinterMark', 'Link']),
    )
    expect(removed).toBe(2)
    expect(await annotSubtypesOf(bytes)).toEqual(['/PrinterMark'])
  })

  it('注釈がリンクだけなら Annots を消す', async () => {
    const { bytes } = await removePdfLinks(await createPdf(['Link']))
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPage(0).node.Annots()).toBeUndefined()
  })

  it('取り除いた注釈のオブジェクトをファイルに残さない', async () => {
    const { bytes } = await removePdfLinks(await createPdf(['Link']))
    expect(Buffer.from(bytes).toString('latin1')).not.toContain('/Link')
  })

  it('PDF のバージョンと PDF/X の識別情報を変えない', async () => {
    const { bytes } = await removePdfLinks(await createPdf(['Link']))
    expect(Buffer.from(bytes.subarray(0, 8)).toString('latin1')).toBe(
      '%PDF-1.4',
    )
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    const info = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict)
    expect(
      info.lookup(PDFName.of('GTS_PDFXVersion'), PDFString).decodeText(),
    ).toBe('PDF/X-1a:2003')
    expect(info.get(PDFName.of('Producer'))?.toString()).not.toContain(
      'pdf-lib',
    )
  })

  it('オブジェクトストリーム（PDF 1.5 の機能）を使わずに保存する', async () => {
    const { bytes } = await removePdfLinks(await createPdf(['Link']))
    expect(Buffer.from(bytes).toString('latin1')).not.toContain('/ObjStm')
  })

  it('リンクがなければ元のバイト列をそのまま返す', async () => {
    const pdf = await createPdf([])
    const { removed, bytes } = await removePdfLinks(pdf)
    expect(removed).toBe(0)
    expect(bytes).toBe(pdf)
  })
})
