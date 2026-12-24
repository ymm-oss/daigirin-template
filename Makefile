# Environment variable

MAKEFILE_DIR := $(shell dirname $(realpath $(firstword $(MAKEFILE_LIST))))
MAKEFILE_PATH := $(MAKEFILE_DIR)/Makefile
DOCKER_COMPOSE_PATH := $(MAKEFILE_DIR)/docker-compose.yml
BOOK_DIR := $(MAKEFILE_DIR)/book
OUTPUT_DIR := $(BOOK_DIR)/output
BOOK_PATH := $(OUTPUT_DIR)/ebook.pdf

export TEXT_LINT_IMAGE_NAME=textlint
export TEXT_LINT_IMAGE_TAG=latest

## https://github.com/vivliostyle/vivliostyle-cli/pkgs/container/cli
VIVLIOSTYLE_CLI_IMAGE_NAME := ghcr.io/vivliostyle/cli
VIVLIOSTYLE_CLI_IMAGE_TAG := 11.6.1

ALL_DOCKER_IMAGES := $(TEXT_LINT_IMAGE_NAME) $(VIVLIOSTYLE_CLI_IMAGE_NAME)

# https://hub.docker.com/_/node
NODE_IMAGE_NAME := node
NODE_IMAGE_TAG := 24-alpine

DOCKER = \
	@$(MAKE) --no-print-directory prepare_docker && \
	docker

# Docker Compose は、docker のプラグイン（docker compose）があれば使い、なければ単体のコマンド（docker-compose）を使う。
DOCKER_COMPOSE = \
	@$(MAKE) --no-print-directory prepare_docker && \
	$(if $(shell docker compose version 2>/dev/null),docker compose,docker-compose) -f $(DOCKER_COMPOSE_PATH)

VIVLIOSTYLE_CLI = $(DOCKER) run \
	--rm \
	-v $(MAKEFILE_DIR):/local \
	-w /local/book \
	$(VIVLIOSTYLE_CLI_IMAGE_NAME):$(VIVLIOSTYLE_CLI_IMAGE_TAG) \

# Yarn は、.yarnrc.yml の yarnPath にあるリポジトリ内のリリースを node で直接実行する。
# コンテナに Corepack や Yarn Switch を入れずに、package.json の packageManager と同じ版を使うため。
YARN_RELEASE := $(shell sed -n 's/^yarnPath: *//p' $(MAKEFILE_DIR)/.yarnrc.yml)

NODE_RUN = $(DOCKER) run \
	--rm \
	-v $(MAKEFILE_DIR):/local \
	-w /local \
	$(NODE_IMAGE_NAME):$(NODE_IMAGE_TAG) \

# node_modules が yarn.lock より新しいかを、Yarn がインストールのときに書く状態ファイルの日時で確かめる。
# 中身が変わらないインストールでは Yarn が状態ファイルを書き直さないため、インストールしたあとに日時を更新する。
YARN_STATE := node_modules/.yarn-state.yml

# Commands

default: help

.PHONY: help
help:
	@## コマンド名とその直前のコメント行が出力されます。
	@## @see https://stackoverflow.com/a/35730928
	@awk '/^#/{c=substr($$0,3);next}c&&/^[[:alpha:]][[:alnum:]_-]+:/{print substr($$1,1,index($$1,":")),c}1{c=0}' $(MAKEFILE_LIST) | column -s: -t

.PHONY: run
## pdfを生成して開く
run: \
	pdf \
	open

# 依存（yarn.lock）を更新したあとに古いイメージを使い続けないよう、毎回ビルドする。変更がなければキャッシュが使われる。
.PHONY: lint
## textlintを実行
lint:
	$(DOCKER_COMPOSE) build --quiet lint
	$(DOCKER_COMPOSE) run --rm lint

.PHONY: install_node_modules
## node_modules が無いか、yarn.lock より古ければインストール
install_node_modules:
	$(NODE_RUN) sh -lc '[ $(YARN_STATE) -nt yarn.lock ] || { node $(YARN_RELEASE) install --immutable && touch $(YARN_STATE); }'

.PHONY: generate
## 原稿の自動生成（index.md, authors.md, colophon.md）
generate: install_node_modules
	$(NODE_RUN) node ./scripts/generate-manuscripts.cts

.PHONY: new_article
## 新しい記事のひな形を作る（make new_article name=記事のファイル名）
new_article: install_node_modules
	$(NODE_RUN) node ./scripts/new-article.cts $(name)

.PHONY: edit
## 自動生成ファイルを edited/ へコピーする
edit: generate
	$(NODE_RUN) node ./scripts/prepare-editable-manuscripts.cts

