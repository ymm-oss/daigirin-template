import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const { readYamlFile, isRecord, toText, getListFromYaml } =
  require('../yaml-config.cts') as {
    readYamlFile: (filePath: string) => unknown
    isRecord: (value: unknown) => boolean
    toText: (value: unknown) => string
    getListFromYaml: (parsed: unknown, key: string) => unknown[]
  }

describe('readYamlFile', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-yaml-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  test('YAML を読んで値を返す', () => {
    const filePath = path.join(tmpDir, 'a.yml')
    fs.writeFileSync(filePath, 'key: value\n')
    expect(readYamlFile(filePath)).toEqual({ key: 'value' })
  })

  test('ファイルがない場合は undefined を返す', () => {
    expect(readYamlFile(path.join(tmpDir, 'missing.yml'))).toBeUndefined()
  })

  test('空ファイルは null を返す（ファイルがない場合と区別する）', () => {
    const filePath = path.join(tmpDir, 'empty.yml')
    fs.writeFileSync(filePath, '')
    expect(readYamlFile(filePath)).toBeNull()
  })

  test('YAML として読めない場合は、ファイル名を添えたエラーにする', () => {
    const filePath = path.join(tmpDir, 'broken.yml')
    fs.writeFileSync(filePath, 'key: [\n')
    expect(() => readYamlFile(filePath)).toThrow(
      'broken.yml の YAML パースに失敗しました',
    )
  })
})

describe('isRecord', () => {
  test.each([
    [{}, true],
    [{ a: 1 }, true],
    [[], false],
    [null, false],
    ['a', false],
    [undefined, false],
  ])('%j は %s', (value, expected) => {
    expect(isRecord(value)).toBe(expected)
  })
})

describe('toText', () => {
  test.each([
    [' a ', 'a'],
    [2025, '2025'],
    [0, '0'],
    [Number.NaN, ''],
    [true, ''],
    [null, ''],
    [undefined, ''],
    [['a'], ''],
  ])('%j は %j', (value, expected) => {
    expect(toText(value)).toBe(expected)
  })
})

describe('getListFromYaml', () => {
  test('ルートの配列を返す', () => {
    expect(getListFromYaml(['a'], 'items')).toEqual(['a'])
  })

  test('key の配列を返す', () => {
    expect(getListFromYaml({ items: ['a'] }, 'items')).toEqual(['a'])
  })

  test.each([[null], [undefined], [{ items: 'a' }], [{ other: ['a'] }]])(
    '配列がない場合（%j）は空配列を返す',
    (parsed) => {
      expect(getListFromYaml(parsed, 'items')).toEqual([])
    },
  )
})
