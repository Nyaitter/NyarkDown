import assert from 'node:assert/strict';
import test from 'node:test';
import { createNyarkDownRenderer, renderDrawSvg, validateNyarkDown } from '../src/index.js';

const renderer = createNyarkDownRenderer({});
const M = { allowContentDecorations: true, allowMarkdown: true };
const render = (source, options = M) => renderer.renderNyarkDown(source, options);

test('draw: 基本図形が SVG になる', () => {
    const html = render('[draw]\nrect 10 10 120 60 fill=#ff9900\ncircle 170 40 24\nline 10 100 190 100 ->\ntext 70 45 中央の文字\n[/draw]');
    assert.match(html, /<svg class="nd-draw" viewBox="[^"]+" width="\d+" height="\d+" role="img">/);
    assert.match(html, /<rect x="10" y="10" width="120" height="60" fill="#ff9900"/);
    assert.match(html, /<circle cx="170" cy="40" r="24" fill="none" stroke="currentColor"/);
    assert.match(html, /<line x1="10" y1="100" x2="190" y2="100"[^>]*marker-end="url\(#nd-draw-\d+-m\d+\)"/);
    assert.match(html, /<text x="70" y="45"[^>]*>中央の文字<\/text>/);
    assert.match(html, /<marker id="nd-draw-\d+-m\d+"/);
});

test('draw: ellipse / polyline / polygon / path', () => {
    const html = render('[draw]\nellipse 50 50 30 15\npolyline 0 0 20 30 40 0\npolygon 0 0 30 0 15 25 fill=red\npath M10 10 L90 90 Q50 0 10 10 Z\n[/draw]');
    assert.match(html, /<ellipse cx="50" cy="50" rx="30" ry="15"/);
    assert.match(html, /<polyline points="0,0 20,30 40,0"/);
    assert.match(html, /<polygon points="0,0 30,0 15,25" fill="red"/);
    assert.match(html, /<path d="M10 10 L90 90 Q50 0 10 10 Z"/);
});

test('draw: 属性（破線・透明度・回転・拡大・矢印）', () => {
    const html = render('[draw]\nline 0 0 100 0 dash=4,2 opacity=0.5 <->\nrect 0 0 40 20 rotate=45 scale=2\n[/draw]');
    assert.match(html, /stroke-dasharray="4,2"/);
    assert.match(html, /opacity="0.5"/);
    assert.match(html, /marker-start="url\(#nd-draw-\d+-m\d+\)"/);
    assert.match(html, /marker-end="url\(#nd-draw-\d+-m\d+\)"/);
    assert.match(html, /transform="translate\(20 10\) rotate\(45\) scale\(2\) translate\(-20 -10\)"/);
});

test('draw: 無効な行は飛ばし、有効な図形だけ描く', () => {
    const html = render('[draw]\nrect 0 0 10\nbogus 1 2 3\nrect 0 0 10 10 fill=notacolor\ncircle 5 5 5\n[/draw]');
    assert.match(html, /<circle cx="5" cy="5" r="5"/);
    assert.ok(!html.includes('<rect'));
    assert.ok(!html.includes('bogus'));
});

test('draw: 有効な図形が無ければ元の文のまま', () => {
    const html = render('[draw]\nbogus 1 2 3\n[/draw]');
    assert.ok(!html.includes('<svg'));
    assert.ok(html.includes('bogus 1 2 3'));
});

test('draw: text はエスケープされ、マークアップは通らない', () => {
    const html = render('[draw]\ntext 10 20 <script>alert(1)</script>\n[/draw]');
    assert.ok(!html.includes('<script>'));
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    const injected = render('[draw]\nrect 0 0 10 10 fill="red" onerror="alert(1)\n[/draw]');
    assert.ok(!/<[^>]*onerror/.test(injected));
    assert.ok(!injected.includes('<svg'));
});

test('draw: グラデーションの ID は複数の描画で衝突しない', () => {
    const one = render('[draw]\nrect 0 0 10 10 fill=grad:#ff9900:#3366ff\n[/draw]');
    const two = render('[draw]\nrect 0 0 10 10 fill=grad:red:blue\n[/draw]');
    const idOne = /id="(nd-draw-\d+-g\d+)"/.exec(one)?.[1];
    const idTwo = /id="(nd-draw-\d+-g\d+)"/.exec(two)?.[1];
    assert.ok(idOne && idTwo);
    assert.notEqual(idOne, idTwo);
    assert.ok(one.includes(`fill="url(#${idOne})"`));
    assert.match(one, /<linearGradient[^>]*><stop offset="0" stop-color="#ff9900"\/><stop offset="1" stop-color="#3366ff"\/>/);
});

