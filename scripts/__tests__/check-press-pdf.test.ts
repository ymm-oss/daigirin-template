import {
  cmyk,
  concatTransformationMatrix,
  grayscale,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFOperator,
  type PDFPage,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
} from 'pdf-lib'
import {
  checkPressPdf,
  findFullPageImagePages,
  tokenizeContentStream,
} from '../check-press-pdf.ts'

/** 塗り足しのあるページを追加する。 */
const addPage = (doc: PDFDocument, { bleed = true } = {}) => {
  const page = doc.addPage([200, 200])
  page.setTrimBox(10, 10, 180, 180)
  if (bleed) page.setBleedBox(5, 5, 190, 190)
  else page.setBleedBox(10, 10, 180, 180)
  return page
}

/**
 * PDF/X-1a の識別情報と出力インテント、文書情報、ファイル ID を付けて保存する。
 * pdf-lib はヘッダーを %PDF-1.7 にするため、指定したバージョンに書き換える。
 * 作成日時と更新日時は pdf-lib が付ける。
 */
const savePdfx = async (
  doc: PDFDocument,
  {
    label = true,
    info = true,
    version = '1.4',
  }: { label?: boolean; info?: boolean; version?: string } = {},
) => {
  if (info) {
    doc.setTitle('テスト')
    const infoDict = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict)
    infoDict.set(PDFName.of('Trapped'), PDFName.of('False'))
    const id = PDFHexString.of('0123456789abcdef')
    doc.context.trailerInfo.ID = doc.context.obj([id, id])
  }
  if (label) {
    const info = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict)
    info.set(PDFName.of('GTS_PDFXVersion'), PDFString.of('PDF/X-1a:2003'))
    const profile = doc.context.register(doc.context.stream('dummy', { N: 4 }))
    const intent = doc.context.obj({
      Type: 'OutputIntent',
      S: 'GTS_PDFX',
      OutputConditionIdentifier: PDFString.of('Japan Color 2001 Coated'),
      DestOutputProfile: profile,
    })
    doc.catalog.set(PDFName.of('OutputIntents'), doc.context.obj([intent]))
  }
  const bytes = await doc.save({ useObjectStreams: false })
  bytes.set(Buffer.from(`%PDF-${version}`, 'latin1'), 0)
  return bytes
}

/** 塗り足しのある 1 ページの PDF/X-1a を作り、ページに描く処理を渡す。 */
const createPdf = async (
  draw: (page: PDFPage, doc: PDFDocument) => void | Promise<void>,
  {
    bleed = true,
    label = true,
    version = '1.4',
  }: { bleed?: boolean; label?: boolean; version?: string } = {},
) => {
  const doc = await PDFDocument.create()
  const page = addPage(doc, { bleed })
  await draw(page, doc)
  return savePdfx(doc, { label, version })
}

/** 1x1 の画像 XObject をページに置く。 */
const drawImage = (
  page: PDFPage,
  doc: PDFDocument,
  colorSpace: string,
  components: number,
  { softMask = false }: { softMask?: boolean } = {},
) => {
  const image = doc.context.stream(new Uint8Array(components).fill(128), {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 1,
    Height: 1,
    ColorSpace: colorSpace,
    BitsPerComponent: 8,
    ...(softMask
      ? {
          SMask: doc.context.register(
            doc.context.stream(new Uint8Array([128]), {
              Type: 'XObject',
              Subtype: 'Image',
              Width: 1,
              Height: 1,
              ColorSpace: 'DeviceGray',
              BitsPerComponent: 8,
            }),
          ),
        }
      : {}),
  })
  const ref = doc.context.register(image)
  const imageName = page.node.newXObject('Im', ref)
  page.pushOperators(
    pushGraphicsState(),
    PDFOperator.of('Do' as never, [imageName]),
    popGraphicsState(),
  )
}

const messagesOf = async (pdf: Uint8Array) =>
  (await checkPressPdf(pdf)).map((issue) => issue.message)

