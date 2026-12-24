#!/usr/bin/env bash
# 参加表明用のドラフト PR を作成する。
# 作業中のブランチやファイルに影響しないよう、GitHub API 経由でブランチとコミットを作成する。
# --proxy を付けると、ほかの人の参加表明を代理で作る。参加する人は --name と --login で指定し、GitHub アカウントがなければ --name だけでよい。
# --article を付けると、記事のひな形（yarn new:article と同じもの）を入れたコミットにする。付けないと空コミットにする。
#
# 使い方:
#   .github/scripts/create-entry-pr.sh [--proxy] [--login <参加する人の GitHub ID>] [--name <表示名>] [--message <ひとこと>] [--article <記事のファイル名>] [--title <記事のタイトル>] [--repo <owner/repo>] [--base <ブランチ>]
#
# 必要なもの:
#   - GitHub CLI (gh) と、対象リポジトリへの書き込み権限を持つ認証情報（GH_TOKEN または gh auth login）
#   - --article を付けるときは、Node.js と yarn install で入れた依存

set -euo pipefail

PROXY=""
LOGIN=""
# PR を作る人（既定は gh の認証情報の人）。GitHub Actions のトークンでは調べられないため、ワークフローから渡す。
ACTOR=""
NAME=""
MESSAGE=""
ARTICLE=""
ARTICLE_TITLE=""
REPO=""
BASE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --proxy) PROXY=1; shift ;;
    --login) LOGIN="$2"; shift 2 ;;
    --actor) ACTOR="$2"; shift 2 ;;
    --name) NAME="$2"; shift 2 ;;
    --message) MESSAGE="$2"; shift 2 ;;
    --article) ARTICLE="$2"; shift 2 ;;
    --title) ARTICLE_TITLE="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --base) BASE="$2"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "エラー: 不明な引数です: $1" >&2; exit 1 ;;
  esac
done

