import { PDFDocument, PDFName, type PDFRawStream } from 'pdf-lib'
import {
  formMatrix,
  formResources,
  identity,
  lookupDict,
  multiply,
  readOperations,
  tokenizeContentStream,
  xObjectRef,
} from '../pdf-utils.ts'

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

  it('配列の中の文字列にある括弧で、配列を区切らない', () => {
    expect(tokenize('[(a]b) -120 (1 0 0 rg [) (\\)])] TJ 0 g')).toEqual([
      { operator: 'TJ', operands: ['[(a]b) -120 (1 0 0 rg [) (\\)])]'] },
      { operator: 'g', operands: ['0'] },
    ])
  })

  it('辞書の中の文字列にある括弧で、辞書を区切らない', () => {
    expect(tokenize('/Span <</ActualText (a>>b) /K [(])]>> BDC EMC')).toEqual([
      {
        operator: 'BDC',
        operands: ['/Span', '<</ActualText (a>>b) /K [(])]>>'],
      },
      { operator: 'EMC', operands: [] },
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

describe('readOperations', () => {
  test('配列のコンテンツストリームの命令を、順に返す', async () => {
    const doc = await PDFDocument.create()
    const refs = ['q', '1 0 0 1 5 5 cm', 'Q'].map((content) =>
      doc.context.register(doc.context.flateStream(content)),
    )
    expect([...readOperations({ doc }, doc.context.obj(refs))]).toEqual([
      { operator: 'q', operands: [] },
      { operator: 'cm', operands: ['1', '0', '0', '1', '5', '5'] },
      { operator: 'Q', operands: [] },
    ])
  })

  test('コンテンツストリームがなければ、何も返さない', async () => {
    const doc = await PDFDocument.create()
    expect([...readOperations({ doc }, undefined)]).toEqual([])
  })
})

describe('フォーム XObject', () => {
  const createForm = async (dict: Record<string, unknown>) => {
    const doc = await PDFDocument.create()
    const form = doc.context.stream(
      '',
      dict as Parameters<typeof doc.context.stream>[1],
    ) as PDFRawStream
    return { ctx: { doc }, form }
  }

  test('変換行列とリソースを読む', async () => {
    const { ctx, form } = await createForm({
      Matrix: [2, 0, 0, 2, 10, 20],
      Resources: { Own: true },
    })
    expect(formMatrix(ctx, form)).toEqual([2, 0, 0, 2, 10, 20])
    const parent = ctx.doc.context.obj({ Parent: true })
    expect(formResources(ctx, form, parent)?.has(PDFName.of('Own'))).toBe(true)
  })

  test('指定がなければ、単位行列と呼び出し元のリソースを使う', async () => {
    const { ctx, form } = await createForm({})
    const parent = ctx.doc.context.obj({ Parent: true })
    expect(formMatrix(ctx, form)).toEqual(identity)
    expect(formResources(ctx, form, parent)).toBe(parent)
  })

  test('Do の命令の名前から、XObject の参照を返す', async () => {
    const { ctx, form } = await createForm({})
    const ref = ctx.doc.context.register(form)
    const resources = ctx.doc.context.obj({ XObject: { Fm0: ref } })
    expect(xObjectRef(ctx, resources, ['/Fm0'])).toBe(ref)
    expect(xObjectRef(ctx, resources, ['/Fm1'])).toBeUndefined()
    expect(xObjectRef(ctx, resources, [])).toBeUndefined()
    expect(lookupDict(ctx, ref)).toBe(form.dict)
  })
})

test('multiply は、左の行列を適用してから右の行列を適用する', () => {
  // 2 倍にしてから、右に 10 動かす。
  expect(multiply([2, 0, 0, 2, 0, 0], [1, 0, 0, 1, 10, 0])).toEqual([
    2, 0, 0, 2, 10, 0,
  ])
  expect(multiply([1, 0, 0, 1, 10, 0], [2, 0, 0, 2, 0, 0])).toEqual([
    2, 0, 0, 2, 20, 0,
  ])
})