describe('checkPressPdf', () => {
  it('グレーだけで描かれ、塗り足しのある PDF は問題なし', async () => {
    const pdf = await createPdf((page, doc) => {
      page.drawRectangle({
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        color: grayscale(0.5),
      })
      drawImage(page, doc, 'DeviceGray', 1)
    })
    expect(await checkPressPdf(pdf)).toEqual([])
  })

  it('K だけの CMYK は問題なし', async () => {
    const pdf = await createPdf((page) => {
      page.drawRectangle({
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        color: cmyk(0, 0, 0, 1),
      })
    })
    expect(await checkPressPdf(pdf)).toEqual([])
  })

  it('RGB の色指定を検出する', async () => {
    const pdf = await createPdf((page) => {
      page.drawRectangle({
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        color: rgb(0, 0, 0),
      })
    })
    expect(await messagesOf(pdf)).toEqual(['RGB の色指定があります'])
  })

  it('K 以外の版を使う CMYK を検出する', async () => {
    const pdf = await createPdf((page) => {
      page.drawRectangle({
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        color: cmyk(1, 0, 0, 0),
      })
    })
    expect(await messagesOf(pdf)).toEqual([
      'K 以外の版（C・M・Y）を使う色指定があります',
    ])
  })

  it('RGB の画像を検出する', async () => {
    const pdf = await createPdf((page, doc) => {
      drawImage(page, doc, 'DeviceRGB', 3)
    })
    expect(await messagesOf(pdf)).toEqual([
      'グレーではない画像があります（/DeviceRGB）',
    ])
  })

  it('フォームの中の RGB の色指定も検出する', async () => {
    const pdf = await createPdf((page, doc) => {
      const form = doc.context.stream('1 0 0 rg 0 0 10 10 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 10, 10],
      })
      const formName = page.node.newXObject('Fm', doc.context.register(form))
      page.pushOperators(PDFOperator.of('Do' as never, [formName]))
    })
    expect(await messagesOf(pdf)).toEqual(['RGB の色指定があります'])
  })

  it('グラデーション（シェーディング）を検出する', async () => {
    const pdf = await createPdf((page) => {
      page.pushOperators(PDFOperator.of('sh' as never, [PDFName.of('Sh0')]))
    })
    expect(await messagesOf(pdf)).toEqual([
      'グラデーション（シェーディング）があります',
    ])
  })

  it('埋め込まれていないフォントを検出する', async () => {
    const pdf = await createPdf(async (page, doc) => {
      const font = await doc.embedFont(StandardFonts.Helvetica)
      page.drawText('A', { x: 20, y: 20, font, color: grayscale(0) })
    })
    expect(await messagesOf(pdf)).toEqual([
      '埋め込まれていないフォントがあります（/Helvetica）',
    ])
  })

  it('塗り足しがないページを検出する', async () => {
    const pdf = await createPdf(() => {}, { bleed: false })
    expect(await messagesOf(pdf)).toEqual([
      '塗り足しがありません（BleedBox が TrimBox より大きくない）',
    ])
  })

  it('問題のあるページ番号を返す', async () => {
    const doc = await PDFDocument.create()
    for (const color of [grayscale(0), rgb(1, 0, 0)]) {
      addPage(doc).drawRectangle({ x: 20, y: 20, width: 50, height: 50, color })
    }
    expect(await checkPressPdf(await savePdfx(doc))).toEqual([
      { page: 2, message: 'RGB の色指定があります' },
    ])
  })

  it('PDF/X-1a の識別情報と出力インテントがないことを、文書全体の問題として検出する', async () => {
    const pdf = await createPdf(() => {}, { label: false })
    expect(await checkPressPdf(pdf)).toEqual([
      { page: 0, message: 'PDF/X-1a の識別情報がありません（undefined）' },
      {
        page: 0,
        message: 'PDF/X の出力インテント（ICC プロファイル）がありません',
      },
    ])
  })

  it('文書情報とファイル ID がないことを、文書全体の問題として検出する', async () => {
    const doc = await PDFDocument.create()
    addPage(doc)
    expect(await checkPressPdf(await savePdfx(doc, { info: false }))).toEqual([
      { page: 0, message: '文書のタイトル（Title）がありません' },
      {
        page: 0,
        message:
          'トラッピングの有無（Trapped）が True か False になっていません（undefined）',
      },
      { page: 0, message: 'ファイル ID（ID）がありません' },
    ])
  })

  it('作成日時と更新日時がないこと、Trapped が Unknown であることを検出する', async () => {
    const doc = await PDFDocument.create()
    addPage(doc)
    const bytes = await savePdfx(doc)
    const saved = await PDFDocument.load(bytes, { updateMetadata: false })
    const info = saved.context.lookup(saved.context.trailerInfo.Info, PDFDict)
    info.delete(PDFName.of('CreationDate'))
    info.delete(PDFName.of('ModDate'))
    info.set(PDFName.of('Trapped'), PDFName.of('Unknown'))
    expect(await messagesOf(await savePdfx(saved, { info: false }))).toEqual([
      '文書の作成日時（CreationDate）がありません',
      '文書の更新日時（ModDate）がありません',
      'トラッピングの有無（Trapped）が True か False になっていません（/Unknown）',
    ])
  })

  it('暗号化された PDF を検出する', async () => {
    const doc = await PDFDocument.create()
    addPage(doc)
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: 'Standard' })
    expect(await messagesOf(await savePdfx(doc))).toEqual([
      'PDF が暗号化されています',
    ])
  })

  it('PDF 1.4 より新しいバージョンを検出する', async () => {
    const pdf = await createPdf(() => {}, { version: '1.7' })
    expect(await messagesOf(pdf)).toEqual([
      'PDF のバージョンが 1.4 より新しいです（1.7）',
    ])
  })

  it('リンクの注釈を検出する', async () => {
    const pdf = await createPdf((page, doc) => {
      const link = doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [20, 20, 70, 70],
      })
      page.node.set(PDFName.of('Annots'), doc.context.obj([link]))
    })
    expect(await messagesOf(pdf)).toEqual([
      'リンクなどの注釈があります（/Link）',
    ])
  })

  it('不透明度による透明効果を検出する', async () => {
    const pdf = await createPdf((page) => {
      page.drawRectangle({
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        color: grayscale(0),
        opacity: 0.5,
      })
    })
    expect(await messagesOf(pdf)).toEqual(['透明効果（不透明度）があります'])
  })

  it('ソフトマスク付きの画像を検出する', async () => {
    const pdf = await createPdf((page, doc) => {
      drawImage(page, doc, 'DeviceGray', 1, { softMask: true })
    })
    expect(await messagesOf(pdf)).toEqual([
      '透明効果（ソフトマスク付きの画像）があります',
    ])
  })
})