# 前後の空白と、GitHub ID の先頭の @ を除く
LOGIN=$(printf '%s' "$LOGIN" | sed -E 's/^[[:space:]]*@?//; s/[[:space:]]+$//')
NAME=$(printf '%s' "$NAME" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
if [ -n "$PROXY" ] && [ -z "$LOGIN" ] && [ -z "$NAME" ]; then
  echo "エラー: 代理で作るときは、参加する人の表示名（--name）か GitHub ID（--login）を指定してください。" >&2
  exit 1
fi

# 拡張子と、入力欄に紛れた前後の空白を除く。使えない文字は new-article.ts が確かめる。
ARTICLE_NAME=$(printf '%s' "$ARTICLE" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//; s/\.md$//')
if [ -n "$ARTICLE_TITLE" ] && [ -z "$ARTICLE_NAME" ]; then
  echo "エラー: --title を使うときは、--article で記事のファイル名も指定してください。" >&2
  exit 1
fi

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
if [ -n "$ARTICLE_NAME" ] && { ! command -v node > /dev/null || [ ! -d "${ROOT}/node_modules/yaml" ]; }; then
  echo "エラー: 記事のひな形を作るには、Node.js と依存が必要です。yarn install を実行してから、もう一度実行してください。" >&2
  exit 1
fi

if [ -z "$REPO" ]; then
  REPO=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
fi
if [ -z "$BASE" ]; then
  BASE=$(gh api "repos/${REPO}" --jq .default_branch)
fi
if [ -z "$ACTOR" ]; then
  ACTOR=$(gh api user --jq .login)
fi
if [ -z "$LOGIN" ] && [ -z "$PROXY" ]; then
  LOGIN="$ACTOR"
elif [ -n "$LOGIN" ]; then
  # GitHub ID に使えない文字は、API の URL に入れる前に断る。
  if ! printf '%s' "$LOGIN" | grep -Eq '^[A-Za-z0-9-]+$' \
    || ! CANONICAL_LOGIN=$(gh api "users/${LOGIN}" --jq .login 2> /dev/null); then
    echo "エラー: GitHub ID（${LOGIN}）が見つかりません。綴りを確かめてください。" >&2
    exit 1
  fi
  # 大文字と小文字の違いで、本人を別の人とみなさないよう、登録されている表記にそろえる。
  LOGIN="$CANONICAL_LOGIN"
fi

# 一人で複数の記事を書く場合があり、また PR を閉じてもブランチは残るため、日時を付けて毎回別のブランチにする。
# 同じ参加者のオープンな PR があっても重複とはみなさず、新しい PR を作成する。
# entry/<ID>/<日時> にすると、既存の entry/<ID> ブランチと Git の ref として共存できないため、ハイフンでつなぐ。
# 参加する人の GitHub ID がなければ、代理で作る人の ID を使う（表示名は、ブランチ名に使えない文字を含むことがあるため）。
BRANCH="entry/${LOGIN:-$ACTOR}-$(TZ=Asia/Tokyo date +%Y%m%d-%H%M%S)"

if [ -z "$LOGIN" ]; then
  TITLE="[エントリー] ${NAME}"
  WHO="${NAME}"
elif [ -n "$NAME" ]; then
  TITLE="[エントリー] ${NAME} (@${LOGIN})"
  WHO="@${LOGIN}（${NAME}）"
else
  TITLE="[エントリー] @${LOGIN}"
  WHO="@${LOGIN}"
fi

# ベースブランチの最新コミットに重ねる。記事がなければ同じツリーのままにして、空コミットにする。
BASE_SHA=$(gh api "repos/${REPO}/git/ref/heads/${BASE}" --jq .object.sha)
TREE_SHA=$(gh api "repos/${REPO}/git/commits/${BASE_SHA}" --jq .tree.sha)

if [ -n "$ARTICLE_NAME" ]; then
  # ローカルのブランチが古くてもベースブランチに合わせられるよう、必要なファイルだけを一時ディレクトリに取り出して作る。
  # 同じ名前の記事があるなどのエラーは、GitHub に何かを作る前に、ここで止まる。
  WORK_DIR=$(mktemp -d)
  trap 'rm -rf "$WORK_DIR"' EXIT
  mkdir "${WORK_DIR}/articles" "${WORK_DIR}/config"
  gh api "repos/${REPO}/git/trees/${BASE_SHA}?recursive=1" --jq '.tree[].path' > "${WORK_DIR}/paths"
  if grep -Fxq -- "book/manuscripts/articles/${ARTICLE_NAME}.md" "${WORK_DIR}/paths"; then
    : > "${WORK_DIR}/articles/${ARTICLE_NAME}.md"
  fi
  if grep -Fxq "book/manuscripts/config/articles.yml" "${WORK_DIR}/paths"; then
    gh api "repos/${REPO}/contents/book/manuscripts/config/articles.yml?ref=${BASE_SHA}" \
      -H "Accept: application/vnd.github.raw+json" > "${WORK_DIR}/config/articles.yml"
  fi

  node "${ROOT}/scripts/new-article.ts" \
    --manuscripts-dir="$WORK_DIR" \
    --title="$ARTICLE_TITLE" \
    --author="${NAME:-$LOGIN}" \
    -- "$ARTICLE_NAME" > /dev/null

  # Git は空のディレクトリを記録できないため、画像のディレクトリには .gitkeep を置く。
  FILES=("articles/${ARTICLE_NAME}.md" "articles/images_${ARTICLE_NAME}/.gitkeep")
  : > "${WORK_DIR}/${FILES[1]}"
  # articles.yml に記事を並べている本では、ひな形を作るときにファイル名が書き足されている。
  if [ -f "${WORK_DIR}/config/articles.yml" ]; then
    FILES+=("config/articles.yml")
  fi
  # gh の -f と -F で配列を組み立てないのは、-f を先にすべて処理するため、混ぜると要素の対応がずれるから。
  TREE_SHA=$(node -e '
    const fs = require("node:fs")
    const [workDir, baseTree, ...files] = process.argv.slice(1)
    const tree = files.map((file) => ({
      path: `book/manuscripts/${file}`,
      mode: "100644",
      type: "blob",
      content: fs.readFileSync(`${workDir}/${file}`, "utf8"),
    }))
    console.log(JSON.stringify({ base_tree: baseTree, tree }))
  ' "$WORK_DIR" "$TREE_SHA" "${FILES[@]}" \
    | gh api "repos/${REPO}/git/trees" --input - --jq .sha)
  NOTES="- 原稿のひな形 \`book/manuscripts/articles/${ARTICLE_NAME}.md\` を作りました。このブランチ \`${BRANCH}\` で編集して、執筆を進めてください。
- 画像は \`book/manuscripts/articles/images_${ARTICLE_NAME}/\` に置いてください。
- ひな形のままの状態ではマージしないでください。"
else
  NOTES="- 空コミットのみの状態ではマージしないでください。
- 執筆を始めるときは、このブランチ \`${BRANCH}\` に原稿を追加してください。"
fi

if [ "$LOGIN" != "$ACTOR" ]; then
  NOTES="- @${ACTOR} が代理で作成しました。
${NOTES}"
fi

COMMIT_SHA=$(gh api "repos/${REPO}/git/commits" \
  -f message="参加表明: ${WHO}" \
  -f tree="$TREE_SHA" \
  -f "parents[]=${BASE_SHA}" \
  --jq .sha)

gh api "repos/${REPO}/git/refs" \
  -f ref="refs/heads/${BRANCH}" \
  -f sha="$COMMIT_SHA" > /dev/null

BODY=$(cat <<EOF
## 参加表明

${WHO} は、執筆に参加します。

## ひとこと

${MESSAGE:-（なし）}

## 補足

- この PR は進捗管理のための参加表明用ドラフト PR です。
${NOTES}
EOF
)

PR_URL=$(gh pr create \
  --repo "$REPO" \
  --base "$BASE" \
  --head "$BRANCH" \
  --draft \
  --title "$TITLE" \
  --body "$BODY")

# 参加する人の GitHub ID がなければ、代理で作る人を担当者にする。
ASSIGNEE="${LOGIN:-$ACTOR}"
# 担当者の設定は失敗しても PR 作成自体は成功しているため、警告のみとする
gh pr edit "$PR_URL" --repo "$REPO" --add-assignee "$ASSIGNEE" > /dev/null 2>&1 \
  || echo "警告: 担当者 @${ASSIGNEE} を設定できませんでした。" >&2

echo "参加表明 PR を作成しました: ${PR_URL}"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "参加表明 PR を作成しました: ${PR_URL}" >> "$GITHUB_STEP_SUMMARY"
fi
