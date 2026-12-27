# daigirin-template

技術同人誌のテンプレートリポジトリです。新しい同人誌を作成するときは、このリポジトリを利用してください。

## 執筆エントリー

> [!NOTE]
> この執筆エントリーは、ゆめみより執筆委員会が執筆者の参加や進捗管理で利用します

進捗管理のため、参加者はドラフト PR で参加を表明してください。次のいずれかの方法で参加表明 PR を作成できます。GitHub Actions なら、ローカルに執筆環境を用意する必要はありません。

- **GitHub Actions**: Actions タブの「Create Entry Pull-Request」ワークフローで「Run workflow」を実行します。入力はすべて任意です。
- **AI コーディングエージェント（Claude Code や Codex など）**: 「参加表明の PR を作って」と依頼します。[スキル](.agents/skills/create-entry-pr/SKILL.md)として用意しているので、Claude Code では `/create-entry-pr` でも実行できます。依頼文の例は、下の「AI エージェントへの依頼文の例」を参照してください。
- **シェル**: GitHub CLI にログインした状態で `bash .github/scripts/create-entry-pr.sh --name "表示名" --message "ひとこと" --article your_chapter --title "記事のタイトル"` を実行します。どの引数も省略できます。`--article` を使うときは、先に `yarn install` を実行してください。

ブランチ `entry/<GitHub ID>-<日時>` に、タイトルが `[エントリー] 表示名 (@GitHub ID)` のドラフト PR を作成します。複数の記事を書く場合は、記事ごとに参加表明 PR を作成してください。

- **記事のファイル名を指定したとき**: 原稿のひな形と画像のディレクトリを入れます（「記事のひな形を作る」と同じもの）。著者名には表示名（なければ GitHub ID）が入ります。執筆を始めるときは、このブランチのひな形を編集してください。
- **指定しないとき**: 空コミットだけの PR になります。執筆を始めるときは、このブランチに原稿を追加してください。

GitHub や AI エージェントに慣れていない人の参加表明は、ほかの人が代理で作れます。GitHub Actions では「ほかの人の代理で作る」を選び、シェルでは `--proxy` を付けて、表示名に参加する人の名前を入力します。本文に、代理で作った人を書きます。

- **参加する人に GitHub アカウントがあるとき**: 「参加する人の GitHub ID」（シェルでは `--login`）も指定すると、ブランチ名、タイトル、担当者が参加する人になります。
- **GitHub アカウントがないとき**: GitHub ID は空のままにします。タイトルは `[エントリー] 表示名` になり、ブランチ名の ID と担当者は代理で作った人になります。

### AI エージェントへの依頼文の例

自分の参加表明を作るとき:

```text
参加表明の PR を作って。
表示名: 山田 花子
ひとこと: Swift の並行処理について書きます
記事のファイル名: swift_concurrency
記事のタイトル: Swift の並行処理入門
```

ほかの人の代理で作るとき:

```text
山田 花子さんの代理で、参加表明の PR を作って。
GitHub ID: なし
ひとこと: Swift の並行処理について書きます
記事のファイル名: swift_concurrency
記事のタイトル: Swift の並行処理入門
```

- 代理のとき、参加する人に GitHub アカウントがあれば、`GitHub ID: hanako` のように書きます。
- 記事のファイル名やタイトルが決まっていなければ、その行を省略できます。ファイル名がなければ、空コミットだけの PR になります。

### GitHub Actions を使うための設定

GitHub Actions で PR を作成するには、リポジトリの Settings > Actions > General > Workflow permissions で「Allow GitHub Actions to create and approve pull requests」を有効にしてください。

## PDF の生成方法

```shell
make run
```

