import {
  concatTransformationMatrix,
  PDFDocument,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
} from 'pdf-lib'
import {
  defaultMinTextSize,
  findSmallTextPages,
  formatSmallTextMessage,
} from '../check-text-size.ts'

const createDoc = async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  return { doc, font }
}

/** 変換行列で拡大・縮小したうえで、文字を描く */
const drawScaledText = (
  page: PDFPage,
  font: Awaited<ReturnType<typeof createDoc>>['font'],
  size: number,
  scale: number,
) => {
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(scale, 0, 0, scale, 0, 0),
  )
  page.drawText('Mermaid', { x: 10, y: 10, size, font })
  page.pushOperators(popGraphicsState())
}

describe('findSmallTextPages', () => {
  test('しきい値の既定は 4pt', () => {
    expect(defaultMinTextSize).toBe(4)
  })

  test('しきい値以上の文字だけなら、空の配列を返す', async () => {
    const { doc, font } = await createDoc()
    doc.addPage().drawText('body', { x: 10, y: 10, size: 7.5, font })
    expect(await findSmallTextPages(await doc.save())).toEqual([])
  })

  test('しきい値ちょうどの文字は警告しない', async () => {
    const { doc, font } = await createDoc()
    doc.addPage().drawText('edge', { x: 10, y: 10, size: 4, font })
    expect(await findSmallTextPages(await doc.save())).toEqual([])
  })

  test('しきい値より小さい文字があるページと、最小の大きさ・数を返す', async () => {
    const { doc, font } = await createDoc()
    doc.addPage().drawText('ok', { x: 10, y: 10, size: 10, font })
    const page = doc.addPage()
    page.drawText('small', { x: 10, y: 10, size: 3, font })
    page.drawText('smaller', { x: 10, y: 30, size: 2, font })
    page.drawText('ok', { x: 10, y: 50, size: 10, font })
    expect(await findSmallTextPages(await doc.save())).toEqual([
      { page: 2, minSize: 2, count: 2 },
    ])
  })

  test('変換行列（cm）で縮められた文字を、縮めたあとの大きさで判定する', async () => {
    const { doc, font } = await createDoc()
    // 12pt の文字を 0.2 倍にすると 2.4pt になる（縦に長い図を縮めたときと同じ）
    drawScaledText(doc.addPage(), font, 12, 0.2)
    const [result] = await findSmallTextPages(await doc.save())
    expect(result.page).toBe(1)
    expect(result.minSize).toBeCloseTo(2.4)
  })

  test('変換行列で拡大された小さいフォントは警告しない', async () => {
    const { doc, font } = await createDoc()
    drawScaledText(doc.addPage(), font, 2, 4)
    expect(await findSmallTextPages(await doc.save())).toEqual([])
  })

  test('Q で変換行列が戻ったあとの文字は、元の大きさで判定する', async () => {
    const { doc, font } = await createDoc()
    const page = doc.addPage()
    drawScaledText(page, font, 12, 0.2)
    page.drawText('after', { x: 10, y: 50, size: 12, font })
    expect(await findSmallTextPages(await doc.save())).toEqual([
      expect.objectContaining({ page: 1, count: 1 }),
    ])
  })

  test('フォーム XObject の中の文字も、置かれたときの大きさで判定する', async () => {
    const source = await createDoc()
    source.doc
      .addPage([100, 100])
      .drawText('in form', { x: 10, y: 10, size: 10, font: source.font })
    const sourceBytes = await source.doc.save()

    const doc = await PDFDocument.create()
    const [embedded] = await doc.embedPdf(sourceBytes)
    // 10pt の文字を含むページを、0.3 倍のフォームとして置く → 3pt
    doc.addPage().drawPage(embedded, { x: 0, y: 0, xScale: 0.3, yScale: 0.3 })
    const [result] = await findSmallTextPages(await doc.save())
    expect(result.page).toBe(1)
    expect(result.minSize).toBeCloseTo(3)
  })

  test('しきい値を指定できる', async () => {
    const { doc, font } = await createDoc()
    doc.addPage().drawText('text', { x: 10, y: 10, size: 5, font })
    const bytes = await doc.save()
    expect(await findSmallTextPages(bytes, 6)).toEqual([
      { page: 1, minSize: 5, count: 1 },
    ])
    expect(await findSmallTextPages(bytes, 4)).toEqual([])
  })
})

describe('formatSmallTextMessage', () => {
  const message = formatSmallTextMessage('book/output/ebook.pdf', [
    { page: 3, minSize: 2.44, count: 61 },
    { page: 8, minSize: 3.9, count: 2 },
  ])

  test('ページごとに、最小の大きさと数を書く', () => {
    expect(message).toContain('book/output/ebook.pdf に、4pt より小さく')
    expect(message).toContain('- 3 ページ（最小 2.4pt、61 か所）')
    expect(message).toContain('- 8 ページ（最小 3.9pt、2 か所）')
  })

  test('直し方（分割、再構成、一般の画像）を書く', () => {
    expect(message).toContain('図を分割する')
    expect(message).toContain('図を再構成する')
    expect(message).toContain('一般の画像')
  })

  test('しきい値を指定すると、メッセージの値も変わる', () => {
    expect(
      formatSmallTextMessage('a.pdf', [{ page: 1, minSize: 5, count: 1 }], 6),
    ).toContain('6pt より小さく')
  })
})
