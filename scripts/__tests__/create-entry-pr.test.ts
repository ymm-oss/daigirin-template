import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { buildArticleContent } from '../new-article.ts'

const scriptPath = path.resolve(
  import.meta.dirname,
  '../../.github/scripts/create-entry-pr.sh',
)

/**
 * GitHub に何も作らないよう、gh の代わりに使うコマンド。
 * 呼ばれた引数と標準入力の JSON を calls.jsonl に記録し、ベースブランチのファイルの一覧（paths）と articles.yml を返す。
 */
const fakeGh = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const dir = path.dirname(__dirname)
const args = process.argv.slice(2)
const input = args.includes('--input') ? JSON.parse(fs.readFileSync(0, 'utf8')) : null
fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify({ args, input }) + '\\n')
const url = args[1] ?? ''
const articlesYml = path.join(dir, 'articles.yml')
if (args[0] === 'pr') console.log('https://example.com/pull/1')
else if (url.includes('?recursive=1')) process.stdout.write(fs.readFileSync(path.join(dir, 'paths'), 'utf8'))
else if (url === 'users/nobody') process.exit(1)
else if (url.startsWith('users/')) console.log(url.slice(6).toLowerCase())
else if (url.includes('/contents/')) process.stdout.write(fs.readFileSync(articlesYml, 'utf8'))
else console.log('sha-of-' + url.split('/').slice(4).join('-'))
`

type Call = {
  args: string[]
  input: { tree: Array<{ path: string; content: string }> } | null
}

// 1 件で gh（Node.js）を何度も起動するため、CPU の少ない CI では既定の 5 秒に届くおそれがある。
describe('create-entry-pr.sh', { timeout: 30_000 }, () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daigirin-entry-pr-test-'))
    fs.mkdirSync(path.join(tmpDir, 'bin'))
    fs.writeFileSync(path.join(tmpDir, 'bin', 'gh'), fakeGh, { mode: 0o755 })
    fs.writeFileSync(path.join(tmpDir, 'paths'), 'README.md\n')
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const run = (...args: string[]) => {
    const result = spawnSync(
      'bash',
      [
        scriptPath,
        '--repo',
        'o/r',
        '--base',
        'main',
        '--actor',
        'alice',
        ...args,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${path.join(tmpDir, 'bin')}${path.delimiter}${process.env.PATH}`,
          GITHUB_STEP_SUMMARY: '',
        },
      },
    )
    const log = path.join(tmpDir, 'calls.jsonl')
    const calls: Call[] = fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : []
    const find = (...head: string[]) =>
      calls.find(({ args }) => head.every((arg, i) => args[i] === arg))
    return {
      ...result,
      /** 作成したツリーのファイルのパスと中身 */
      files: find('api', 'repos/o/r/git/trees')?.input?.tree.map(
        ({ path, content }) => [path, content],
      ),
      commit: find('api', 'repos/o/r/git/commits')?.args,
      ref: find('api', 'repos/o/r/git/refs')?.args,
      prCreate: find('pr', 'create')?.args,
      prEdit: find('pr', 'edit')?.args,
      prBody: find('pr', 'create')?.args.at(-1),
    }
  }

  test('記事を指定しなければ、ベースブランチと同じツリーの空コミットにする', () => {
    const { status, files, commit, prBody } = run(
      '--article',
      '',
      '--title',
      '',
    )
    expect(status).toBe(0)
    expect(files).toBeUndefined()
    expect(commit).toContain('tree=sha-of-commits-sha-of-ref-heads-main')
    expect(prBody).toContain('空コミットのみの状態ではマージしないでください')
  })

  test('記事を指定すると、ひな形と画像のディレクトリを入れる', () => {
    const { status, stderr, files, commit, prBody } = run(
      '--name',
      'アリス',
      '--article',
      ' my_chapter.md ',
      '--title',
      '-Array<Int> の話',
    )
    expect(stderr).toBe('')
    expect(status).toBe(0)
    expect(files).toEqual([
      [
        'book/manuscripts/articles/my_chapter.md',
        buildArticleContent('my_chapter', {
          title: '-Array<Int> の話',
          author: 'アリス',
        }),
      ],
      ['book/manuscripts/articles/images_my_chapter/.gitkeep', ''],
    ])
    expect(commit).toContain('tree=sha-of-trees')
    expect(prBody).toContain('`book/manuscripts/articles/my_chapter.md`')
  })

  test('表示名がなければ、GitHub ID を著者名にする', () => {
    const { files } = run('--article', 'a')
    expect(files?.[0][1]).toBe(buildArticleContent('a', { author: 'alice' }))
  })

  test('articles.yml に記事が並んでいれば、書き足した内容も入れる', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'paths'),
      'book/manuscripts/config/articles.yml\n',
    )
    fs.writeFileSync(path.join(tmpDir, 'articles.yml'), '- old.md\n')
    const { status, files } = run('--article', 'new')
    expect(status).toBe(0)
    expect(files?.[2]).toEqual([
      'book/manuscripts/config/articles.yml',
      '- old.md\n- new.md\n',
    ])
  })

  test('GitHub ID を指定すると、その人の参加表明を代理で作る', () => {
    const { status, files, commit, ref, prCreate, prEdit, prBody } = run(
      '--login',
      ' @Bob ',
      '--article',
      'a',
    )
    expect(status).toBe(0)
    expect(ref?.join(' ')).toContain('refs/heads/entry/bob-')
    expect(commit).toContain('message=参加表明: @bob')
    expect(files?.[0][1]).toBe(buildArticleContent('a', { author: 'bob' }))
    expect(prCreate).toContain('[エントリー] @bob')
    expect(prEdit?.slice(-2)).toEqual(['--add-assignee', 'bob'])
    expect(prBody).toContain('@alice が代理で作成しました')
  })

  test('代理で、参加する人の GitHub ID がなければ、表示名だけで作る', () => {
    const { status, files, commit, ref, prCreate, prEdit, prBody } = run(
      '--proxy',
      '--login',
      '',
      '--name',
      ' 山田 花子 ',
      '--article',
      'a',
    )
    expect(status).toBe(0)
    expect(ref?.join(' ')).toContain('refs/heads/entry/alice-')
    expect(commit).toContain('message=参加表明: 山田 花子')
    expect(files?.[0][1]).toBe(
      buildArticleContent('a', { author: '山田 花子' }),
    )
    expect(prCreate).toContain('[エントリー] 山田 花子')
    expect(prEdit?.slice(-2)).toEqual(['--add-assignee', 'alice'])
    expect(prBody).toContain('山田 花子 は、執筆に参加します')
    expect(prBody).toContain('@alice が代理で作成しました')
  })

  test('自分の GitHub ID を指定したときは、代理とみなさない', () => {
    const { status, prBody } = run('--login', 'Alice')
    expect(status).toBe(0)
    expect(prBody).toContain('@alice は、執筆に参加します')
    expect(prBody).not.toContain('代理')
  })

  test.each([
    {
      name: '同じ名前の記事がある',
      args: ['--article', 'a'],
      message: 'a.md はすでに',
    },
    {
      name: '使えない文字がある',
      args: ['--article', '私の記事'],
      message: '英数字',
    },
    {
      name: '代理なのに、参加する人の名前も GitHub ID もない',
      args: ['--proxy', '--name', ' '],
      message: '--name',
    },
    {
      name: '参加する人の GitHub ID が見つからない',
      args: ['--login', 'nobody'],
      message: 'nobody',
    },
    {
      name: '参加する人の GitHub ID に使えない文字がある',
      args: ['--login', '../user'],
      message: '見つかりません',
    },
    {
      name: 'ファイル名がなくタイトルだけある',
      args: ['--title', 'T'],
      message: '--article',
    },
  ])('$nameときは、GitHub に何も作らずにエラーにする', ({ args, message }) => {
    fs.writeFileSync(
      path.join(tmpDir, 'paths'),
      'book/manuscripts/articles/a.md\n',
    )
    const { status, stderr, files, commit, ref, prBody } = run(...args)
    expect(status).not.toBe(0)
    expect(stderr).toContain(message)
    expect([files, commit, ref, prBody].every((v) => v === undefined)).toBe(
      true,
    )
  })
})
