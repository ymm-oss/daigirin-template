# ICC プロファイル

印刷入稿用 PDF（PDF/X-1a）の出力インテントに使う ICC プロファイルを置きます。設定は [book/vivliostyle.config.press.js](../vivliostyle.config.press.js) の `pdfPostprocess.pdfx.outputIntent` です。

## JapanColor2001Coated.icc

- 内容: Japan Color 2001 Coated（日本のコート紙のオフセット印刷の標準的な印刷条件）を表す CMYK プロファイル
- 著作権: Copyright 2002 Adobe Systems, Inc.（プロファイルの中の表示のまま）
- 出典: Adobe の ICC Profiles。以前の印刷入稿用 PDF の作成に使っていた [press-ready](https://github.com/vibranthq/press-ready) 4.0.3 の `assets/JapanColor2001Coated.icc` と同じファイル（改変していない）
- 使用許諾: Adobe の [ICC Profiles のバンドル使用許諾契約](https://www.adobe.com/support/downloads/iccprofiles/icc_eula_win_dist.html) と [エンドユーザー使用許諾契約](https://www.adobe.com/support/downloads/iccprofiles/icc_eula_win_end.html)

**このプロファイルを使う、またはこのリポジトリと一緒に配布する場合は、上記の Adobe の使用許諾契約に同意したものとします。** Adobe の使用許諾では、プロファイルを改変しないこと、Adobe の著作権表示を残すこと、プロファイルを ICC プロファイルの説明文字列（Japan Color 2001 Coated）で参照することなどが求められています。プロファイルは無保証で提供され、Adobe は一切の責任を負いません。

同人誌の印刷所（日光企画、緑陽社など）の入稿の案内では、PDF/X の出力インテントの指定は見つかりませんでした。そのため、日本で一般的で、以前の press-ready も使っていた Japan Color 2001 Coated を使っています。本文は K 版だけなので、出力インテントは印刷条件を示すラベルとして使われ、色の値は変わりません。

印刷所からプロファイルの指定があれば、そのファイルをこのディレクトリに置き、設定の `outputIntent` を書き換えてください。
