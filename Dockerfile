# Dev Container（.devcontainer/devcontainer.json）のイメージ
FROM node:24-alpine

# 依存はルート（/node_modules）に入れる。リポジトリは /workspaces の下にマウントされるため、
# そこに入れるとマウントで隠れる。ルートなら、Node.js が親のディレクトリをたどって見つける。
# Yarn は、.yarnrc.yml の yarnPath にあるリポジトリ内のリリースを node で直接実行する。
COPY package.json yarn.lock .yarnrc.yml ./
COPY .yarn/releases ./.yarn/releases
RUN YARN="$(sed -n 's/^yarnPath: *//p' .yarnrc.yml)" \
  && node "$YARN" install --immutable \
  && node "$YARN" cache clean

WORKDIR /workspaces/daigirin-template
