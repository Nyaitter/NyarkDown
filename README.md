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
    getCustomEmojiFormats: () => customEmojiFormats,
    customEmojiBaseUrl: 'https://example.com/emoji/',
    spoilerLabel: 'ネタバレを表示',
    copyLabel: 'コピー',
    copyIcon: '',
    alertLabels: { note: 'ノート', tip: 'ヒント', important: '重要', warning: '警告', caution: '注意' },
});

const html = renderer.renderNyarkDown('**太字** と [color=red]赤い文字[/color]', {
    allowMarkdown: true,
    allowContentDecorations: true,
});
```

設定はすべて省略できます。省略した項目は既定の動きになります。ユーザー解決を渡さない場合、メンションはリンクになりません。カスタム絵文字の一覧を渡さない場合、カスタム絵文字は変換されません。

カスタム絵文字の画像は、基底URLに絵文字IDと拡張子をつけたURLから読み込まれます。拡張子は既定で svg です。svg 以外の画像を使う絵文字は、getCustomEmojiFormats にIDと拡張子の対応を Map で渡して指定します。

文言とアイコンは、文字列のほかに、呼び出すたびに値を取得する関数でも渡せます。

## 書ける記法

### 記号の装飾

| 書き方 | 表示 |
| --- | --- |
| `**文**` | 太字 |
| `__文__` | 太字 |
| `*文*` | 斜体 |
| `~~文~~` | 打ち消し線 |
| `==文==` | ハイライト |
| `++文++` | 下線 |
| `||文||` | スポイラー |
| `^文^` | 上付き |
| `~文~` | 下付き |
| `` `文` `` | インラインコード |
| `[[文]]` | キーボード |
| `[文](URL)` | リンク |

装飾は重ねて書けます。記号の直前に `\` を書くと、その記号は装飾として扱われず、そのまま表示されます。

メンション、ハッシュタグ、絵文字も本文に書けます。

### コードの装飾

`[名前=値]文[/名前]` の形で書きます。値の要らない装飾は `[名前]文[/名前]` の形です。

| 書き方 | 表示 |
| --- | --- |
| `[color=red]文[/color]` | 文字の色 |
| `[size=1.5]文[/size]` | 文字の大きさ。1 が標準の相対指定 |
| `[weight=1.5]文[/weight]` | 文字の太さ。1 が標準の相対指定 |
| `[width=1.5]文[/width]` | 文字の横幅。1 が標準の相対指定 |
| `[spacing=0.2]文[/spacing]` | 字間 |
| `[leading=1.8]文[/leading]` | 行間。1 が標準の相対指定 |
| `[font=serif]文[/font]` | 書体。serif、sans、mono から選ぶ |
| `[ruby=よみ]文[/ruby]` | ルビ |
| `[dot]文[/dot]` | 傍点 |
| `[tip=説明]文[/tip]` | ホバーとタップで説明を表示 |
| `[outline=2 red]文[/outline]` | 輪郭。幅と色を指定 |
| `[glow=orange]文[/glow]` | 発光。色だけを指定 |
| `[shadow=gray]文[/shadow]` | 影。色だけを指定 |
| `[blur=2]文[/blur]` | ぼかし |
| `[opacity=0.5]文[/opacity]` | 透明度。0 から 1 |
| `[bg=yellow]文[/bg]` | 背景色 |
| `[highlight=yellow]文[/highlight]` | 背景色で目立たせる |
| `[grad=red blue]文[/grad]` | 文字のグラデーション。色を 2 つ指定 |
| `[wave]文[/wave]` | 波線の下線 |
| `[double]文[/double]` | 二重線の下線 |
| `[underline]文[/underline]` | 下線 |
| `[flip=x]文[/flip]` | 反転。x、y、xy、none から選ぶ |
| `[scale=1.5]文[/scale]` | 拡大縮小。1 が標準の相対指定 |
| `[skew=20]文[/skew]` | 傾斜。単位は度 |
| `[x=2]文[/x]` | 横の移動。単位は文字幅 |
| `[y=1]文[/y]` | 縦の移動。上方向が正 |
| `[rotate=45]文[/rotate]` | 回転。単位は度 |
| `[z=1]文[/z]` | 重なり順 |
| `[origin=center]文[/origin]` | 変形の中心 |
| `[shape=circle]文[/shape]` | 形。circle、round、none から選ぶ |
| `[blink=1]文[/blink]` | 点滅。単位は秒 |
| `[reveal=0.5]文[/reveal]` | 表示する割合。0 から 1 |
| `[hide]文[/hide]` | 隠す。場所も詰める |
| `[align=center]文[/align]` | 行揃え。left、center、right から選ぶ |
| `[vertical]文[/vertical]` | 縦書き |
| `[frame=red]文[/frame]` | 枠。色だけを指定 |
| `[indent=1]文[/indent]` | 段落の字下げ。単位は文字数 |

色は色名、`#ff9900` の形、色名に明るさの指定を続けた形で書けます。

