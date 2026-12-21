import {
  PDFDocument,
  type PDFDocument as PDFDocumentType,
  PDFHexString,
  PDFName,
  PDFOperator,
  type PDFPage,
  type PDFRef,
  StandardFonts,
} from 'pdf-lib'
import {
  decodeTextStrings,
  findMissingGlyphPages,
  formatMissingGlyphsMessage,
} from '../check-missing-glyphs.ts'

/**
 * Chrome が書き出すのと同じ形の Type0 フォント（Identity-H）を作る。
 * cidToGidMap に配列を渡すと、CIDToGIDMap をストリームにする（CID ごとの 2 バイトのグリフ番号）。
 */
const addType0Font = (
  doc: PDFDocumentType,
  baseFont: string,
  cidToGidMap?: number[],
): PDFRef => {
  const map = cidToGidMap
    ? doc.context.register(
        doc.context.stream(
          Uint8Array.from(cidToGidMap.flatMap((gid) => [gid >> 8, gid & 0xff])),
        ),
      )
    : PDFName.of('Identity')
  const cidFont = doc.context.register(
    doc.context.obj({
      Type: 'Font',
      Subtype: 'CIDFontType2',
      BaseFont: baseFont,
      CIDToGIDMap: map,
    }),
  )
  return doc.context.register(
    doc.context.obj({
      Type: 'Font',
      Subtype: 'Type0',
      BaseFont: baseFont,
      Encoding: 'Identity-H',
      DescendantFonts: [cidFont],
    }),
  )
}

/** ページに、フォントを使って 2 バイトのコードの文字列を描く */
const showCodes = (
  page: PDFPage,
  fontName: string,
  font: PDFRef,
  codes: number[],
  operator: 'Tj' | 'TJ' = 'Tj',
) => {
  page.node.setFontDictionary(PDFName.of(fontName), font)
  const hex = PDFHexString.of(
    codes.map((code) => code.toString(16).padStart(4, '0')).join(''),
  )
  const operand =
    operator === 'TJ' ? page.doc.context.obj([hex, 120, hex]) : hex
  page.pushOperators(
    PDFOperator.of('BT' as never),
    PDFOperator.of('Tf' as never, [
      PDFName.of(fontName),
      page.doc.context.obj(10),
    ]),
    PDFOperator.of(operator as never, [operand]),
    PDFOperator.of('ET' as never),
  )
}

describe('decodeTextStrings', () => {
  test('16 進文字列とリテラル文字列のバイト列を取り出す', () => {
    expect(decodeTextStrings('<00010002>').map((b) => [...b])).toEqual([
      [0, 1, 0, 2],
    ])
    expect(decodeTextStrings('(A\\)\\101\\n)').map((b) => [...b])).toEqual([
      [0x41, 0x29, 0x41, 0x0a],
    ])
  })

  test('TJ の配列の中の文字列を、すべて取り出す', () => {
    expect(
      decodeTextStrings('[<0001> -120 (B) 30 <00 0>]').map((b) => [...b]),
    ).toEqual([[0, 1], [0x42], [0, 0]])
  })
})

