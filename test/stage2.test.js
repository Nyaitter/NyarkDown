import assert from 'node:assert/strict';
import test from 'node:test';
import { createNyarkDownRenderer } from '../src/index.js';

const renderer = createNyarkDownRenderer({});
const D = { allowContentDecorations: true };
const M = { allowContentDecorations: true, allowMarkdown: true };
const A = { allowContentDecorations: true, allowMarkdown: true, allowAnimations: true };
const render = (source, options = D) => renderer.renderNyarkDown(source, options);
const span = (style, text) => `<span class="nyarkdown-decoration" style="${style}">${text}</span>`;

test('新規の静的装飾: weight / width / outline', () => {
    assert.equal(render('[weight=1.5]太い[/weight]'), span('font-weight:600', '太い'));
    assert.equal(render('[weight=2]太い[/weight]'), span('font-weight:800', '太い'));
    assert.equal(render('[width=0.5]細い[/width]'),
        span('display:inline-block;transform:scale(0.5,1);transform-origin:center', '細い'));
    assert.equal(render('[outline=2 red]輪郭[/outline]'), span('-webkit-text-stroke:2px red', '輪郭'));
    assert.equal(render('[outline=abc red]輪郭[/outline]'), '[outline=abc red]輪郭');
    assert.equal(render('[outline=2]輪郭[/outline]'), '[outline=2]輪郭');
});

test('表現プロパティの静的形', () => {
    assert.equal(render('[opacity=0.5]半[/opacity]'), span('opacity:0.5', '半'));
    assert.equal(render('[opacity=2]半[/opacity]'), '半');
    assert.equal(render('[scale=2]大[/scale]'),
        span('display:inline-block;transform:scale(2,2);transform-origin:center', '大'));
    assert.equal(render('[scale=0]大[/scale]'), '[scale=0]大');
    assert.equal(render('[scale=-1]大[/scale]'), '[scale=-1]大');
    assert.equal(render('[blur=2]ぼけ[/blur]'), span('filter:blur(2px)', 'ぼけ'));
    assert.equal(render('[blur=-1]ぼけ[/blur]'), '[blur=-1]ぼけ');
    assert.equal(render('[spacing=0.5]字[/spacing]'), span('letter-spacing:0.5em', '字'));
    assert.equal(render('[bg=yellow]背[/bg]'), span('background-color:yellow', '背'));
    assert.equal(render('[shadow=gray]影[/shadow]'), span('text-shadow:0.08em 0.08em 0.15em gray', '影'));
    assert.equal(render('[glow=orange]光[/glow]'), span('text-shadow:0 0 0.35em orange,0 0 0.7em orange', '光'));
    assert.equal(render('[z=3]上[/z]'), span('position:relative;z-index:3', '上'));
    assert.equal(render('[z=1.5]上[/z]'), '[z=1.5]上');
    assert.equal(render('[flip=x]鏡[/flip]'),
        span('display:inline-block;transform:scale(-1,1);transform-origin:center', '鏡'));
    assert.equal(render('[flip=xy]鏡[/flip]'),
        span('display:inline-block;transform:scale(-1,-1);transform-origin:center', '鏡'));
    assert.equal(render('[flip=q]鏡[/flip]'), '[flip=q]鏡');
    assert.equal(render('[shape=circle]円[/shape]'), span('clip-path:circle(50%)', '円'));
    assert.equal(render('[shape=round]角[/shape]'), span('border-radius:6px', '角'));
    assert.equal(render('[shape=square]角[/shape]'), '[shape=square]角');
    assert.equal(render('[origin=left-top]原[/origin]'), '原');
    assert.equal(render('[blink=2]点[/blink]', M), '<p>' + span('animation:nyarkdown-blink 2s linear infinite', '点') + '</p>');
});