名前は短く省略できます。正式名の前方一致が 1 つだけに定まる省略形だけが装飾として扱われ、定まらない省略形はそのまま表示されます。`[/]` は開いている装飾をすべて閉じます。

アタッチメントは `[attach=アタッチメントId]` で本文の位置に置けます。

### ブロックの記法

| 書き方 | 表示 |
| --- | --- |
| `# 文` から `###### 文` | 見出し |
| `- 文` | 箇条書きリスト |
| `1. 文` | 番号付きリスト |
| `- [ ] 文` と `- [x] 文` | タスクリスト |
| 表の行を `\|` で区切る | 表 |
| コードフェンス | コードブロック |
| `> 文` | 引用 |
| `---` | 水平線 |

コードブロックはフェンスの後に言語名を書くと、その言語として表示されます。コードブロックにはコピーボタンが付きます。

引用の先頭行にアラートの印を書くと、色付きの呼び出しブロックになります。

```md
> [!NOTE]
> 文
```

印は NOTE、TIP、IMPORTANT、WARNING、CAUTION の 5 種類です。

脚注は参照と定義で書きます。本文の末尾に脚注の一覧が付きます。

```md
本文[^1]

[^1]: 脚注の文
```

### 数式

`[math]…[/math]` の中は数式として組版されます。中では普通の文書の書き方を使います。

| 書き方 | 組版 |
| --- | --- |
| `(a+b)/(x-1)` | 分数 |
| `x^2` | 上付き |
| `a_n` | 下付き |
| `sqrt(x)` | ルート |
| `pi` `alpha` `beta` `theta` | ギリシャ文字 |
| `sum` `int` | Σ と ∫ |
| `<=` `>=` `!=` `->` | ≤、≥、≠、→ |

変換できない書き方は、そのままの文で表示されます。`[math]` の外では変換されません。

### 図形

`[draw]…[/draw]` の中は図形として描かれます。中には1行に1つずつ、図形のコマンドを書きます。

```md
[draw]
rect 10 10 120 60 fill=#ff9900
circle 170 40 24
line 10 100 190 100 ->
text 70 45 中央の文字
[/draw]
```

座標は左上が原点です。キャンバスの大きさは書かれた図形の範囲から決まります。

| コマンド | 書き方 | 内容 |
| --- | --- | --- |
| rect | `rect x y 幅 高さ` | 四角形 |
| circle | `circle x y 半径` | 円 |
| ellipse | `ellipse x y 横半径 縦半径` | 楕円 |
| line | `line x1 y1 x2 y2` | 直線 |
| polyline | `polyline x1 y1 x2 y2 …` | 折れ線 |
| polygon | `polygon x1 y1 x2 y2 …` | 多角形 |
| path | `path M x y L x y …` | パス。M、L、C、Q、A、Z などのパス記法 |
| text | `text x y 文字列` | 文字。行の残りがそのまま文字列になります |

各コマンドの後には属性を続けて書けます。

| 属性 | 書き方 | 内容 |
| --- | --- | --- |
| fill | `fill=色` | 塗りの色 |
| stroke | `stroke=色` | 線の色 |
| w | `w=数値` | 線の太さ |
| dash | `dash=4,2` | 破線 |
| opacity | `opacity=数値` | 透明度。0 から 1 |
| rotate | `rotate=数値` | 回転。単位は度 |
| scale | `scale=数値` | 拡大縮小。1 が標準の相対指定 |
| size | `size=数値` | text の文字の大きさ |
| 矢印 | `->` `<-` `<->` | 線の先端に矢印を付ける |

