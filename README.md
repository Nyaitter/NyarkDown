# NyarkDown

NyarkDown は、Nyaitter の本文記法を安全な HTML へ変換するライブラリです。制限付き Markdown と Nyaitter 独自の装飾コードに対応し、変換結果は文字列として返ります。

## 導入

```sh
nap get Nyaitter/NyarkDown
```

npm からも導入できます。

```sh
npm install nyarkdown
```

スタイルは `dist/nyarkdown.css` に同梱されています。変換した HTML を表示するページで読み込んでください。

## 使い方

```js
import { createNyarkDownRenderer } from 'nyarkdown';

const renderer = createNyarkDownRenderer({
    resolveUserById: (id, userCache) => users.get(id),
    resolveUserByHandleId: (handleId, userCache) => users.getByHandleId(handleId),
    getEmojiSetting: () => 'twemoji',
    getCustomEmojiSet: () => customEmojiSet,
    customEmojiBaseUrl: 'https://example.com/emoji/',
    spoilerLabel: 'ネタバレを表示',
    copyLabel: 'コピー',
    copyIcon: '',
});

const html = renderer.renderNyarkDown('**太字** と [color=red]赤い文字[/color]', {
    allowMarkdown: true,
    allowContentDecorations: true,
});
```

設定はすべて省略できます。省略した項目は既定の動きになります。ユーザー解決を渡さない場合、メンションはリンクになりません。カスタム絵文字の一覧を渡さない場合、カスタム絵文字は変換されません。

文言とアイコンは、文字列のほかに、呼び出すたびに値を取得する関数でも渡せます。

## renderNyarkDown のオプション

| オプション | 既定値 | 内容 |
| --- | --- | --- |
| allowMarkdown | false | 制限付き Markdown を有効にする |
| editorSyntax | false | 記法をエディタ向けの表示にする |
| allowContentDecorations | false | 装飾コードを有効にする |
| codeBlockChrome | true | コードブロックに言語名とコピーボタンを付ける |
| renderAttachment | null | アタッチメント要素の描画を引き受ける関数 |
| allowAnimations | false | アニメーションを有効にする |
| userCache | 空の Map | メンション解決に使うユーザーキャッシュ |

## validateNyarkDown

```js
const problems = renderer.validateNyarkDown('[color=notacolor]x[/color]');
```

構文として無効な箇所と、制限を超えた定義を、位置と種別の一覧で返します。本文の入力中に注意を表示する用途に使います。表示用の変換には使いません。

返る種別は次のとおりです。

| 種別 | 内容 |
| --- | --- |
| invalid-decoration-value | 装飾の値が無効 |
| decoration-limit | 装飾の数が上限を超えた |
| unknown-tag | 解決できないタグ名 |
| ambiguous-tag | 省略形が複数の候補に一致する |
| unclosed-tip | tip が閉じられていない |
| tip-multiline | tip の中身が複数行にわたる |
| nested-tip | tip が入れ子になっている |
| attach-id-too-long | アタッチメントId が上限を超えた |

## ユーティリティ

タグ名の解決とアタッチメント参照の取得、Markdown リンク用 URL の検証を公開しています。

```js
import {
    resolveBracketTagName,
    resolveStandaloneTagName,
    createAttachElementRegex,
    findAttachReferences,
    getSafeLinkUrl,
    BRACKET_TAG_NAMES,
    STANDALONE_TAG_NAMES,
    ATTACH_ID_MAX_LENGTH,
} from 'nyarkdown';
```
