import assert from 'node:assert/strict';
import test from 'node:test';
import { createNyarkDownRenderer, countEffectiveCharacters, expandAbbreviatedTags } from '../src/index.js';

const expand = (source) => expandAbbreviatedTags(source);
const renderer = createNyarkDownRenderer({});
const OPTIONS = { allowContentDecorations: true, allowMarkdown: true, allowAnimations: true };
const render = (source) => renderer.renderNyarkDown(source, OPTIONS);

test('装飾コードの省略形が正式名になる', () => {
    assert.equal(expand('[col=red]あ[/col]'), '[color=red]あ[/color]');
    assert.equal(expand('[col=red]あ[/]'), '[color=red]あ[/]');
    assert.equal(expand('[si=2]あ[/si]'), '[size=2]あ[/size]');
    assert.equal(expand('[color=red]あ[/color]'), '[color=red]あ[/color]');
    assert.equal(expand('前[col=red]あ[/col]後'), '前[color=red]あ[/color]後');
});

test('入れ子の装飾コードも広がる', () => {
    assert.equal(
        expand('[col=red][si=2]入れ子[/si][/col]'),
        '[color=red][size=2]入れ子[/size][/color]',
    );
    assert.equal(
        expand('**[col=red]あ[/col]**'),
        '**[color=red]あ[/color]**',
    );
});

test('装飾以外のコードの省略形も正式名になる', () => {
    assert.equal(expand('[att=abc]'), '[attach=abc]');
    assert.equal(expand('[mat]x+1[/mat]'), '[math]x+1[/math]');
    assert.equal(expand('[dra]\nrect 10 10 120 60\n[/dra]'), '[draw]\nrect 10 10 120 60\n[/draw]');
    assert.equal(expand('[ru=よみ]漢字[/ru]'), '[ruby=よみ]漢字[/ruby]');
    assert.equal(expand('[ti=メモ]本文[/ti]'), '[tip=メモ]本文[/tip]');
    assert.equal(
        expand('[obj=x][col=red]あ[/col][/obj] [obj=x /]'),
        '[object=x][color=red]あ[/color][/object] [object=x /]',
    );
    assert.equal(expand('[anim=x][col=red]あ[/anim]'), '[animate=x][color=red]あ[/animate]');
});

test('解決できない省略形はそのまま残る', () => {
    assert.equal(expand('[r=2]あ[/r]'), '[r=2]あ[/r]');
    assert.equal(expand('[xyz=1]あ[/xyz]'), '[xyz=1]あ[/xyz]');
    assert.equal(expand('[color=notacolor]あ[/color]'), '[color=notacolor]あ[/color]');
    assert.equal(expand('[col=red'), '[col=red');
    assert.equal(expand('[/]'), '[/]');
    assert.equal(expand('あ[/]い'), 'あ[/]い');
});

test('コードとして扱われない場所は書き換わらない', () => {
    assert.equal(expand('`[col=red]`'), '`[col=red]`');
    assert.equal(expand('```\n[col=red]あ[/col]\n```'), '```\n[col=red]あ[/col]\n```');
    assert.equal(expand('\\[col=red]あ'), '\\[col=red]あ');
    assert.equal(expand('[dra]R10,10[/dra]'), '[dra]R10,10[/dra]');
    assert.equal(expand('[mat]x^[/mat]'), '[mat]x^[/mat]');
});

test('再定義された object の中身は描画されないので書き換わらない', () => {
    assert.equal(
        expand('[obj=x]本文[/obj][obj=x][col=red]二番目[/col][/obj]'),
        '[object=x]本文[/object][obj=x][col=red]二番目[/col][/obj]',
    );
});

test('書き直しても描画結果と文字数は変わらない', () => {
    const sources = [
        '[col=red]あ[/col]',
        '[col=red]あ[/]',
        '[si=2]あ[/si]',
        '[col=red][si=2]入れ子[/si][/col]',
        '**[col=red]あ[/col]**',
        '[att=abc]',
        '[mat]x+1[/mat]',
        '[dra]\nrect 10 10 120 60\n[/dra]',
        '[ru=よみ]漢字[/ru]',
        '[ti=メモ]本文[/ti]',
        '[obj=x][col=red]あ[/col][/obj] [obj=x /]',
        '[anim=x][col=red]あ[/anim]',
        '[r=2]あ[/r]',
        '[xyz=1]あ[/xyz]',
        '`[col=red]`',
        '通常のテキスト',
    ];
    for (const source of sources) {
        assert.equal(render(expand(source)), render(source), source);
        assert.equal(countEffectiveCharacters(expand(source)), countEffectiveCharacters(source), source);
    }
});
