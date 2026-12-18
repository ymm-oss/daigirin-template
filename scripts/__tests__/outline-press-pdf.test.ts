import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  concatTransformationMatrix,
  grayscale,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFOperator,
  PDFRawStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib'
import { checkPressPdf } from '../check-press-pdf.ts'
import {
  findRasterizedPages,
  ghostscriptArgs,
  outlinePressPdf,
  restorePdfxLabel,
  runGhostscript,
} from '../outline-press-pdf.ts'

const iccProfile = new Uint8Array([1, 2, 3, 4])

/** 塗り足しのある 1 ページの PDF を作る。 */
const createDoc = async ({
  fullPageImage = false,
}: {
  fullPageImage?: boolean
} = {}) => {
  const doc = await PDFDocument.create({ updateMetadata: false })
  const page = doc.addPage([200, 200])
  page.setTrimBox(10, 10, 180, 180)
  page.setBleedBox(5, 5, 190, 190)
  page.drawSvgPath('M 0 0 L 10 0 L 10 10 Z', {
    x: 20,
    y: 20,
    color: grayscale(0),
  })
  if (fullPageImage) {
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
      concatTransformationMatrix(200, 0, 0, 200, 0, 0),
      PDFOperator.of('Do' as never, [imageName]),
      popGraphicsState(),
    )
  }
  return doc
}

const save = async (doc: PDFDocument, version = '1.4') => {
  const bytes = await doc.save({ useObjectStreams: false })
  bytes.set(Buffer.from(`%PDF-${version}`, 'latin1'), 0)
  return bytes
}

/** Vivliostyle が作る印刷入稿用 PDF のように、PDF/X-1a のラベルを付けた PDF */
const createSource = async (
  options: { label?: boolean; intents?: boolean; fullPageImage?: boolean } = {},
) => {
  const { label = true, intents = true } = options
  const doc = await createDoc(options)
  doc.setTitle('タイトル')
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z'))
  doc.setModificationDate(new Date('2026-01-01T00:00:00Z'))
  if (label) {
    const info = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict)
    info.set(PDFName.of('GTS_PDFXVersion'), PDFString.of('PDF/X-1a:2003'))
    info.set(PDFName.of('Trapped'), PDFName.of('False'))
  }
  if (intents) {
    const profile = doc.context.register(
      doc.context.stream(iccProfile, { N: 4 }),
    )
    doc.catalog.set(
      PDFName.of('OutputIntents'),
      doc.context.obj([
        doc.context.obj({
          Type: 'OutputIntent',
          S: 'GTS_PDFX',
          OutputConditionIdentifier: PDFString.of('Japan Color 2001 Coated'),
          DestOutputProfile: profile,
        }),
      ]),
    )
  }
  doc.context.trailerInfo.ID = doc.context.obj([
    PDFHexString.of('AAAA'),
    PDFHexString.of('BBBB'),
  ])
  return save(doc)
}

/**
 * Ghostscript が作り直したあとの PDF のように、ラベルがなく XMP メタデータがある PDF。
 * Ghostscript は、元の PDF のタイトルを引き継ぎ、日時を作り直した日時にする。
 */
const createOutlined = async ({
  id = true,
  info = true,
  fullPageImage = false,
}: {
  id?: boolean
  info?: boolean
  fullPageImage?: boolean
} = {}) => {
  const doc = await createDoc({ fullPageImage })
  doc.setProducer('GPL Ghostscript')
  if (info) {
    doc.setTitle('タイトル')
    doc.setCreationDate(new Date('2026-02-02T00:00:00Z'))
    doc.setModificationDate(new Date('2026-02-02T00:00:00Z'))
  }
  doc.catalog.set(
    PDFName.of('Metadata'),
    doc.context.register(
      doc.context.stream('<x:xmpmeta/>', { Type: 'Metadata', Subtype: 'XML' }),
    ),
  )
  if (id) {
    doc.context.trailerInfo.ID = doc.context.obj([
      PDFHexString.of('CCCC'),
      PDFHexString.of('CCCC'),
    ])
  }
  return save(doc)
}

const load = (bytes: Uint8Array) =>
  PDFDocument.load(bytes, { updateMetadata: false })

const infoOf = (doc: PDFDocument) =>
  doc.context.lookup(doc.context.trailerInfo.Info, PDFDict)