`make` のコマンドは Docker を使います。Docker がないときは、[Docker Desktop](https://www.docker.com/ja-jp/products/docker-desktop/) などをインストールしてください。macOS では、次のコマンドで、Docker と [Colima](https://github.com/abiosoft/colima) を [Homebrew](https://brew.sh/ja/) で入れることもできます。Colima は、Docker が起動していないときに自動で起動します。

```shell
make install_docker
```

Docker を使わずにビルドする方法は、「ローカル環境の Node.js でビルドする」を参照してください。

🔖 [グローバル環境を可能な限り汚染せずに Markdown から組版の PDF を生成（ゆめみ大技林 '23）](https://zenn.dev/yumemi_inc/articles/afe7745cd62af2)

### 電子版 PDF に表紙画像を追加する

表紙画像をプロジェクト内の `book/cover/cover.png` に保存している場合は、電子版 PDF と表紙画像の結合をコマンドで実行できます。次のコマンドで、表紙画像を結合した PDF `book/output/ebook_covered.pdf` を生成します。なお、電子版 PDF は事前に生成しておいてください。

```shell
make cover
```

表紙画像は任意です。表紙画像がないときは、何もせずに正常に終わります。表紙画像があるのに結合できないとき（画像が壊れているなど）は、エラーで止まります。タグを付けて作るリリースでも、表紙画像があるのに結合できないときは、リリースを作りません。

結合後の PDF に質の問題がある場合や、表紙画像がリポジトリ管理できない場合は、手動で結合（Acrobat Pro で PDF に画像を挿入するなど）してください。

### PR を出す前に確かめる

次のコマンドで、電子版と印刷入稿用の PDF を作り、PR の CI と同じ検査（縮めすぎて読めない図の文字、豆腐（□）で表示される文字、印刷入稿用 PDF の検査）をします。CI で失敗してから直す手間を減らせます。

```shell
make verify
# ローカルの Node.js の場合
yarn verify
```

検査に失敗すると、そこで止まり、失敗した理由を表示します。

### PR で作られる PDF

PR を作成・更新すると、GitHub Actions が電子版と印刷入稿用の PDF を作り、PR にダウンロードのリンクと検査の結果をコメントします。PR を更新すると、同じコメントを新しい結果に書き換えます。

- PDF の作成と検査: [build-and-attach-pdf-on-pr.yml](.github/workflows/build-and-attach-pdf-on-pr.yml)（PR の作成・更新で起動）
- PR へのコメント: [comment-pdf-on-pr.yml](.github/workflows/comment-pdf-on-pr.yml)（PDF の作成が終わると起動）
- 電子版 PDF に、縮めすぎて読めない図の文字（4pt 未満）があれば、CI を失敗させます（「図の大きさ」を参照）。
- 電子版と印刷入稿用の PDF に、フォントに字形がなく豆腐（□）で表示される文字があれば、CI を失敗させます（「Mermaid の図」を参照）。リリースの CI でも確かめ、見つかったらリリースは作られません。

#### フォークからの PR で CI を動かす

リポジトリへの書き込み権限がない人は、リポジトリをフォークして PR を作成できます。フォークからの PR でも、同じように PDF が作られ、コメントされます。ただし、初めて協力する人の PR では、メンテナの承認が必要です。

1. 著者: リポジトリをフォークし、原稿を追加したブランチから、このリポジトリへ PR を作成します。
2. メンテナ: 初めて協力する人の PR では、ワークフローが承認待ちになります。PR の変更を確認してから、PR の下部に表示される「Approve and run」（または「Approve workflows to run」）を押します。特に、`scripts/`、`package.json`、`.github/`、`book/*.config.js` など、原稿以外のファイルが変わっていないかを確かめてください。PR のコードは、ワークフローの中で実行されます。
3. PDF の作成が終わると、PR に PDF のリンクがコメントされます。

一度 PR がマージされた人の PR は、承認なしでワークフローが動きます。承認が必要な範囲は、リポジトリの Settings > Actions > General の「Approval for running fork pull request workflows from contributors」で変えられます。

フォークからの PR のワークフローは、読み取り専用の権限で、secrets なしで動きます。そのため、PDF の作成ではコメントできず、コメントは PR のコードを実行しない別のワークフロー（comment-pdf-on-pr.yml）が行います。

### リリース

次のコマンドで印刷入稿用 PDF が作成されます。

```shell
make pdf_press
```

印刷入稿用 PDF は、モノクロ印刷向けの PDF/X-1a として出力します。設定は [book/vivliostyle.config.press.js](book/vivliostyle.config.press.js) です。

- Vivliostyle CLI の後処理で、文字・線・画像をグレースケール（K 版のみ）に変換します。
- PDF/X-1a の識別情報と出力インテント（ICC プロファイル）を付けます。ICC プロファイルは、日本のオフセット印刷（コート紙）の印刷条件を表す Japan Color 2011 Coated を同梱しています。作った本や電子版 PDF の販売、印刷所への入稿は問題なくできます。できないのは、プロファイルのファイルそのものの改変と販売です（[使用許諾](book/icc/README.md)）。印刷所からプロファイルの指定があれば差し替えてください。
- PDF/X では印刷される範囲にリンクを置けないため、PDF を作ったあとにリンクの注釈を取り除きます（[scripts/remove-pdf-links.ts](scripts/remove-pdf-links.ts)）。見た目は変わらず、PDF 上でリンクをクリックできなくなるだけです。
- PR とリリースの CI で、カラーや透明効果が残っていないか、フォントが埋め込まれているかなどを検査します（[scripts/check-press-pdf.ts](scripts/check-press-pdf.ts)）。カラー絵文字（`™️` のように絵文字として表示される文字を含む）や半透明の画像は PDF/X-1a に使えないため、検査で指摘されたら原稿を見直してください。

もしくは、GitHub でタグに「n 版」または「n 版 m 刷」（たとえば、`初版`、`初版2刷` や `第二版一刷` など）を付けてプッシュすると、電子版および印刷入稿用 PDF を添付したリリースが作成されます。文字をアウトライン化した印刷入稿用 PDF（`press-outline.pdf`、次の節）も一緒に作って添付します。`cover` ディレクトリに表紙画像や PSD ファイルがある場合は、それらもアセットに追加します。

#### 文字をアウトライン化した印刷入稿用 PDF（オプション）

通常の印刷入稿用 PDF は、フォントを埋め込むだけで、文字をアウトライン化しません。主な入稿先の案内でも、フォントの埋め込みだけが求められています。印刷所からアウトライン化を求められたときは、次のコマンドで、文字を図形（アウトライン）にした `book/output/press-outline.pdf` を作れます。通常の `book/output/press.pdf` もそのまま残ります。

```shell
make pdf_press_outline
```

ローカルの Node.js で作る場合は、Ghostscript をインストールしてから実行します。`make pdf_press_outline` は、Vivliostyle CLI の Docker イメージに入っている Ghostscript を使うため、インストールは不要です。

```shell
brew install ghostscript   # macOS。Ubuntu では sudo apt-get install ghostscript
yarn build:press:outline   # 印刷入稿用 PDF を作り、文字をアウトライン化する
yarn check:press:outline   # 検査する
```

- 印刷入稿用 PDF を Ghostscript（`-dNoOutputFonts`）で作り直し、PDF 1.4 のグレースケールのまま、元の PDF の PDF/X-1a の識別情報と出力インテントを付け直します（[scripts/outline-press-pdf.ts](scripts/outline-press-pdf.ts)）。
- Ghostscript の変換は予測しにくく、文字が意図せず画像になる（ラスタライズされる）ことがあります。作り直す前の PDF になかった、ページ全体を覆う画像が現れたら、エラーにします。
- `yarn check:press:outline` は、通常の検査に加えて、フォントや文字を描く命令が残っていないことを確かめます。
- リリースの CI でも作り、検査に合格したときだけリリースに添付します。作成や検査に失敗しても、通常の印刷入稿用 PDF のリリースは止めません。PR の CI では、印刷入稿用 PDF を作る仕組みや依存を変えたときだけ、作成と検査を確かめます（PR には添付しません）。
- アウトライン化すると、PDF 上で文字を検索・コピーできなくなり、ファイルも大きくなります。PDF のビューアーで低い倍率で表示すると、文字が太く見えることがありますが、印刷される形は変わりません。

## 書籍の設定

書籍のタイトル（`title`）と著者（`author`）は、[book/manuscripts/config/book.yml](book/manuscripts/config/book.yml) で設定します。ここで設定した値は、PDF の文書情報と、自動生成する目次・奥付で使われます。タイトルは必須です。

```yaml
title: ゆめみより '23
author: ゆめみより製作委員会
```

判型やテーマなど、そのほかの設定は [book/vivliostyle.config.js](book/vivliostyle.config.js) で行います。

## 原稿の追加方法

原稿ファイルは [book/manuscripts](book/manuscripts) ディレクトリ以下に配置します。ディレクトリ構成は次のとおりです。

```text
book/manuscripts/
├── articles/          # 記事ファイルを配置するディレクトリ
│   ├── your_chapter.md
│   └── images_your_chapter/
├── config/
│   ├── book.yml       # 本のタイトル・著者と、自動生成の設定（必須）
│   ├── articles.yml   # 記事の順番を制御するファイル（オプション）
│   └── entry.yml      # 本全体の構成順と目次表示を制御する設定（オプション）
├── generated/         # 自動生成されるファイル
│   ├── index.md
│   ├── authors.md
│   └── colophon.md
├── edited/            # 自動生成ファイルを手動編集するためのコピー先
│   ├── index.md
│   ├── authors.md
│   └── colophon.md
└── pages/             # はじめに・あとがきなど記事以外のページ
    ├── preface.md     # はじめに
```

### 記事の追加

1. [book/manuscripts/articles](book/manuscripts/articles) ディレクトリ内に、拡張子 `.md` の Markdown ファイルを作成します。次のコマンドで、front matter を書いたひな形を作れます（下の「記事のひな形を作る」を参照）。
2. PDF ビルド時に `articles/` ディレクトリ内の Markdown ファイルが自動的に検出されます。[book/vivliostyle.config.js](book/vivliostyle.config.js) を手動で編集する必要はありません。ただし、`config/articles.yml` に記事を並べている場合は、そこに新しいファイル名も書き足してください（「記事の順番の制御」を参照）。

#### 記事のひな形を作る

次のコマンドで、`articles/your_chapter.md`（front matter を書いたひな形）と、画像を置くディレクトリ `articles/images_your_chapter/` を作ります。

```shell
yarn new:article your_chapter
# タイトルと著者名も指定できます
yarn new:article your_chapter --title "記事のタイトル" --author "著者名"
# Docker の場合
make new_article name=your_chapter
```

- ファイル名には、英数字、ハイフン（`-`）、アンダースコア（`_`）だけを使えます。
- 同じ名前の記事がすでにあるときは、上書きせずにエラーにします。
- `config/articles.yml` に記事を並べているときは、その末尾に新しいファイル名を書き足します。ファイル名を書いていない（コメントだけの）ときは、書き足さなくても本に入ります。

### front matter

各記事ファイルの先頭に次の front matter を記述してください。サンプル用のマークダウンファイルを参照してください。

```yaml
---
class: content
title: 記事のタイトル
author: 著者名
profile: 著者の自己紹介文
---
```

`title` と `author` は、書いた文字のまま目次と著者紹介に表示されます。`Array<Int>` や `__init__` のような文字も、HTML や Markdown の記法としては扱いません。`title` を省略して本文の最初の H1 を使うときは、見出しに書いた Markdown のとおりに表示されます。

`profile` は YAML ブロックスカラー `|` で複数行で記述できます。書いた改行のとおりに、著者紹介でも改行します。空行を入れると段落を分けます。

```yaml
profile: |
  1 行目の自己紹介文です。
  2 行目の自己紹介文です。
```

### Mermaid の図

コードブロックの言語に `mermaid` を指定すると、[Mermaid](https://mermaid.js.org/) の記法で書いた図を、画像にして載せられます。書き方の例は [sample0.md](book/manuscripts/articles/sample0.md) を参照してください。

````markdown
```mermaid
flowchart TD
  A[原稿を書く] --> B[PDF を作る]
```
````

- 図は、ビルドのときにブラウザ（Chrome）で描きます（[rehype-mermaid](https://github.com/remcohaszing/rehype-mermaid)）。ブラウザは、次の順に探します（[scripts/get-mermaid-browser.ts](scripts/get-mermaid-browser.ts)）。
  1. 環境変数 `MERMAID_BROWSER_PATH` に書いた実行ファイル
  2. Vivliostyle CLI が PDF を作るために入れた Chrome（Docker のイメージに入っているもの、またはローカルのキャッシュ）
  3. OS に入っている Google Chrome や Chromium
- どれも見つからないとビルドに失敗します。その場合は、`yarn playwright install chromium-headless-shell` で Playwright のブラウザを入れてください。
- 図の文字は、本文と同じ Noto Sans JP で描きます。図は SVG の画像として埋め込むため、本文の Web フォントを使えず、OS のフォントで描かれます。そのため Linux（GitHub Actions や Docker）では、テーマに同梱の Noto Sans JP を OS のフォントとして足しています（[book/fonts.conf](book/fonts.conf)）。macOS などで Noto Sans JP を入れていないときは、OS のゴシック体で描かれます。
- 図や本文に、フォントに字形がなく豆腐（□）で表示される文字があると、`yarn check:glyphs` がエラーにします（[scripts/check-missing-glyphs.ts](scripts/check-missing-glyphs.ts)）。PR とリリースの CI でも確かめます。

### 図の大きさ

Vivliostyle は、1 ページより高い図を、ページからはみ出た部分を切り捨てて表示します。図が途中で切れないように、このテンプレートでは、1 ページより高い図をページの高さまで縮めて表示します（[styles.css](book/theme/theme-custom/themes/styles.css)）。

縮めすぎると、図の中の文字が小さくなり読めなくなります。読めない図は本として致命的なため、`yarn check:text-size` で電子版 PDF の中の 4pt より小さい文字を探し、見つかったらエラーにします。PR とリリースの CI でも確かめ、見つかったら CI を失敗させます（リリースは作られません）。

エラーになったら、次のいずれかの方法で、図を 1 ページに収まる大きさにしてください。

- 図を分割する（1 つの図に載せる要素を減らし、複数の図に分ける）
- 図を再構成する（Mermaid なら `flowchart TD` と `flowchart LR` を切り替えて向きを変える、要素の並べ方を見直す）
- Mermaid ではなく、他のツールで作った一般の画像（PNG、JPEG、SVG）にして、ページに収まる大きさで描く

図が画像（PNG や JPEG）のときは、中の文字を調べられないため、PDF を見て確かめてください。

### 記事の順番の制御

- **`config/articles.yml` にファイル名を書いた場合**: そのファイルに記載されたファイル名の順番で記事が設定されます。書かれていない記事は本に入らないため、記事を追加したら、ここにもファイル名を書き足してください。
- **`config/articles.yml` を削除した場合、またはファイル名を書いていない（コメントだけの）場合**: `articles/` ディレクトリ内のファイルがアルファベット順で自動設定されます。テンプレートの `config/articles.yml` は、コメントだけの状態です。

`config/articles.yml` に書いたファイルが `articles/` にない、`.md` ではない、または重複しているときは、意図しない本ができないよう、ビルドや `yarn generate` をエラーで止めます。エラーのメッセージに、何番目の項目がなぜ誤りかが出ます。

`config/articles.yml` の記述例：

```yml
# 記事の順番を制御するファイル（オプション）
# このファイルを削除すると、articles ディレクトリ内のファイルがアルファベット順で自動設定されます。
# 記事ファイルのファイル名のみを記載してください（パスは不要）。
- your_chapter.md
- another_chapter.md
```

## 編集作業向けの自動生成ファイル

次のファイルが自動生成対象です。これらは編集者が対象であり、執筆者は対応不要です。

- **`book/manuscripts/generated/index.md`**（目次）: 各記事の `title` を一覧化します。
- **`book/manuscripts/generated/authors.md`**（著者紹介）: 各記事の `author` と `profile` を集約します。
- **`book/manuscripts/generated/colophon.md`**（奥付）: `book.yml` から生成します。

`yarn build` / `yarn build:press` 実行時は、自動生成ファイルを毎回再生成します。

自動生成ファイルだけを更新したい場合は、次のコマンドを実行します。

```shell
yarn generate
```

自動生成したファイルを手動編集したい場合は、次のコマンドで `generated/` から `edited/` へコピーします。

```shell
yarn edit
```

`edited/index.md` などが存在する場合、PDF ビルド時は `generated/` より `edited/` が優先されるため、再生成とのコンフリクトを避けられます。

`yarn edit` は、`edited/` にすでにあるファイルを上書きしません。記事や `book.yml` を変えたあとで、手動編集したファイルを捨てて作り直したいときは、次のコマンドで上書きします。

```shell
yarn edit:force
```

### entry.yml の構成設定

本の構成順（`vivliostyle.config.js` の `entry`）は [book/manuscripts/config/entry.yml](book/manuscripts/config/entry.yml) で定義します。

`type` には次の固定値を使います。

- `generated`: 自動生成ファイル（`id: index | authors | colophon`）
- `page`: 任意ページ（`title` と `file` が必要）
- `articles`: 記事一覧（`articles.yml` または `articles/` の自動検出）

`toc` フィールドで「目次ページ（generated/index.md）に表示する・しない」を制御できます。省略したときは `true`（表示する）です。

項目の綴りや `type` が違う、`toc` が `true` か `false` ではない、`page` に `title` や `file` がない、`file` のファイルがないなど、正しくない項目があるときは、何番目の項目かと理由を出して、ビルドや `yarn generate` をエラーで止めます。`entry.yml` がないときや、項目が書かれていない（コメントだけの）ときは、下の例と同じ既定の構成を使います。

```yaml
- type: generated
  id: index
  toc: false

- type: page
  title: はじめに
  file: pages/preface.md
  toc: true

- type: articles
  toc: true

- type: generated
  id: authors
  toc: false

- type: generated
  id: colophon
  toc: false
```

### 著者紹介のテンプレート設定

[book/manuscripts/config/book.yml](book/manuscripts/config/book.yml) で、著者紹介の出力フォーマットを変更できます。

- `{author}`: 著者名
- `{title}`: 記事タイトル（同じ著者が複数執筆している場合は読点区切り）
- `{profile}`: プロフィール文

```yaml
profile_template: |
  ### {author}（{title}）

  {profile}
```

### 奥付の設定

奥付（`generated/colophon.md`）の見出しと著作権表示には、[book/manuscripts/config/book.yml](book/manuscripts/config/book.yml) の `title` と `author` を使います。そのほか、次の項目を設定できます。

- `edition_history`: 版の履歴（自由文）。YAML ブロックスカラー `|` で複数行を書けます。書いた改行のとおりに、奥付でも改行します。省略したときは「初版」です。
- `colophon_rows`: 奥付の行（`label` と `value` の組みの配列）。行を自由に追加・変更・削除できます。
- `copyright_year`: 著作権表示の年（例: `2023`）。`© 2023 著者` のように出力します。空のときは年を出しません。

`book.yml` に、綴りの違う項目（`auther` など）や、形の違う値（配列でない `colophon_rows` など）があるときは、理由を出して、ビルドや `yarn generate` をエラーで止めます。

`colophon_rows` の `label` と `value` は、HTML として書き出します（エスケープしません）。そのため、電子版でリンクにしたい連絡先などは、`<a>` タグで書けます。`<` や `&` を文字として出したいときは、`&lt;` や `&amp;` と書いてください。

```yaml
edition_history: |
  2023年5月15日 初版
  2023年6月15日 第二版
colophon_rows:
  - label: 発行
    value: ゆめみより製作委員会
  - label: 連絡先
    value: <a href="https://x.com/yumemiinc">https://x.com/yumemiinc</a>
copyright_year: 2023
```

### 目次の記事表示テンプレート

[book/manuscripts/config/book.yml](book/manuscripts/config/book.yml) の `articles_toc` で、目次ページにおける記事の表示文字列を変更できます。

- `{title}`: 記事タイトル
- `{author}`: 著者名
- `{file}`: 拡張子なしファイル名

`title` は front matter に無い場合、記事内の最初の H1 を使い、それも無ければファイル名を使います。

```yaml
articles_toc: |
  {title}({author})
```

## 文章校正

校正ツール [textlint](https://textlint.github.io/) を利用して、文章校正ができます。なお、この lint ツールの使用は任意です。書き方で悩んだ・校正したい場合など、必要に応じて導入してください。

### ルール

次のルールを導入しています。

- preset-ja-spacing
  - 日本語周りにおけるスペースの有無を決定する
- preset-ja-technical-writing
  - 技術文書向けの textlint ルールプリセット
- textlint-rule-spellcheck-tech-word
  - WEB+DB 用語統一ルールベースの単語チェック
  - （deprecated になっているので置き換えたい）
- Rules for TechBooster
  - TechBooster の [ルール](https://github.com/TechBooster/ReVIEW-Template/tree/master/prh-rules) を使用しています。
  - iOS に関するルールはほとんどないので適宜追加してください。

その他、スペルチェックのルール `textlint-rule-spellchecker` がありますが、エディターのスペルチェックと競合しやすいので、今回は追加していません。VS Code を利用している場合は、プラグイン [Code Spell Checker](https://marketplace.visualstudio.com/items?itemName=streetsidesoftware.code-spell-checker) を追加すれば、スペルチェックが行われます。

### ローカル環境で実行する

```shell
make lint
```

### PR で確かめる

PR で原稿（`book/manuscripts/` の Markdown）を変更すると、GitHub Actions が変更した原稿を textlint にかけます（[textlint-on-pr.yml](.github/workflows/textlint-on-pr.yml)）。

- 指摘は、PR の「Files changed」の該当する行に注釈で表示されます。注釈は表示される数に上限があるため、すべての指摘は、ワークフローの実行結果のページ（Summary）に表で出ます。
- textlint の使用は任意のため、指摘があっても CI は失敗しません。直すかどうかは著者が決めてください。
- `.textlintignore` に書いたファイルは対象外です。

### VS Code + Node.js で実行する

ローカルに Node.js 環境がある場合は、VS Code のプラグイン `taichi.vscode-textlint` を導入することで、ファイル保存時に textlint が実行されます。

### VS Code + Docker で実行する

VS Code にプラグイン [Dev Containers](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers) を追加します。コマンドパレット（ショートカットキー Command + Shift + P）を開いて、`Remote-Containers: Reopen in Container` を実行します。コンテナーが立ち上がったら、執筆を始めてください。ファイル保存時に textlint が自動実行されます。ただし、Docker を利用する場合は、ライセンスに注意して利用してください。

### 無効

あるファイルを textlint の対象から外したい場合は `.textlintignore` にそのファイルを追加してください。また、ファイル内の特定の文章に対してルールを無効にしたい場合は、次のように記述してください。

```text
<!-- textlint-disable -->

textlint を無効にしたい文章をここに書く

<!-- textlint-enable -->
```

## ローカル環境の Node.js でビルドする

ローカル環境に Node.js がインストールされている場合は、Docker を使わずにビルドできます。

### 準備

次のコマンドで、ビルドに必要なツールをローカル環境にインストールします。

```shell
yarn install
```

Yarn は [Yarn Switch](https://yarnpkg.com/getting-started) でインストールしてください。Yarn Switch は、`package.json` の `packageManager` に書かれた版の Yarn を使います。

```shell
curl -fsSL https://repo.yarnpkg.com/install | bash
```

Yarn の本体はリポジトリの `.yarn/releases/` にも含まれているため、Yarn Switch を入れずに `node .yarn/releases/yarn-<版>.cjs install` のように直接実行することもできます。

Node.js 24 以降では、scripts 配下の TypeScript ファイルも Node の組み込み TypeScript 実行でそのまま扱えます。追加のトランスパイラや `ts-node` は不要です。

### 実行

- `yarn start` : pdf を生成して開く（`make run` 相当）
- `yarn preview` : ブラウザで組版をプレビューする（次の節）
- `yarn generate` : 原稿ファイルを自動生成（`make generate` 相当）
- `yarn new:article <ファイル名>` : 新しい記事のひな形を作る（`make new_article name=<ファイル名>` 相当）
- `yarn edit` : 手動編集用に自動生成ファイルを `edited/` にコピー（`make edit` 相当）
- `yarn edit:force` : `edited/` のファイルを上書きして、自動生成ファイルをコピーし直す（`make edit_force` 相当）
- `yarn lint` : textlint を実行（`make lint` 相当）
- `yarn build` : pdf を生成（`make pdf` 相当）
- `yarn build:press` : プレス版の pdf を生成（`make pdf_press` 相当）
- `yarn build:press:outline` : 文字をアウトライン化したプレス版の pdf を生成（`make pdf_press_outline` 相当。Ghostscript が必要）
- `yarn check:press` : プレス版の pdf がモノクロ印刷の入稿に使えるかを検査する
- `yarn check:press:outline` : 文字をアウトライン化したプレス版の pdf を検査する
- `yarn check:text-size` : 電子版 pdf に、縮めすぎて読めない図の文字（4pt 未満）がないかを確かめる
- `yarn check:glyphs` : pdf に、豆腐（□）で表示される文字がないかを確かめる（既定は電子版。引数で pdf のパスを指定できる）
- `yarn verify` : 電子版とプレス版の pdf を生成して、CI と同じ検査をする（`make verify` 相当）
- `yarn cover` : 電子版 pdf と表紙画像を結合する（`make cover` 相当）
- `yarn open` : pdf を開く（`make open` 相当）
- `yarn clean` : 生成した pdf と自動生成ファイルを削除（`make clean_pdf` 相当。`make clean` は、さらに node_modules と Docker イメージも削除します）
- `yarn clean:edited` : 手動編集用の `edited/` を削除（`make clean_edited` 相当）

### プレビュー

次のコマンドで、PDF を作らずに、ブラウザ（Vivliostyle Viewer）で組版を確かめられます。原稿を保存すると、プレビューに反映されます。終わるときは Ctrl+C を押します。

```shell
yarn preview
```

- 目次・著者紹介・奥付（自動生成ファイル）は、起動したときに 1 回だけ作ります。記事の追加や front matter、`book.yml`・`entry.yml`・`articles.yml` を変えたときは、止めてから起動し直してください。
- PDF と細部が異なることがあります。入稿の前には、`yarn build` で作った PDF を確かめてください。

## セキュリティ対策

ローカルおよび CI で、[@aikidosec/safe-chain](https://github.com/AikidoSec/safe-chain) を利用して、npm パッケージの安全性を確認できます。

### ローカル環境

[@aikidosec/safe-chain](https://github.com/AikidoSec/safe-chain) の README にしたがって、ローカル環境にインストールしてください。なお、Docker を利用される場合は、安全確認したパッケージがインストールされるので原則的に対応不要です。

### CI

依存に関わるファイル（`package.json`、ロックファイル、`.yarnrc.yml` など）を変更した PR が作成されたら、GitHub Actions でパッケージが確認されます（[aikidosec-safe-chain.yml](.github/workflows/aikidosec-safe-chain.yml)）。使うパッケージマネージャーは、`package.json` の `packageManager`、なければロックファイルから判定します。通信が切れるなどしてインストールに失敗したときは、3 回まで試します。

Actions で利用する `@aikidosec/safe-chain` は、バージョンとインストーラーの SHA-256 を固定しています。月に一度、[update-safe-chain.yml](.github/workflows/update-safe-chain.yml) が新しいバージョンを調べ、公開から 7 日たったバージョンがあれば、そのバージョンで検査が通ることを確かめてから、更新の PR を作ります。

- PR をマージする前に、PR にある変更点とリリースノートを読み、`@aikidosec/safe-chain` 自身の安全性を確かめてください。
- この PR は GitHub Actions が作るため、PR の CI は自動では動きません。CI も動かしたいときは、PR を閉じて開き直してください。
- Actions タブの「Update AikidoSec Safe Chain」から、手動で実行することもできます。
- PR を作るには、「執筆エントリー」と同じく、Settings > Actions > General > Workflow permissions で「Allow GitHub Actions to create and approve pull requests」を有効にしてください。

## ライセンス

このプロジェクトは MIT ライセンスの下で公開されています。

### 注意事項

- このリポジトリの MIT ライセンスには、ゆめみの紹介文は含まれません。
