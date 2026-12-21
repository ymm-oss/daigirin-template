import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * textlint の結果（`textlint --format json` の出力）を、GitHub Actions の注釈とジョブの概要にするスクリプト
 *
 * 使い方: node ./scripts/textlint-report.ts <textlint の JSON ファイル>
 *
 * - 指摘ごとに、注釈（`::warning file=...::...`）を標準出力に書く。PR の「Files changed」で、該当する行に表示される。
 * - GitHub Actions の注釈は、表示される数に上限がある（1 つのステップで、種類ごとに 10 件まで）。
 *   そのため、すべての指摘を表にして、ジョブの概要（GITHUB_STEP_SUMMARY）にも書く。
 * - textlint の使用は任意のため、指摘があっても終了コードは 0 にする（CI を失敗させない）。
 */

/** textlint の重大度。0: なし、1: 警告、2: エラー、3: 情報 */
type TextlintSeverity = 0 | 1 | 2 | 3

export type TextlintMessage = {
  ruleId: string
  message: string
  line: number
  column: number
  severity: TextlintSeverity
}

export type TextlintResult = {
  filePath: string
  messages: TextlintMessage[]
}

/**
 * 注釈の本文で特別な意味を持つ文字をエスケープする。
 * https://github.com/actions/toolkit/blob/main/packages/core/src/command.ts
 */
const escapeData = (text: string) =>
  text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

/** 注釈のプロパティ（file や title）で特別な意味を持つ文字をエスケープする。 */
const escapeProperty = (text: string) =>
  escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C')

/**
 * 原稿を書き直すかは著者が決めるため、textlint のエラーも、CI を止めるエラーではなく警告として出す。
 * 情報（ai-tech-writing-guideline など）は、目立たない notice にする。
 */
const toAnnotationLevel = (severity: TextlintSeverity) =>
  severity === 3 ? 'notice' : 'warning'

const toRelativePath = (filePath: string, cwd: string) =>
  path.relative(cwd, filePath).split(path.sep).join('/')

/** textlint の結果を、GitHub Actions の注釈の行にする。 */
export const toAnnotations = (
  results: TextlintResult[],
  cwd: string,
): string[] =>
  results.flatMap((result) =>
    result.messages.map((message) => {
      const properties = [
        `file=${escapeProperty(toRelativePath(result.filePath, cwd))}`,
        `line=${message.line}`,
        `col=${message.column}`,
        `title=${escapeProperty(`textlint (${message.ruleId})`)}`,
      ].join(',')
      return `::${toAnnotationLevel(message.severity)} ${properties}::${escapeData(message.message)}`
    }),
  )

/** Markdown の表のセルで、表を壊す文字をエスケープする。 */
const escapeTableCell = (text: string) =>
  text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

/** textlint の結果を、ジョブの概要に書く Markdown にする。 */
export const toSummary = (results: TextlintResult[], cwd: string): string => {
  const rows = results.flatMap((result) =>
    result.messages.map(
      (message) =>
        `| ${escapeTableCell(toRelativePath(result.filePath, cwd))}:${message.line}:${message.column} | ${escapeTableCell(message.message)} | ${escapeTableCell(message.ruleId)} |`,
    ),
  )
  const lines = ['## textlint の結果', '']
  if (rows.length === 0) {
    lines.push('変更した原稿に、textlint の指摘はありませんでした。')
  } else {
    lines.push(
      `変更した原稿に、textlint の指摘が ${rows.length} 件あります。textlint の使用は任意のため、直すかどうかは著者が決めてください。`,
      '',
      '| 場所 | 指摘 | ルール |',
      '| --- | --- | --- |',
      ...rows,
    )
  }
  return `${lines.join('\n')}\n`
}

const main = () => {
  const jsonPath = process.argv[2]
  if (!jsonPath || !fs.existsSync(jsonPath)) {
    throw new Error(`textlint の JSON ファイル "${jsonPath}" がありません。`)
  }
  const results: TextlintResult[] = JSON.parse(
    fs.readFileSync(jsonPath, 'utf8'),
  )
  const cwd = process.cwd()
  for (const annotation of toAnnotations(results, cwd)) {
    console.log(annotation)
  }
  const summary = toSummary(results, cwd)
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
  } else {
    console.log(summary)
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main()
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  }
}
