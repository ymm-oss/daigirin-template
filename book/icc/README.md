# ICC プロファイル

印刷入稿用 PDF（PDF/X-1a）の出力インテントに使う ICC プロファイルを置きます。設定は [book/vivliostyle.config.press.js](../vivliostyle.config.press.js) の `pdfPostprocess.pdfx.outputIntent` です。

## JapanColor2011Coated.icc

- 内容: Japan Color 2011 Coated（日本のコート紙のオフセット印刷の標準的な印刷条件。ISO 12647-2:2004 の用紙タイプ 1）を表す CMYK プロファイル
- 提供: 一般社団法人日本印刷産業機械工業会（JPMA）
- 著作権: X-Rite, Inc.
- 出典: ICC（International Color Consortium）の [Profile Registry](https://registry.color.org/profile-registry/JapanColor2011Coated)（改変していない）
- 使用許諾（出典のページの記載）: 使用、PDF への埋め込み、交換、共有に制限はありません。ただし、X-Rite の書面による許可なしに、改変と販売（単体でも、商用の製品に組み込む場合でも）はできません。

**このファイルを書き換えないでください。** リポジトリの [LICENSE](../../LICENSE)（MIT License）は、このファイルには適用されません。

同人誌の印刷所（日光企画、緑陽社など）の入稿の案内では、PDF/X の出力インテントの指定は見つかりませんでした。そのため、日本の標準的な印刷条件を表し、再配布が認められている Japan Color 2011 Coated を使っています。本文は K 版だけなので、出力インテントは印刷条件を示すラベルとして使われ、色の値は変わりません。

印刷所からプロファイルの指定があれば、そのファイルをこのディレクトリに置き、設定の `outputIntent` を書き換えてください。