.PHONY: edit_force
## 自動生成ファイルを edited/ へコピーし、手動編集したファイルも上書きする
edit_force: generate
	$(NODE_RUN) node ./scripts/prepare-editable-manuscripts.cts --force

.PHONY: pdf
## pdfを生成
pdf:
	$(MAKE) generate
	$(VIVLIOSTYLE_CLI) build

.PHONY: pdf_press
## プレス版のpdfを生成
pdf_press:
	$(MAKE) generate
	$(VIVLIOSTYLE_CLI) build --config vivliostyle.config.press.js
	$(NODE_RUN) node ./scripts/remove-pdf-links.ts

# PR の CI と同じ検査を手元で行う。CI で失敗してから直す往復を減らすため。
.PHONY: verify
## 電子版と印刷入稿用のpdfを生成して、CIと同じ検査をする
verify:
	$(MAKE) pdf
	$(NODE_RUN) node ./scripts/check-text-size.ts
	$(NODE_RUN) node ./scripts/check-missing-glyphs.ts ./book/output/ebook.pdf
	$(MAKE) pdf_press
	$(NODE_RUN) node ./scripts/check-press-pdf.ts
	$(NODE_RUN) node ./scripts/check-missing-glyphs.ts ./book/output/press.pdf

# Ghostscript は Vivliostyle CLI のイメージに入っているものを使う（press-ready の依存として同梱されている）
.PHONY: pdf_press_outline
## 文字をアウトライン化したプレス版のpdfを生成（press-outline.pdf）
pdf_press_outline:
	$(MAKE) pdf_press
	$(MAKE) outline_press

# リリースの CI では、pdf_press で作った press.pdf を作り直さずに使うため、アウトライン化だけを分けている
.PHONY: outline_press
## 生成済みのプレス版のpdfから、文字をアウトライン化したpdfを生成
outline_press:
	$(DOCKER) run \
		--rm \
		-v $(MAKEFILE_DIR):/local \
		-w /local \
		--entrypoint node \
		$(VIVLIOSTYLE_CLI_IMAGE_NAME):$(VIVLIOSTYLE_CLI_IMAGE_TAG) \
		./scripts/outline-press-pdf.ts

.PHONY: open
## pdfを開く
open:
	open $(BOOK_PATH)

.PHONY: cover
## Docker内でカバー画像挿入スクリプトを実行
cover: install_node_modules
	$(NODE_RUN) node ./scripts/insert-cover-image.ts

.PHONY: clean
## 生成ファイルをすべて削除
clean: \
	clean_pdf \
	clean_docker

.PHONY: clean_pdf
## pdf関係の生成物を削除
clean_pdf:
	rm -rf $(OUTPUT_DIR)
	rm -rf $(BOOK_DIR)/manuscripts/generated

.PHONY: clean_edited
## 手動編集用ディレクトリを明示的に削除
clean_edited:
	rm -rf $(BOOK_DIR)/manuscripts/edited

.PHONY: clean_docker
## Docker関係の生成物を削除
clean_docker:
	rm -rf node_modules
	@for IMAGE in $(ALL_DOCKER_IMAGES) ; do \
		IMAGE_IDS=$$(docker images -q $$IMAGE); \
		if [ ! -z "$$IMAGE_IDS" ]; then \
			echo "Removing Docker image $$IMAGE"; \
			docker rmi $$IMAGE_IDS; \
		else \
			echo "Docker image $$IMAGE does not exist"; \
		fi; \
	done

# 利用者の環境を勝手に変えないよう、Docker のインストールは、ほかのコマンドから自動では行わない。
.PHONY: install_docker
## Docker と Colima を Homebrew でインストールする（macOS で Docker がないとき）
install_docker:
	@command -v brew >/dev/null 2>&1 || { \
		echo "Homebrew が見つかりません。https://brew.sh/ の手順でインストールしてから、もう一度実行してください。" >&2; \
		exit 1; \
	}
	brew install docker docker-compose colima

# Internal Commands

# Docker を使えるかを確かめる。起動していないときは、Colima が入っていれば起動する。
# Docker Desktop など、Colima 以外で動いている Docker はそのまま使う。
.PHONY: prepare_docker
prepare_docker:
	@command -v docker >/dev/null 2>&1 || { \
		echo "Docker が見つかりません。Docker Desktop などをインストールするか、macOS では make install_docker を実行してください（Homebrew で Docker と Colima を入れます）。" >&2; \
		exit 1; \
	}
	@docker info >/dev/null 2>&1 || { \
		if command -v colima >/dev/null 2>&1; then \
			colima start; \
		else \
			echo "Docker に接続できません。Docker が起動しているかを確かめてください（docker info でエラーの詳細を見られます）。" >&2; \
			exit 1; \
		fi; \
	}
