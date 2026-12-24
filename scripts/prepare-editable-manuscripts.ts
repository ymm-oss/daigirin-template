#!/usr/bin/env node

/**
 * generated ディレクトリの自動生成ファイルを edited ディレクトリへコピーし、
 * 手動編集を分離できるようにするスクリプト。
 */

import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getManuscriptsPaths } from './manuscripts-paths.ts'

/**
 * CLI オプションを解釈する。現在は --force のみ対応。
 */
export function parseOptions(argv: string[]) {
  return {
    force: argv.includes('--force'),
  }
}

/**
 * generated/*.md を edited へコピーする。
 * force でないときは、手動編集済みのファイルを守るため、既存のファイルを上書きしない。
 * @returns コピーしたファイル名と、既存のため飛ばしたファイル名
 */
export function copyGeneratedToEdited(
  options: { force: boolean },
  manuscriptsDir?: string,
) {
  const { generatedDir, editedDir } = getManuscriptsPaths(manuscriptsDir)
  const copied: string[] = []
  const skipped: string[] = []

  if (!fs.existsSync(generatedDir)) {
    return { copied, skipped, generatedExists: false }
  }

  fs.mkdirSync(editedDir, { recursive: true })

  const targetFiles = fs
    .readdirSync(generatedDir)
    .filter((file: string) => file.endsWith('.md'))
    .sort()

  for (const fileName of targetFiles) {
    const targetPath = path.join(editedDir, fileName)
    if (!options.force && fs.existsSync(targetPath)) {
      skipped.push(fileName)
      continue
    }
    fs.copyFileSync(path.join(generatedDir, fileName), targetPath)
    copied.push(fileName)
  }

  return { copied, skipped, generatedExists: true }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const options = parseOptions(process.argv.slice(2))
  const { copied, skipped, generatedExists } = copyGeneratedToEdited(options)

  if (!generatedExists) {
    console.log('Skipped: manuscripts/generated does not exist.')
  }
  for (const fileName of copied) {
    console.log(`Copied: manuscripts/edited/${fileName}`)
  }
  for (const fileName of skipped) {
    console.log(`Skipped: manuscripts/edited/${fileName} (already exists)`)
  }
  console.log(`Mode: ${options.force ? 'force' : 'safe'}`)
  console.log(`Copied ${copied.length} file(s).`)
  console.log(`Skipped ${skipped.length} file(s).`)
}