describe('checkPressPdf（outlined）', () => {
  const outlinedMessagesOf = async (pdf: Uint8Array) =>
    (await checkPressPdf(pdf, { outlined: true })).map((issue) => issue.message)

  it('文字が図形だけで描かれていれば問題なし', async () => {
    const pdf = await createPdf((page) => {
      page.drawSvgPath('M 0 0 L 10 0 L 10 10 Z', {
        x: 20,
        y: 20,
        color: grayscale(0),
      })
    })
    expect(await outlinedMessagesOf(pdf)).toEqual([])
  })

  it('フォントと文字を描く命令を検出する', async () => {
    const pdf = await createPdf(async (page, doc) => {
      const font = await doc.embedFont(StandardFonts.Helvetica)
      page.drawText('A', { x: 20, y: 20, font, color: grayscale(0) })
    })
    const messages = await outlinedMessagesOf(pdf)
    expect(messages).toContain(
      'アウトライン化されていないフォントがあります（/Helvetica）',
    )
    expect(messages).toContain(
      'アウトライン化されていない文字（文字を描く命令）があります',
    )
  })

  it('指定しなければ、文字が残っていても問題にしない', async () => {
    const pdf = await createPdf(async (page) => {
      page.pushOperators(
        PDFOperator.of('BT' as never),
        PDFOperator.of('Tj' as never, [PDFString.of('A')]),
        PDFOperator.of('ET' as never),
      )
    })
    expect(await messagesOf(pdf)).toEqual([])
    expect(await outlinedMessagesOf(pdf)).toEqual([
      'アウトライン化されていない文字（文字を描く命令）があります',
    ])
  })
})