describe('ghostscriptArgs', () => {
  it('文字をアウトライン化し、PDF 1.4 のグレーで書き出す', () => {
    const args = ghostscriptArgs('in.pdf', 'out.pdf')
    expect(args).toEqual(
      expect.arrayContaining([
        '-sDEVICE=pdfwrite',
        '-dNoOutputFonts',
        '-dCompatibilityLevel=1.4',
        '-sColorConversionStrategy=Gray',
        '-sProcessColorModel=DeviceGray',
        '-dAutoRotatePages=/None',
        '-sOutputFile=out.pdf',
      ]),
    )
    expect(args.at(-1)).toBe('in.pdf')
  })

  it('画像を縮小しない', () => {
    const args = ghostscriptArgs('in.pdf', 'out.pdf')
    expect(args).toEqual(
      expect.arrayContaining([
        '-dDownsampleMonoImages=false',
        '-dDownsampleGrayImages=false',
        '-dDownsampleColorImages=false',
      ]),
    )
    expect(args.some((arg) => arg.startsWith('-dPDFSETTINGS'))).toBe(false)
  })
})

describe('restorePdfxLabel', () => {
  it('PDF/X-1a の識別情報と出力インテントを書き戻し、検査に合格する', async () => {
    const outlined = await restorePdfxLabel(
      await createSource(),
      await createOutlined(),
    )
    expect(await checkPressPdf(outlined, { outlined: true })).toEqual([])
    const doc = await load(outlined)
    const info = infoOf(doc)
    expect(
      info.lookup(PDFName.of('GTS_PDFXVersion'), PDFString).decodeText(),
    ).toBe('PDF/X-1a:2003')
    expect(info.get(PDFName.of('Trapped'))?.toString()).toBe('/False')
    expect(info.get(PDFName.of('Producer'))).toBeDefined()
  })

  it('出力インテントの ICC プロファイルを写す', async () => {
    const doc = await load(
      await restorePdfxLabel(await createSource(), await createOutlined()),
    )
    const intent = doc.catalog
      .lookup(PDFName.of('OutputIntents'), PDFArray)
      .lookup(0, PDFDict)
    expect(
      intent
        .lookup(PDFName.of('OutputConditionIdentifier'), PDFString)
        .asString(),
    ).toBe('Japan Color 2001 Coated')
    const profile = intent.lookup(PDFName.of('DestOutputProfile'))
    expect(profile).toBeInstanceOf(PDFRawStream)
    expect((profile as PDFRawStream).getContents()).toEqual(iccProfile)
  })

  it('タイトルと日時は、Ghostscript が付けたものを残す', async () => {
    const info = infoOf(
      await load(
        await restorePdfxLabel(await createSource(), await createOutlined()),
      ),
    )
    expect(
      info.lookup(PDFName.of('CreationDate'), PDFString).asString(),
    ).toMatch(/^D:20260202/)
  })

  it('タイトルと日時がなければ、元の PDF から写す', async () => {
    const outlined = await restorePdfxLabel(
      await createSource(),
      await createOutlined({ info: false }),
    )
    expect(await checkPressPdf(outlined, { outlined: true })).toEqual([])
    const info = infoOf(await load(outlined))
    expect(
      info.lookup(PDFName.of('CreationDate'), PDFString).asString(),
    ).toMatch(/^D:20260101/)
    expect(info.get(PDFName.of('Title'))).toBeDefined()
  })

  it('Ghostscript の XMP メタデータを取り除く', async () => {
    const doc = await load(
      await restorePdfxLabel(await createSource(), await createOutlined()),
    )
    expect(doc.catalog.get(PDFName.of('Metadata'))).toBeUndefined()
  })

  it('Ghostscript が書いたヘッダーのバージョンを保つ', async () => {
    const bytes = await restorePdfxLabel(
      await createSource(),
      await createOutlined(),
    )
    expect(Buffer.from(bytes.subarray(0, 8)).toString('latin1')).toBe(
      '%PDF-1.4',
    )
  })

  it('トレーラーの ID は、Ghostscript が付けたものを残す', async () => {
    const doc = await load(
      await restorePdfxLabel(await createSource(), await createOutlined()),
    )
    expect(doc.context.trailerInfo.ID?.toString()).toContain('<CCCC>')
  })

  it('トレーラーの ID がなければ、元の PDF から写す', async () => {
    const doc = await load(
      await restorePdfxLabel(
        await createSource(),
        await createOutlined({ id: false }),
      ),
    )
    expect(doc.context.trailerInfo.ID?.toString()).toContain('<AAAA>')
  })

  it('元の PDF に PDF/X の識別情報がなければエラーにする', async () => {
    await expect(
      restorePdfxLabel(
        await createSource({ label: false }),
        await createOutlined(),
      ),
    ).rejects.toThrow('PDF/X の識別情報がありません')
  })

  it('元の PDF に出力インテントがなければエラーにする', async () => {
    await expect(
      restorePdfxLabel(
        await createSource({ intents: false }),
        await createOutlined(),
      ),
    ).rejects.toThrow('出力インテントがありません')
  })
})

