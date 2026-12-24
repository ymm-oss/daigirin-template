import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { insertCoverImage } from '../insert-cover-image.ts'

// 1x1 ピクセルの PNG
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

describe('insertCoverImage', () => {
  let tmpDir: string
  const file = (name: string) => path.join(tmpDir, name)

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-cover-test-'))
    const doc = await PDFDocument.create()
    doc.addPage([100, 100])
    fs.writeFileSync(file('ebook.pdf'), await doc.save())
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const run = (image = 'cover.png') =>
    insertCoverImage(file('ebook.pdf'), file(image), file('covered.pdf'))

  test('表紙画像を最初のページに入れた PDF を作る', async () => {
    fs.writeFileSync(file('cover.png'), png)
    await expect(run()).resolves.toBe(true)
    const doc = await PDFDocument.load(fs.readFileSync(file('covered.pdf')))
    expect(doc.getPageCount()).toBe(2)
    expect(doc.getPage(0).getWidth()).toBeCloseTo(419.53)
    expect(doc.getPage(1).getWidth()).toBe(100)
  })

  test('表紙は任意のため、表紙画像がなければ何もしない', async () => {
    await expect(run()).resolves.toBe(false)
    expect(fs.existsSync(file('covered.pdf'))).toBe(false)
  })

  test('表紙画像が壊れているときはエラーにし、PDF を作らない', async () => {
    fs.writeFileSync(file('cover.png'), 'PNG ではない')
    await expect(run()).rejects.toThrow()
    expect(fs.existsSync(file('covered.pdf'))).toBe(false)
  })

  test('表紙画像があるのに本文 PDF がないときはエラーにする', async () => {
    fs.writeFileSync(file('cover.png'), png)
    fs.rmSync(file('ebook.pdf'))
    await expect(run()).rejects.toThrow('does not exist')
  })

  test('対応していない形式の画像はエラーにする', async () => {
    fs.writeFileSync(file('cover.gif'), 'GIF89a')
    await expect(run('cover.gif')).rejects.toThrow('Unsupported image format')
  })
})
