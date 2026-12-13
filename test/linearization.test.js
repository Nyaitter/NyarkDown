import assert from 'node:assert/strict';
import test from 'node:test';
import { countEffectiveCharacters, expandAbbreviatedTags, createNyarkDownRenderer } from '../src/index.js';

const count = (source) => countEffectiveCharacters(source);
const expand = (source) => expandAbbreviatedTags(source);
const renderer = createNyarkDownRenderer({});
const OPTIONS = { allowContentDecorations: true, allowMarkdown: true, allowAnimations: true };
const render = (source) => renderer.renderNyarkDown(source, OPTIONS);

test('未閉じの object は文字として数え、広げず、描画しない', () => {
    const source = '[object=a]'.repeat(50) + '末尾';
    assert.equal(count(source), 502);
    assert.equal(expand(source), source);
    assert.ok(!render(source).includes('nd-object'));
    assert.equal(count('[object=a]閉じない'), 14);
    assert.equal(expand('[object=a]閉じない'), '[object=a]閉じない');
});

test('未閉じの animate は文字として残る', () => {
    assert.equal(expand('[animate=a][x=1]あ'), '[animate=a][x=1]あ');
    assert.ok(render('[animate=a][x=1]あ').includes('[animate=a]'));
});

test('[/] は object を閉じるが animate を閉じない', () => {
    assert.ok(render('[object=a]中身[/]').includes('<span class="nd-object" data-obj="a">中身</span>'));
    assert.equal(expand('[object=a]中身[/]'), '[object=a]中身[/]');
    assert.equal(expand('[animate=a][x=1][/]'), '[animate=a][x=1][/]');
    assert.ok(render('[animate=a][x=1][/]').includes('[animate=a]'));
});

test('入れ子の animate は外側の閉じで対応する', () => {
    const source = '[animate=a][animate=a][x=1][/animate][y=2][/animate]';
    assert.equal(count(source), 0);
    assert.equal(expand(source), source);
    const html = render('[object=a]本[/object][animate=a][x=1][/animate]');
    assert.ok(html.includes('data-obj="a"'));
});

test('object の定義が 50 件を超えても 51 件目以降は中身だけ残る', () => {
    const source = Array.from({ length: 55 }, (_, i) => `[object=d${i}]${i}[/object]`).join('');
    assert.equal(count(source), 100);
    assert.equal(expand(source), source);
    const html = render(source);
    assert.equal((html.match(/class="nd-object"/g) || []).length, 50);
    assert.ok(html.includes('>50</span>') || html.includes('50'));
    assert.ok(html.includes('5051525354'));
});

test('長いリンクは有界な切り出しでも読める', () => {
    const label = 'a'.repeat(200);
    const url = `https://example.com/${'b'.repeat(100)}`;
    const source = `[${label}](${url})`;
    assert.equal(count(source), 200);
    assert.ok(render(source).includes(`href="${url}"`));
    const longUrl = `https://example.com/${'c'.repeat(2020)}`;
    assert.equal(count(`[x](${longUrl})`), 1);
});