test('hide と reveal の静的形', () => {
    assert.equal(render('前[hide]隠[/hide]後'), '前後');
    assert.equal(render('[hide]全部[/hide]'), '');
    assert.equal(render('[reveal=0.5]あいうえお[/reveal]'),
        '<span class="nd-unit">あ</span><span class="nd-unit">い</span><span class="nd-unit">う</span>'
        + '<span class="nd-unit" style="visibility:hidden">え</span><span class="nd-unit" style="visibility:hidden">お</span>');
    assert.equal(render('[reveal=1]全部[/reveal]'), '全部');
    assert.equal(render('[reveal=0]全部[/reveal]'),
        '<span class="nd-unit" style="visibility:hidden">全</span><span class="nd-unit" style="visibility:hidden">部</span>');
});

test('追加装飾: leading / font / dot / grad / wave / double / skew / frame / vertical', () => {
    assert.equal(render('[leading=2]行[/leading]'), span('line-height:2', '行'));
    assert.equal(render('[font=serif]明[/font]'),
        span('font-family:&quot;Hiragino Mincho ProN&quot;,&quot;Yu Mincho&quot;,&quot;MS PMincho&quot;,serif', '明'));
    assert.equal(render('[font=mono]等[/font]'),
        span('font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace', '等'));
    assert.equal(render('[font=unknown]等[/font]'), '[font=unknown]等');
    assert.equal(render('[dot]傍[/dot]'), span('text-emphasis:filled dot', '傍'));
    assert.equal(render('[dot=1]傍[/dot]'), '[dot=1]傍');
    assert.equal(render('[grad=red blue]虹[/grad]'),
        span('background-image:linear-gradient(90deg,red,blue);-webkit-background-clip:text;background-clip:text;color:transparent', '虹'));
    assert.equal(render('[grad=red]虹[/grad]'), '[grad=red]虹');
    assert.equal(render('[grad=red blue green]虹[/grad]'), '[grad=red blue green]虹');
    assert.equal(render('[wave]波[/wave]'), span('text-decoration-line:underline;text-decoration-style:wavy', '波'));
    assert.equal(render('[double]二[/double]'), span('text-decoration-line:underline;text-decoration-style:double', '二'));
    assert.equal(render('[skew=20]斜[/skew]'),
        span('display:inline-block;transform:skewX(20deg);transform-origin:center', '斜'));
    assert.equal(render('[frame=red]枠[/frame]'), span('border:2px solid red;border-radius:6px;padding:0.05em 0.3em', '枠'));
    assert.equal(render('[vertical]縦[/vertical]'), span('display:inline-block;writing-mode:vertical-rl', '縦'));
});

test('追加装飾: highlight / underline', () => {
    assert.equal(render('[highlight=yellow]蛍光[/highlight]'), span('background-color:yellow', '蛍光'));
    assert.equal(render('[highlight=#ff0]蛍光[/highlight]'), span('background-color:#ff0', '蛍光'));
    assert.equal(render('[highlight=lightblue]蛍光[/highlight]'), '[highlight=lightblue]蛍光');
    assert.equal(render('[underline]下線[/underline]'), span('text-decoration-line:underline', '下線'));
    assert.equal(render('[underline=1]下線[/underline]'), '[underline=1]下線');
    assert.equal(render('[high=yellow]蛍光[/high]'), span('background-color:yellow', '蛍光'));
    assert.equal(render('[u]下線[/u]'), span('text-decoration-line:underline', '下線'));
    // h と hi は hide と highlight の両方に前方一致するため効かない。
    assert.equal(render('[hi]隠[/hi]'), '[hi]隠[/hi]');
    assert.equal(render('[hid]隠[/hid]'), '');
});

test('align と indent は段落へ効く', () => {
    assert.equal(render('[align=center]中央[/align]', M), '<p style="text-align:center">中央</p>');
    assert.equal(render('[align=right]右[/align]', M), '<p style="text-align:right">右</p>');
    assert.equal(render('[align=middle]中[/align]', M), '<p>[align=middle]中</p>');
    assert.equal(render('[indent=2]字下げ[/indent]', M), '<p style="text-indent:2em">字下げ</p>');
    assert.equal(render('[align=center][indent=1]両方[/indent][/align]', M),
        '<p style="text-align:center;text-indent:1em">両方</p>');
    // 段落の外では段落に効かず、範囲自体は装飾なしで出る。
    assert.equal(render('[align=center]中央[/align]'), '中央');
});