describe('findRasterizedPages', () => {
  it('作り直したあとに、ページ全体が画像になったページを返す', async () => {
    expect(
      await findRasterizedPages(
        await createSource(),
        await createOutlined({ fullPageImage: true }),
      ),
    ).toEqual([1])
  })

  it('元からページ全体の画像があるページは返さない', async () => {
    expect(
      await findRasterizedPages(
        await createSource({ fullPageImage: true }),
        await createOutlined({ fullPageImage: true }),
      ),
    ).toEqual([])
  })
})

describe('outlinePressPdf', () => {
  let dir: string
  let input: string
  let output: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outline-press-pdf-'))
    input = path.join(dir, 'press.pdf')
    output = path.join(dir, 'press-outline.pdf')
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  /** Ghostscript の代わりに、渡した PDF を出力に書く関数 */
  const fakeGhostscript =
    (bytes: Uint8Array) => (_input: string, outputPath: string) => {
      fs.writeFileSync(outputPath, bytes)
    }

  it('アウトライン化した PDF にラベルを付けて書き出し、一時ファイルを残さない', async () => {
    fs.writeFileSync(input, await createSource())
    const ghostscript = vi.fn(fakeGhostscript(await createOutlined()))
    await outlinePressPdf(input, output, ghostscript)
    const temporaryPath = ghostscript.mock.calls[0][1]
    expect(ghostscript.mock.calls[0][0]).toBe(input)
    // Ghostscript の出力は OS の一時ディレクトリに書き、終わったら消す。
    expect(temporaryPath.startsWith(os.tmpdir())).toBe(true)
    expect(fs.existsSync(path.dirname(temporaryPath))).toBe(false)
    expect(
      await checkPressPdf(fs.readFileSync(output), { outlined: true }),
    ).toEqual([])
    expect(fs.readdirSync(dir).sort()).toEqual([
      'press-outline.pdf',
      'press.pdf',
    ])
  })

  it('ページ全体が画像になったらエラーにし、出力も一時ファイルも残さない', async () => {
    fs.writeFileSync(input, await createSource())
    const ghostscript = vi.fn(
      fakeGhostscript(await createOutlined({ fullPageImage: true })),
    )
    await expect(outlinePressPdf(input, output, ghostscript)).rejects.toThrow(
      'ページ全体を画像にしました（1 ページ）',
    )
    expect(fs.readdirSync(dir)).toEqual(['press.pdf'])
    expect(fs.existsSync(path.dirname(ghostscript.mock.calls[0][1]))).toBe(
      false,
    )
  })

  it('入力の PDF がなければエラーにする', async () => {
    await expect(
      outlinePressPdf(input, output, fakeGhostscript(new Uint8Array())),
    ).rejects.toThrow('does not exist')
  })

  it('入力と出力が同じパスならエラーにする', async () => {
    fs.writeFileSync(input, await createSource())
    await expect(
      outlinePressPdf(input, input, fakeGhostscript(new Uint8Array())),
    ).rejects.toThrow('同じパス')
  })
})

describe('runGhostscript', () => {
  it('Ghostscript が見つからなければ、インストールの方法を示す', () => {
    expect(() =>
      runGhostscript('in.pdf', 'out.pdf', 'daigirin-no-such-ghostscript'),
    ).toThrow('brew install ghostscript')
  })

  it.skipIf(process.platform === 'win32')(
    'Ghostscript が失敗したらエラーにする',
    () => {
      // false は引数を無視して終了コード 1 で終わる。
      expect(() => runGhostscript('in.pdf', 'out.pdf', 'false')).toThrow(
        '終了コード 1',
      )
    },
  )
})