describe('findFullPageImagePages', () => {
  /** 1x1 の画像を、変換行列で拡大して置く。 */
  const placeImage = (
    page: PDFPage,
    doc: PDFDocument,
    matrix: [number, number, number, number, number, number],
  ) => {
    const ref = doc.context.register(
      doc.context.stream(new Uint8Array([128]), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 1,
        Height: 1,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      }),
    )
    const imageName = page.node.newXObject('Im', ref)
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...matrix),
      PDFOperator.of('Do' as never, [imageName]),
      popGraphicsState(),
    )
  }

  it('仕上がりの範囲を覆う画像があるページを返す', async () => {
    const doc = await PDFDocument.create()
    placeImage(addPage(doc), doc, [200, 0, 0, 200, 0, 0])
    placeImage(addPage(doc), doc, [50, 0, 0, 50, 20, 20])
    expect(await findFullPageImagePages(await doc.save())).toEqual([1])
  })

  it('仕上がりの範囲の 9 割に満たない画像は数えない', async () => {
    const doc = await PDFDocument.create()
    // 仕上がりの範囲（170x170）のうち、幅 150 だけを覆う。
    placeImage(addPage(doc), doc, [150, 0, 0, 200, 10, 0])
    expect(await findFullPageImagePages(await doc.save())).toEqual([])
  })

  it('入れ子の変換行列とフォームの Matrix をたどる', async () => {
    const doc = await PDFDocument.create()
    const page = addPage(doc)
    const imageRef = doc.context.register(
      doc.context.stream(new Uint8Array([128]), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 1,
        Height: 1,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      }),
    )
    // フォームの中で 1x1 の画像を 100 倍し、フォームの Matrix とページの cm で 2 倍する。
    const form = doc.context.register(
      doc.context.stream('q 100 0 0 100 0 0 cm /Im0 Do Q', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 100, 100],
        Matrix: [1, 0, 0, 1, 0, 0],
        Resources: { XObject: { Im0: imageRef } },
      }),
    )
    const formName = page.node.newXObject('Fm', form)
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(2, 0, 0, 2, 0, 0),
      PDFOperator.of('Do' as never, [formName]),
      popGraphicsState(),
    )
    expect(await findFullPageImagePages(await doc.save())).toEqual([1])
  })

  it('Q で戻した変換行列を、そのあとの画像に使う', async () => {
    const doc = await PDFDocument.create()
    const page = addPage(doc)
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(200, 0, 0, 200, 0, 0),
      popGraphicsState(),
    )
    placeImage(page, doc, [10, 0, 0, 10, 20, 20])
    expect(await findFullPageImagePages(await doc.save())).toEqual([])
  })
})

describe('tokenizeContentStream', () => {
  const tokenize = (content: string) =>
    tokenizeContentStream(Buffer.from(content, 'latin1'))

  it('オペランドとオペレーターに分ける', () => {
    expect(tokenize('0 0 0 1 k /CS0 cs')).toEqual([
      { operator: 'k', operands: ['0', '0', '0', '1'] },
      { operator: 'cs', operands: ['/CS0'] },
    ])
  })

  it('文字列の中の語をオペレーターとして扱わない', () => {
    expect(tokenize('(1 0 0 rg \\) RG) Tj')).toEqual([
      { operator: 'Tj', operands: ['(1 0 0 rg \\) RG)'] },
    ])
  })

  it('インライン画像のデータを読み飛ばし、辞書を残す', () => {
    const operators = tokenize(
      'BI /W 1 /H 1 /CS /RGB /BPC 8 ID \x00rg\xff EI 0 g',
    )
    expect(operators.map((op) => op.operator)).toEqual(['BI', 'g'])
    expect(operators[0].operands[0]).toContain('/CS /RGB')
  })
})
