import * as fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * モジュールが、import されたのではなく `node <ファイル>` で直接実行されたかを返す。
 * 使い方: `if (isMain(import.meta.url)) { ... }`
 *
 * Node.js は import.meta.url をシンボリックリンクの先のパスにするが、process.argv[1] は
 * 指定されたパスのままにする。そのまま比べると、シンボリックリンクを含むパスで実行したときに
 * 何もせず正常終了し、検査に合格したように見えるため、リンクの先のパスにそろえて比べる。
 *
 * import.meta.main を使わないのは、Node.js 24.2 より前では undefined になり、
 * 同じように何もせず正常終了するため。
 */
export const isMain = (
  moduleUrl: string,
  entryPath: string | undefined = process.argv[1],
): boolean =>
  entryPath !== undefined &&
  fs.existsSync(entryPath) &&
  fs.realpathSync(entryPath) === fileURLToPath(moduleUrl)
