# ICC プロファイル

印刷入稿用 PDF（PDF/X-1a）の出力インテントに使う ICC プロファイルを置きます。設定は [book/vivliostyle.config.press.js](../vivliostyle.config.press.js) の `pdfPostprocess.pdfx.outputIntent` です。

## FOGRA39L_coated.icc

- 内容: ISO 12647-2 のコート紙のオフセット印刷（FOGRA39）の印刷条件を表す CMYK プロファイル
- 出典: [colord](https://github.com/hughsie/colord) の `data/profiles/FOGRA39L_coated.iccprofile.xml` から作られたもの。Debian の `colord-data` パッケージ（1.4.8-3）の `/usr/share/color/icc/colord/FOGRA39L_coated.icc` を取り出した
- ライセンス: [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)（Debian の [debian/copyright](https://sources.debian.org/src/colord/sid/debian/copyright/) の `data/profiles/*`）

同人誌の印刷所（日光企画、緑陽社など）の入稿の案内では、PDF/X の出力インテントの指定は見つかりませんでした。そのため、再配布できるプロファイルを同梱しています。本文は K 版だけなので、出力インテントは印刷条件を示すラベルとして使われ、色の値は変わりません。

印刷所からプロファイル（Japan Color 2001 Coated など）の指定があれば、そのファイルをこのディレクトリに置き、設定の `outputIntent` を書き換えてください。プロファイルのライセンスによっては、リポジトリを公開する場合に同梱できないことがあります。