test('新規装飾の省略形は前方一致が一意なときだけ効く', () => {
    assert.equal(render('[wei=2]太[/wei]'), span('font-weight:800', '太'));
    assert.equal(render('[w=2]太[/w]'), '[w=2]太[/w]');
    assert.equal(render('[reve=0]隠[/reve]'), '<span class="nd-unit" style="visibility:hidden">隠</span>');
    assert.equal(render('[r=2]曖[/r]'), '[r=2]曖[/r]');
});

test('math: 基本の変換', () => {
    const math = (inner) => render(`[math]${inner}[/math]`, M).replace(/^<p>|<\/p>$/g, '');
    assert.equal(math('(a+b)/(x-1)'),
        '<math><mfrac><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><mrow><mi>x</mi><mo>−</mo><mn>1</mn></mrow></mfrac></math>');
    assert.equal(math('x^2'), '<math><msup><mi>x</mi><mn>2</mn></msup></math>');
    assert.equal(math('a_n'), '<math><msub><mi>a</mi><mi>n</mi></msub></math>');
    assert.equal(math('x^(n+1)'),
        '<math><msup><mi>x</mi><mrow><mi>n</mi><mo>+</mo><mn>1</mn></mrow></msup></math>');
    assert.equal(math('sqrt(2)'), '<math><msqrt><mn>2</mn></msqrt></math>');
    assert.equal(math('pi'), '<math><mi>π</mi></math>');
    assert.equal(math('alpha + beta'), '<math><mrow><mi>α</mi><mo>+</mo><mi>β</mi></mrow></math>');
    assert.equal(math('a <= b'), '<math><mrow><mi>a</mi><mo>≤</mo><mi>b</mi></mrow></math>');
    assert.equal(math('x != 0'), '<math><mrow><mi>x</mi><mo>≠</mo><mn>0</mn></mrow></math>');
    assert.equal(math('f(x) -> y'), '<math><mrow><mrow><mi>f</mi><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow><mo>→</mo><mi>y</mi></mrow></math>');
    assert.equal(math('1/2'), '<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>');
    assert.equal(math('sin x'), '<math><mrow><mi mathvariant="normal">sin</mi><mi>x</mi></mrow></math>');
    assert.equal(math('n!'), '<math><mrow><mi>n</mi><mo>!</mo></mrow></math>');
    assert.equal(math('|x|'), '<math><mrow><mo>|</mo><mi>x</mi><mo>|</mo></mrow></math>');
});

test('math: 変換できないものは元の文のまま', () => {
    assert.equal(render('[math]x^[/math]', M), '<p>[math]x^[/math]</p>');
    assert.equal(render('[math][/math]', M), '<p>[math][/math]</p>');
    assert.equal(render('[math]x +[/math]', M), '<p>[math]x +[/math]</p>');
    // math の外は変換しない。
    assert.equal(render('価格は 3/4 で x^2 です', M), '<p>価格は 3/4 で x^2 です</p>');
    // 省略形も一意なら効く。
    assert.equal(render('[mat]x^2[/mat]', M), '<p><math><msup><mi>x</mi><mn>2</mn></msup></math></p>');
});

test('math: エディタ構文モードでは元のソースを保持する', () => {
    const E = { allowContentDecorations: true, allowMarkdown: true, editorSyntax: true };
    const html = render('前 [math]x^2 + 1[/math] 後', E);
    assert.ok(html.includes('<span class="nd-math-block" contenteditable="false" data-math-source="[math]x^2 + 1[/math]">'
        + '<math><mrow><msup><mi>x</mi><mn>2</mn></msup><mo>+</mo><mn>1</mn></mrow></math></span>'));
    // 分数・下付き・sqrt でもソースがそのまま残る。
    for (const inner of ['(a+b)/(x-1)', 'a_n', 'sqrt(2)', 'sum_(i=1)^n i']) {
        const out = render(`[math]${inner}[/math]`, E);
        assert.ok(out.includes(`data-math-source="[math]${inner}[/math]"`), inner);
        assert.ok(out.includes('<math>'), inner);
    }
    // 変換できないものは通常のテキストとして残る。
    const bad = render('[math]x^[/math]', E);
    assert.ok(!bad.includes('nd-math-block'));
    assert.ok(!bad.includes('<math>'));
});

