import assert from 'node:assert/strict';
import test from 'node:test';
import { countEffectiveCharacters } from '../src/index.js';

const count = (source) => countEffectiveCharacters(source);

test('アンダースコアは装飾記号として数えない', () => {
    assert.equal(count('__太字__'), 6);
    assert.equal(count('**太字**'), 2);
});

test('プレーンなテキストはそのまま数える', () => {
    assert.equal(count('こんにちは'), 5);
    assert.equal(count(''), 0);
    assert.equal(count('あ\nい'), 3);
    assert.equal(count('あ\n\nい'), 2);
    assert.equal(count('あ\r\nい'), 3);
    assert.equal(count('😀'), 2);
    assert.equal(count('&amp;'), 1);
    assert.equal(count('a &amp; b'), 5);
});

test('装飾コードは 1/3 だけ数え、中身は全て数える', () => {
    assert.equal(count('[color=red]あ[/color]'), 8);
    assert.equal(count('[col=red]あ[/]'), 6);
    assert.equal(count('[col=red]あ[/col]'), 8);
    assert.equal(count('[size=2]あいう[/size]え'), 9);
    assert.equal(count('[grad=red blue]あ[/grad]'), 9);
    assert.equal(count('[highlight=yellow]あ[/highlight]'), 11);
    assert.equal(count('[underline]あ[/underline]'), 9);
    assert.equal(count('[hide]隠し[/hide]表示'), 9);
    assert.equal(count('あ[/]い'), 3);
});

test('装飾コードは合計文字数の 1/3 を切り上げて数える', () => {
    assert.equal(count('[x=1]あ[/x]'), 4);
    assert.equal(count('あ[color=red]い[/color]う[size=2]え[/size]'), 16);
    assert.equal(count('[color=red]あ[/color]\n\n[size=2]い[/size]'), 14);
});

test('省略形は正式名で書いた場合と同じ文字数になる', () => {
    assert.equal(count('[si=2]あ[/si]'), count('[size=2]あ[/size]'));
    assert.equal(count('[col=red][b]あ[/b][/col]'), count('[color=red][b]あ[/b][/color]'));
    assert.equal(count('[att=abc]'), count('[attach=abc]'));
    assert.equal(count('[mat]x+1[/mat]'), count('[math]x+1[/math]'));
    assert.equal(count('[obj=a]中身[/obj]'), count('[object=a]中身[/object]'));
});

test('解決できない装飾コードはテキストとして数える', () => {
    assert.equal(count('[r=2]あ[/r]'), 10);
    assert.equal(count('[color=notacolor]あ[/color]'), 21);
    assert.equal(count('[foo=1]あ[/foo]'), 14);
});

test('対マーカーは数えず中身だけを数える', () => {
    assert.equal(count('**太字**'), 2);
    assert.equal(count('***太字***'), 2);
    assert.equal(count('||秘密||'), 2);
    assert.equal(count('x^2^'), 2);
    assert.equal(count('~~取消~~と==強調=='), 5);
    assert.equal(count('****'), 0);
    assert.equal(count('a****b'), 6);
    assert.equal(count('**閉じていない'), 8);
});

test('コードは中身を数え、フェンスとバッククォートは数えない', () => {
    assert.equal(count('`a*b`'), 3);
    assert.equal(count('`閉じていない'), 7);
    assert.equal(count('```js\nconst a = 1;\n```'), 12);
    assert.equal(count('```\nab\ncd\n```'), 5);
    assert.equal(count('`[attach=abc]`'), 12);
    assert.equal(count('[[Ctrl]]'), 4);
});

test('リンクはラベルだけを数える', () => {
    assert.equal(count('[例](https://example.com)'), 1);
    assert.equal(count('[例](http://example.com)'), 1);
    assert.equal(count('[例](ftp://example.com)'), 22);
    assert.equal(count('https://example.com'), 19);
});

test('アタッチメント参照は数えない', () => {
    assert.equal(count('前[attach=abc123]後'), 2);
    assert.equal(count('[attach=abc /]'), 0);
});

test('ルビの読みと tip の文は数えない', () => {
    assert.equal(count('[ruby=ねこ]猫[/ruby]'), 1);
    assert.equal(count('[rub=ねこ]猫[/rub]'), 1);
    assert.equal(count('[tip=説明文]単語[/tip]'), 2);
    assert.equal(count('[tip=説明][color=red]赤[/color][/tip]'), 8);
});

test('ブロック記法の記号は数えない', () => {
    assert.equal(count('# 見出し'), 3);
    assert.equal(count('## テスト **太字**'), 6);
    assert.equal(count('- 項目1\n- [ ] 課題'), 5);
    assert.equal(count('1. あ\n2. い'), 2);
    assert.equal(count('> 引用文'), 3);
    assert.equal(count('> [!WARNING]\n> 注意して'), 4);
    assert.equal(count('---'), 0);
    assert.equal(count('あ\n\n---\n\nい'), 2);
    assert.equal(count('| 名前 | 値 |\n| --- | --- |\n| 猫 | 3 |'), 5);
});

test('脚注はラベルを数えず、参照された定義の本文を数える', () => {
    assert.equal(count('本文[^a]\n\n[^a]: 脚注の文'), 6);
    assert.equal(count('本文\n\n[^a]: 脚注の文'), 2);
    assert.equal(count('本文[^x]'), 6);
});

test('数式は式を数え、描画は数えない', () => {
    assert.equal(count('[math]x^2 + 1[/math]'), 7);
    assert.equal(count('[math]x^[/math]'), 15);
    assert.equal(count('[draw]\nrect 0 0 10 10\n[/draw]'), 0);
    assert.equal(count('[draw]\nbogus 1 2 3\n[/draw]'), 26);
});

test('オブジェクト定義は中身を数え、参照とアニメーションは数えない', () => {
    assert.equal(count('[object=a]中身[/object]'), 2);
    assert.equal(count('[object=a /]'), 0);
    assert.equal(count('[animate=a duration=100][color=red][/animate]'), 0);
});

test('エスケープした記号は文字として数える', () => {
    assert.equal(count('\\**太字**'), 6);
    assert.equal(count('\\[color=red]あ'), 12);
});

test('メンションとハッシュタグはテキストとして数える', () => {
    assert.equal(count('@123 こんにちは #猫'), 13);
});