describe('findMissingGlyphPages', () => {
  test('字形のある文字だけなら、空の配列を返す', async () => {
    const doc = await PDFDocument.create()
    showCodes(
      doc.addPage(),
      'F1',
      addType0Font(doc, 'AAAAAA+NotoSansJP-Regular'),
      [1, 2, 3],
    )
    expect(await findMissingGlyphPages(await doc.save())).toEqual([])
  })

  test('Type0 フォントのグリフ 0（.notdef）を豆腐として数え、ページとフォントを返す', async () => {
    const doc = await PDFDocument.create()
    const noto = addType0Font(doc, 'AAAAAA+NotoSansJP-Regular')
    const liberation = addType0Font(doc, 'BAAAAA+LiberationSans')
    showCodes(doc.addPage(), 'F1', noto, [1, 2])
    const page = doc.addPage()
    showCodes(page, 'F1', noto, [5])
    showCodes(page, 'F2', liberation, [0, 0, 7], 'TJ')
    expect(await findMissingGlyphPages(await doc.save())).toEqual([
      { page: 2, fonts: ['LiberationSans'], count: 4 },
    ])
  })

  test('CIDToGIDMap がストリームのときは、CID から引いたグリフ番号で判定する', async () => {
    const doc = await PDFDocument.create()
    // CID 0→GID 0、CID 1→GID 10、CID 2→GID 0（字形がない）
    const font = addType0Font(doc, 'AAAAAA+Font', [0, 10, 0])
    showCodes(doc.addPage(), 'F1', font, [1, 1, 2, 9])
    expect(await findMissingGlyphPages(await doc.save())).toEqual([
      // CID 2 はグリフ 0、CID 9 は対応表の外
      { page: 1, fonts: ['Font'], count: 2 },
    ])
  })

  test('名前に NotDef を含むフォント（Docker の豆腐用のフォント）で描いた文字は、すべて豆腐とみなす', async () => {
    const doc = await PDFDocument.create()
    showCodes(
      doc.addPage(),
      'F1',
      addType0Font(doc, 'CAAAAA+AdobeNotDef-Regular'),
      [3, 4],
    )
    expect(await findMissingGlyphPages(await doc.save())).toEqual([
      // 2 バイトの文字 2 つを、1 バイトずつ数える（豆腐があることがわかればよい）
      { page: 1, fonts: ['AdobeNotDef-Regular'], count: 4 },
    ])
  })

  test('Type0 でないフォントは、コードと字形の対応がわからないため判定しない', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    // 1 バイトのコード 0 を描いても、Type0 でないので豆腐とはみなさない
    showCodes(doc.addPage(), 'F1', font.ref, [0, 0x4142])
    expect(await findMissingGlyphPages(await doc.save())).toEqual([])
  })

  test('フォーム XObject（SVG の図など）の中の豆腐も見つける', async () => {
    const doc = await PDFDocument.create()
    const font = addType0Font(doc, 'BAAAAA+LiberationSans')
    const form = doc.context.register(
      doc.context.stream('BT /F1 10 Tf <00000001> Tj ET', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 100, 100],
        Resources: { Font: { F1: font } },
      }),
    )
    const page = doc.addPage()
    page.node.setXObject(PDFName.of('X1'), form)
    page.pushOperators(PDFOperator.of('Do' as never, [PDFName.of('X1')]))
    expect(await findMissingGlyphPages(await doc.save())).toEqual([
      { page: 1, fonts: ['LiberationSans'], count: 1 },
    ])
  })

  test('q と Q で、使うフォントが保存・復元される', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage()
    page.node.setFontDictionary(
      PDFName.of('F1'),
      addType0Font(doc, 'AAAAAA+NotoSansJP-Regular'),
    )
    page.node.setFontDictionary(
      PDFName.of('F2'),
      addType0Font(doc, 'BAAAAA+LiberationSans'),
    )
    page.pushOperators(
      PDFOperator.of('BT' as never),
      PDFOperator.of('Tf' as never, [PDFName.of('F1'), doc.context.obj(10)]),
      PDFOperator.of('q' as never),
      PDFOperator.of('Tf' as never, [PDFName.of('F2'), doc.context.obj(10)]),
      PDFOperator.of('Q' as never),
      // Q で F1 に戻るため、グリフ 0 でも F1 として数える
      PDFOperator.of('Tj' as never, [PDFHexString.of('0000')]),
      PDFOperator.of('ET' as never),
    )
    expect(await findMissingGlyphPages(await doc.save())).toEqual([
      { page: 1, fonts: ['NotoSansJP-Regular'], count: 1 },
    ])
  })
})

describe('formatMissingGlyphsMessage', () => {
  test('ページ・文字数・フォントと、直し方を書く', () => {
    const message = formatMissingGlyphsMessage('ebook.pdf', [
      { page: 9, fonts: ['LiberationSans'], count: 29 },
    ])
    expect(message).toContain(
      'ebook.pdf に、フォントに字形がなく、豆腐（□）で表示される文字があります。',
    )
    expect(message).toContain('- 9 ページ（29 文字、フォント: LiberationSans）')
    expect(message).toContain('book/fonts.conf')
  })
})
