import {
  type TextlintResult,
  toAnnotations,
  toSummary,
} from '../textlint-report.ts'

const cwd = '/repo'

const result = (
  filePath: string,
  messages: Partial<TextlintResult['messages'][number]>[],
): TextlintResult => ({
  filePath,
  messages: messages.map((message) => ({
    ruleId: 'ja-spacing/ja-space-around-link',
    message: 'リンクの前にスペースを入れません。',
    line: 1,
    column: 1,
    severity: 2,
    ...message,
  })),
})

describe('toAnnotations', () => {
  test('指摘ごとに、リポジトリからの相対パスと位置を持つ警告の注釈にする', () => {
    expect(
      toAnnotations(
        [
          result('/repo/book/manuscripts/articles/a.md', [
            { line: 3, column: 5 },
          ]),
        ],
        cwd,
      ),
    ).toEqual([
      '::warning file=book/manuscripts/articles/a.md,line=3,col=5,title=textlint (ja-spacing/ja-space-around-link)::リンクの前にスペースを入れません。',
    ])
  })

  test('textlint のエラーも警告にし、情報は notice にする', () => {
    const annotations = toAnnotations(
      [
        result('/repo/a.md', [
          { severity: 2 },
          { severity: 1 },
          { severity: 3 },
        ]),
      ],
      cwd,
    )
    expect(annotations.map((a) => a.split(' ')[0])).toEqual([
      '::warning',
      '::warning',
      '::notice',
    ])
  })

  test('注釈の区切りになる文字（% 改行 : ,）をエスケープする', () => {
    const [annotation] = toAnnotations(
      [
        result('/repo/a,b.md', [
          { ruleId: 'prh', message: '100% の\n書き方: 誤り' },
        ]),
      ],
      cwd,
    )
    expect(annotation).toBe(
      '::warning file=a%2Cb.md,line=1,col=1,title=textlint (prh)::100%25 の%0A書き方: 誤り',
    )
  })

  test('指摘がないときは注釈を出さない', () => {
    expect(toAnnotations([result('/repo/a.md', [])], cwd)).toEqual([])
    expect(toAnnotations([], cwd)).toEqual([])
  })
})

describe('toSummary', () => {
  test('すべての指摘を表にする', () => {
    const summary = toSummary(
      [
        result('/repo/a.md', [{ line: 2, column: 3 }]),
        result('/repo/b.md', [{ message: 'A | B', ruleId: 'prh' }]),
      ],
      cwd,
    )
    expect(summary).toContain('textlint の指摘が 2 件あります。')
    expect(summary).toContain(
      '| a.md:2:3 | リンクの前にスペースを入れません。 | ja-spacing/ja-space-around-link |',
    )
    expect(summary).toContain('| b.md:1:1 | A \\| B | prh |')
  })

  test('指摘がないときは、そう書く', () => {
    expect(toSummary([result('/repo/a.md', [])], cwd)).toContain(
      'textlint の指摘はありませんでした。',
    )
  })
})