test('draw: viewBox は内容の範囲から決まる', () => {
    const svg = renderDrawSvg('circle 100 100 10');
    assert.match(svg, /viewBox="80 80 40 40"/);
});

test('draw: 省略形と閉じタグ', () => {
    const html = render('[dra]\ncircle 5 5 5\n[/dra]');
    assert.match(html, /<svg class="nd-draw"/);
    const unclosed = render('[draw]\ncircle 5 5 5');
    assert.ok(!unclosed.includes('<svg'));
});

test('draw: ブロック内の空行で段落が分断されない', () => {
    const html = render('[draw]\nrect 0 0 10 10\n\ncircle 5 5 5\n[/draw]');
    assert.match(html, /<svg class="nd-draw"/);
    assert.match(html, /<rect x="0" y="0" width="10" height="10"/);
    assert.match(html, /<circle cx="5" cy="5" r="5"/);
    // 閉じない場合は空行で通常どおり分かれる。
    const unclosed = render('[draw]\nrect 0 0 10 10\n\n通常の文');
    assert.ok(!unclosed.includes('<svg'));
    assert.ok(unclosed.includes('通常の文'));
});

test('draw: エディタ構文モードではソース属性が壊れない', () => {
    const E = { allowContentDecorations: true, allowMarkdown: true, editorSyntax: true };
    const html = render('[draw]\ntext 10 20 a\\*b\n[/draw]', E);
    assert.ok(html.includes('<span class="nd-draw-block" contenteditable="false" data-draw-source="[draw]\ntext 10 20 a\\*b\n[/draw]">'));
    const svg = /<svg[\s\S]*<\/svg>/.exec(html)?.[0] ?? '';
    assert.ok(svg.includes('>a\\*b</text>'));
    assert.ok(!svg.includes('<span'));
});

test('draw: パスの範囲は相対座標・H/V・省略記法でも正しい', () => {
    assert.match(renderDrawSvg('path M 100 100 l 20 20'), /viewBox="90 90 40 40"/);
    assert.match(renderDrawSvg('path M 0 0 H 50 V 30'), /viewBox="-10 -10 70 50"/);
    assert.match(renderDrawSvg('path M 10 90 50 20'), /viewBox="0 10 60 90"/);
    assert.match(renderDrawSvg('path M 0 0 A 10 10 0 0 1 60 40'), /viewBox="-10 -10 80 60"/);
    assert.match(renderDrawSvg('path M 0 0 c 10 20 30 20 40 0'), /viewBox="-10 -10 60 40"/);
});

test('draw: 大きすぎる数値は無効な行として飛ばす', () => {
    assert.equal(renderDrawSvg(`circle 0 0 ${'9'.repeat(309)}`), null);
    assert.equal(renderDrawSvg(`rect ${'9'.repeat(309)} 0 10 10`), null);
});

test('draw: text の属性と本文の境界', () => {
    // 属性だけで本文がなければ描かない。
    assert.equal(renderDrawSvg('text 10 20 fill=red size=20'), null);
    // = を含む本文は本文として描く。
    const html = renderDrawSvg('text 10 20 1+1=2');
    assert.match(html, /<text x="10" y="20"[^>]*>1\+1=2<\/text>/);
    // 属性の後の本文は描く。
    const withAttrs = renderDrawSvg('text 10 20 fill=red こんにちは');
    assert.match(withAttrs, /<text x="10" y="20" fill="red"[^>]*>こんにちは<\/text>/);
});

test('draw: viewBox は全角文字の幅と回転・拡大後の範囲を反映する', () => {
    assert.match(renderDrawSvg('text 0 20 size=20 あいうえお'), /viewBox="-10 -10 120 46"/);
    assert.match(renderDrawSvg('rect 0 0 100 20 rotate=90'), /viewBox="30 -50 40 120"/);
    assert.match(renderDrawSvg('circle 0 0 10 scale=3'), /viewBox="-40 -40 80 80"/);
});

test('draw: validate は未閉鎖を報告する', () => {
    const kinds = validateNyarkDown('[draw]\ncircle 5 5 5').map((d) => d.kind);
    assert.ok(kinds.includes('unclosed-draw'));
    const ok = validateNyarkDown('[draw]\ncircle 5 5 5\n[/draw]').map((d) => d.kind);
    assert.ok(!ok.includes('unclosed-draw'));
});