test('math: エディタ構文モードでエスケープを含むソースも属性が壊れない', () => {
    const E = { allowContentDecorations: true, allowMarkdown: true, editorSyntax: true };
    const html = render('[math]a\\+b[/math]', E);
    assert.ok(html.includes('data-math-source="[math]a\\+b[/math]"'));
    assert.ok(!html.includes('data-math-source="[math]a<span'));
});

test('脚注: 参照と定義が相互にリンクする', () => {
    const fresh = createNyarkDownRenderer({});
    const html = fresh.renderNyarkDown('本文[^a]と追加[^b]です。\n\n[^a]: 最初の脚注\n[^b]: 次の脚注', M);
    assert.ok(html.includes('<sup class="markdown-footnote-ref" id="ndfnref-1-1"><a href="#ndfn-1-1">[1]</a></sup>'));
    assert.ok(html.includes('<sup class="markdown-footnote-ref" id="ndfnref-1-2"><a href="#ndfn-1-2">[2]</a></sup>'));
    assert.ok(html.includes('<section class="markdown-footnotes"><hr class="markdown-hr"><ol>'));
    assert.ok(html.includes('<li id="ndfn-1-1">最初の脚注 <a class="markdown-footnote-back" href="#ndfnref-1-1">↩</a></li>'));
    assert.ok(html.includes('<li id="ndfn-1-2">次の脚注 <a class="markdown-footnote-back" href="#ndfnref-1-2">↩</a></li>'));
    // 定義行そのものは本文に出ない。
    assert.ok(!html.includes('[^a]:'));
    // 定義のない参照は文字のまま。
    const plain = fresh.renderNyarkDown('本文[^zzz]です', M);
    assert.ok(plain.includes('[^zzz]'));
    // 参照のない定義は出ない。
    const orphan = fresh.renderNyarkDown('本文だけ\n\n[^a]: 使われない脚注', M);
    assert.ok(!orphan.includes('markdown-footnotes'));
});

test('アラート記法: 引用の先頭行で色付きブロックになる', () => {
    assert.equal(render('> [!NOTE]\n> 注意の本文', M),
        '<div class="markdown-alert markdown-alert-note"><p class="markdown-alert-title">Note</p><p>注意の本文</p></div>');
    assert.equal(render('> [!CAUTION]', M),
        '<div class="markdown-alert markdown-alert-caution"><p class="markdown-alert-title">Caution</p></div>');
    assert.equal(render('> 普通の引用', M), '<blockquote>普通の引用</blockquote>');
    assert.equal(render('> [!UNKNOWN]\n> 本文', M), '<blockquote>[!UNKNOWN]<br>本文</blockquote>');
    const labeled = createNyarkDownRenderer({ alertLabels: { note: 'メモ' } });
    assert.equal(labeled.renderNyarkDown('> [!NOTE]\n> 本文', M),
        '<div class="markdown-alert markdown-alert-note"><p class="markdown-alert-title">メモ</p><p>本文</p></div>');
});

test('validate: object / animate / math の不備を検出する', async () => {
    const { validateNyarkDown } = await import('../src/index.js');
    const kinds = (source) => validateNyarkDown(source).map((d) => d.kind);
    assert.deepEqual(kinds('[object=neko]ねこ'), ['unclosed-object']);
    assert.deepEqual(kinds('[object=ne ko]ねこ[/object]'), ['invalid-obj-id']);
    assert.deepEqual(kinds('[object=neko]ねこ[/object]'), []);
    assert.deepEqual(kinds('[animate=neko][x=1]'), ['unclosed-animate']);
    assert.deepEqual(kinds('[math]x^2'), ['unclosed-math']);
    assert.deepEqual(kinds('[math]x^2[/math]'), []);
    assert.deepEqual(kinds('[weight=abc]太[/weight]'), ['invalid-decoration-value']);
    assert.deepEqual(kinds('[dot=1]傍[/dot]'), ['invalid-decoration-value']);
    assert.deepEqual(kinds('[hide]隠[/hide]'), []);
});