塗りと線の色には `fill=grad:色1:色2` の形で2色のグラデーションも書けます。色の書き方は装飾の色と同じです。

読み取れない行は飛ばされます。有効な図形が1つも無い場合は、そのままの文で表示されます。

## アニメーション

アニメーションは、動かす対象を object で定義し、animate で動きを書きます。

```md
[object=neko]ねこ[/object]
[animate=neko duration=500][x=2][/animate]
```

object の定義は `[object=名前]文[/object]` です。`[object=名前 /]` と書くと、定義した対象をもう一度置けます。配置した対象はすべて同じ状態を共有します。定義より前に参照を置くこともできます。

animate は `[animate=名前 オプション]動き[/animate]` の形で、本文の先頭から順に実行されます。中には装飾コードだけを書き、書いた状態が到達点になります。装飾を閉じる書き方をすると、その装飾は標準の状態へ戻ります。

| オプション | 既定値 | 内容 |
| --- | --- | --- |
| duration | 0 | 動く時間。単位はミリ秒 |
| delay | 0 | 始まるまでの待ち時間。単位はミリ秒 |
| ease | ease | 動き方。linear、ease、ease-in、ease-out、ease-in-out、step から選ぶ |
| loop | 1 | 繰り返す回数。inf で無限に繰り返す |
| alternate | 0 | 1 にすると往復する |

動かせる装飾は、コードの装飾の一覧にあるものすべてです。数値と色はなめらかに移り変わります。それ以外は動きの終わりに切り替わります。hide を外す動きだけは、動きの始まりで切り替わります。

対象を最初から隠すときは、定義の中身を hide で囲みます。

```md
[object=msg][hide]やあ[/hide][/object]
[animate=msg duration=300][/hide][x=1][/animate]
```

### アニメーションの接続

変換でアニメーションを有効にし、表示した要素へ接続すると動き始めます。

```js
import { attachNyarkDownAnimation, observeNyarkDownVisibility } from 'nyarkdown';

const html = renderer.renderNyarkDown(source, {
    allowMarkdown: true,
    allowContentDecorations: true,
    allowAnimations: true,
});

element.innerHTML = html;
const controller = attachNyarkDownAnimation(element, {
    reducedMotion: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
});
const unobserve = observeNyarkDownVisibility(element, controller);
controller.start();
```

接続した時点で初期状態が付きます。controller には start、pause、resume、stop、destroy、setReducedMotion があります。stop は初期状態へ戻します。destroy は接続を終わらせます。

observeNyarkDownVisibility は、要素が画面の外にある間は止め、画面へ戻ると再開します。返り値の関数を呼ぶと監視を終わらせます。

要素を破棄するときは destroy を呼んでください。再表示するときは、前の controller を destroy してから接続し直します。

動きを減らす設定では、すべての動きの到達点が即時に付きます。同時に再生できるアニメーションはページ全体で 20 件までで、超えた分は空きが出るまで開始を待ちます。

接続しない表示では、アニメーションのない静かな本文として表示され、hide も効きません。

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
| unclosed-object | object が閉じられていない |
| unclosed-animate | animate が閉じられていない |
| unclosed-math | math が閉じられていない |
| unclosed-draw | draw が閉じられていない |
| object-limit | object の定義が上限を超えた |
| animate-limit | animate が上限を超えた |
| invalid-obj-id | object の名前が無効 |

## countEffectiveCharacters

```js
import { countEffectiveCharacters } from 'nyarkdown';

const count = countEffectiveCharacters('[color=red]赤い文字[/color]');
```

本文の有効文字数を返します。括弧の装飾コードは、コード分の合計文字数の 1/3 を切り上げて数えます。省略形で書かれたコードは正式名で書いた場合の長さで数えます。Markdown の記号、リンクの URL、アタッチメント参照、脚注のラベル、ルビの読み、tip の文は数えず、表示される中身のテキストを数えます。コードブロックとインラインコードの中身は数えます。

## expandAbbreviatedTags

```js
import { expandAbbreviatedTags } from 'nyarkdown';

const expanded = expandAbbreviatedTags('[col=red]赤い文字[/col]');
```

省略形で書かれたコードの名前を正式名へ書き直した本文を返します。解決できない省略形はそのまま残ります。書き直しても描画結果は変わりません。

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
