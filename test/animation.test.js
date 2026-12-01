import assert from 'node:assert/strict';
import test from 'node:test';
import { createNyarkDownRenderer, attachNyarkDownAnimation, observeNyarkDownVisibility } from '../src/index.js';

const renderer = createNyarkDownRenderer({});
const A = { allowContentDecorations: true, allowMarkdown: true, allowAnimations: true };
const render = (source, options = A) => renderer.renderNyarkDown(source, options);

function animationData(html) {
    const match = /data-animation="([^"]*)"/.exec(html);
    if (!match) return null;
    const json = match[1]
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
    return JSON.parse(json);
}

test('object: 定義と参照配置と前方参照', () => {
    const html = render('[object=a /] と [object=a]本文[/object]');
    assert.equal((html.match(/class="nd-object"/g) || []).length, 2);
    assert.ok(html.includes('<span class="nd-object" data-obj="a">本文</span>'));
    assert.deepEqual(animationData(html), { objects: { a: { hide: 0 } }, steps: [] });
});

test('object: 再定義は最初の定義が勝ち、後ろは参照配置になる', () => {
    const html = render('[object=a]最初[/object][object=a]二番目[/object]');
    assert.equal((html.match(/<span class="nd-object" data-obj="a">最初<\/span>/g) || []).length, 2);
    assert.ok(!html.includes('二番目'));
});

test('object: 未定義の参照は何も表示しない', () => {
    const html = render('前[object=ghost /]後');
    assert.ok(!html.includes('nd-object'));
    assert.equal(animationData(html), null);
});

test('object: 閉じタグがない定義は通常の本文になる', () => {
    const html = render('[object=a]閉じない');
    assert.ok(!html.includes('nd-object'));
    assert.ok(html.includes('[object=a]閉じない'));
});

test('object: 入れ子の object と object 内の animate は文字のまま', () => {
    const html = render('[object=a][object=b]x[/object][/object]');
    assert.ok(!html.includes('data-obj="b"'));
    const withAnimate = render('[object=a][animate=a][x=1][/animate][/object]');
    assert.ok(withAnimate.includes('[animate=a]'));
    assert.deepEqual(animationData(withAnimate).steps, []);
});

test('object: 全体が hide で包まれた定義は初期状態が非表示', () => {
    const html = render('[object=msg][hide]やあ[/hide][/object]');
    assert.deepEqual(animationData(html).objects, { msg: { hide: 1 } });
    assert.ok(html.includes('<span class="nd-object" data-obj="msg">やあ</span>'));
});

test('animate: ステップとオプションの解釈', () => {
    const html = render(
        '[object=neko]ねこ[/object]\n'
        + '[animate=neko duration=999999 delay=100 ease=bogus loop=inf alternate=1 unknown=5][x=2][color=red][/animate]\n'
        + '[animate=neko duration=300][/x][/animate]\n'
        + '[animate=neko][/][/animate]',
    );
    const data = animationData(html);
    assert.equal(data.steps.length, 3);
    assert.deepEqual(data.steps[0], {
        obj: 'neko', duration: 60000, delay: 100, ease: 'ease', loop: 'inf', alternate: 1,
        props: { x: 2, color: 'red' },
    });
    assert.deepEqual(data.steps[1].props, { x: null });
    // [/] は全プロパティのリセットとして null で並ぶ。
    assert.ok(Object.keys(data.steps[2].props).length > 0);
    assert.ok(Object.values(data.steps[2].props).every((value) => value === null));
    assert.equal(data.steps[2].duration, 0);
});

test('animate: 未定義の object へのステップは落ち、対象外のコードは無視される', () => {
    const html = render('[object=a]x[/object]\n[animate=ghost][x=1][/animate]\n[animate=a][ruby=ねこ][size=2][/animate]');
    const data = animationData(html);
    assert.equal(data.steps.length, 1);
    assert.deepEqual(data.steps[0].props, { size: 2 });
});

test('animate: 閉じタグがないものは手順に入らず文字のまま', () => {
    const html = render('[object=a]x[/object]\n[animate=a][x=1]');
    assert.deepEqual(animationData(html).steps, []);
    assert.ok(html.includes('[animate=a]'));
});

test('animate: allowAnimations がなければ object ごと文字のまま', () => {
    const html = render('[object=neko]ねこ[/object]', { allowContentDecorations: true, allowMarkdown: true });
    assert.equal(html, '<p>[object=neko]ねこ[/object]</p>');
});

test('object: 定義の上限を超えた分は通常の本文になる', () => {
    const parts = [];
    for (let i = 0; i < 51; i += 1) parts.push(`[object=o${i}]本文${i}[/object]`);
    const html = render(parts.join(''));
    assert.equal((html.match(/class="nd-object"/g) || []).length, 50);
    assert.ok(!html.includes('data-obj="o50"'));
    assert.ok(html.includes('本文50'));
});

// --- 制御側 ---

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createFakeRoot({ objects = {}, steps = [], placements = [] }) {
    const dataElement = {
        className: 'nd-animation-data',
        getAttribute: (name) => (name === 'data-animation' ? JSON.stringify({ objects, steps }) : null),
    };
    const objectElements = placements.map(({ id, text }) => ({
        className: 'nd-object',
        dataset: { obj: id },
        style: {},
        childNodes: [{ nodeType: 3, textContent: text || '', replaceWith() {} }],
        isConnected: true,
    }));
    const root = {
        isConnected: true,
        querySelector: (selector) => (selector === '.nd-animation-data' ? dataElement : null),
        querySelectorAll: (selector) => (selector === '.nd-object' ? objectElements : []),
    };
    return { root, objectElements };
}

const step = (props, extra = {}) => ({
    obj: 'a', duration: 40, delay: 0, ease: 'linear', loop: 1, alternate: 0, props, ...extra,
});

test('制御: 接続時に初期状態が同期で付く', () => {
    const { root, objectElements } = createFakeRoot({
        objects: { a: { hide: 1 } },
        placements: [{ id: 'a', text: 'やあ' }],
    });
    attachNyarkDownAnimation(root);
    assert.equal(objectElements[0].style.cssText, 'display:none');
});

test('制御: 再生すると最終状態まで進む', async () => {
    const { root, objectElements } = createFakeRoot({
        objects: { a: { hide: 0 } },
        steps: [step({ x: 2 })],
        placements: [{ id: 'a', text: 'ねこ' }],
    });
    const controller = attachNyarkDownAnimation(root);
    controller.start();
    await sleep(200);
    assert.ok(objectElements[0].style.cssText.includes('translate(2em,0em)'));
    controller.destroy();
});

test('制御: ステップは文書順に直列で進む', async () => {
    const { root, objectElements } = createFakeRoot({
        objects: { a: { hide: 0 } },
        steps: [step({ x: 2 }, { duration: 120 }), step({ color: 'red' }, { duration: 240 })],
        placements: [{ id: 'a', text: 'ねこ' }],
    });
    const controller = attachNyarkDownAnimation(root);
    controller.start();
    await sleep(220);
    const mid = objectElements[0].style.cssText;
    assert.ok(mid.includes('translate(2em,0em)'));
    assert.ok(!mid.includes('color:'));
    await sleep(400);
    assert.ok(objectElements[0].style.cssText.includes('color:red'));
    controller.destroy();
});

test('制御: 補間しないプロパティはステップ終了時に切り替わる', async () => {
    const { root, objectElements } = createFakeRoot({
        objects: { a: { hide: 0 } },
        steps: [step({ flip: 'x' }, { duration: 240 })],
        placements: [{ id: 'a', text: 'ねこ' }],
    });
    const controller = attachNyarkDownAnimation(root);
    controller.start();
    await sleep(90);
    assert.ok(!objectElements[0].style.cssText.includes('scale(-1,1)'));
    await sleep(350);
    assert.ok(objectElements[0].style.cssText.includes('scale(-1,1)'));
    controller.destroy();
});

test('制御: hide の解除は開始時、適用は終了時', async () => {
    const shown = createFakeRoot({
        objects: { a: { hide: 1 } },
        steps: [step({ hide: null }, { duration: 100 })],
        placements: [{ id: 'a', text: 'やあ' }],
    });
    const c1 = attachNyarkDownAnimation(shown.root);
    c1.start();
    await sleep(45);
    assert.notEqual(shown.objectElements[0].style.cssText, 'display:none');
    c1.destroy();

    const hidden = createFakeRoot({
        objects: { a: { hide: 0 } },
        steps: [step({ hide: true }, { duration: 100 })],
        placements: [{ id: 'a', text: 'やあ' }],
    });
    const c2 = attachNyarkDownAnimation(hidden.root);
    c2.start();
    await sleep(45);
    assert.notEqual(hidden.objectElements[0].style.cssText, 'display:none');
    await sleep(160);
    assert.equal(hidden.objectElements[0].style.cssText, 'display:none');
    c2.destroy();
});

test('制御: reduced motion では最終状態が即時に付く', () => {
    const { root, objectElements } = createFakeRoot({
        objects: { a: { hide: 0 } },
        steps: [step({ x: 2 }), step({ color: 'red' })],
        placements: [{ id: 'a', text: 'ねこ' }],
    });
    attachNyarkDownAnimation(root, { reducedMotion: true });
    assert.ok(objectElements[0].style.cssText.includes('translate(2em,0em)'));
    assert.ok(objectElements[0].style.cssText.includes('color:red'));
});

test('制御: stop で初期状態へ戻り、destroy 後は動かない', async () => {
    const { root, objectElements } = createFakeRoot({
        objects: { a: { hide: 0 } },
        steps: [step({ x: 2 }, { duration: 100 })],
        placements: [{ id: 'a', text: 'ねこ' }],
    });
    const controller = attachNyarkDownAnimation(root);
    controller.start();
    await sleep(60);
    controller.stop();
    assert.equal(objectElements[0].style.cssText, '');
    controller.start();
    await sleep(60);
    controller.destroy();
    const frozen = objectElements[0].style.cssText;
    await sleep(120);
    assert.equal(objectElements[0].style.cssText, frozen);
});

test('制御: alternate の偶数ループは元の状態で終わる', async () => {
    const even = createFakeRoot({
        objects: { a: { hide: 0 } },
        steps: [step({ y: 1 }, { duration: 25, loop: 2, alternate: 1 })],
        placements: [{ id: 'a', text: 'ねこ' }],
    });
    const c1 = attachNyarkDownAnimation(even.root);
    c1.start();
    await sleep(220);
    assert.ok(!even.objectElements[0].style.cssText.includes('translate'));
    c1.destroy();

    const odd = createFakeRoot({
        objects: { a: { hide: 0 } },
        steps: [step({ y: 1 }, { duration: 25, loop: 3, alternate: 1 })],
        placements: [{ id: 'a', text: 'ねこ' }],
    });
    const c2 = attachNyarkDownAnimation(odd.root);
    c2.start();
    await sleep(280);
    assert.ok(odd.objectElements[0].style.cssText.includes('translate(0em,-1em)'));
    c2.destroy();
});

test('制御: 同時再生は20件までで、空きが出たら次が始まる', async () => {
    const fakes = [];
    const controllers = [];
    for (let i = 0; i < 21; i += 1) {
        const fake = createFakeRoot({
            objects: { a: { hide: 0 } },
            steps: [step({ x: 2 }, { duration: 80, ease: 'step' })],
            placements: [{ id: 'a', text: 'ねこ' }],
        });
        fakes.push(fake);
        controllers.push(attachNyarkDownAnimation(fake.root));
    }
    controllers.forEach((controller) => controller.start());
    await sleep(150);
    assert.ok(fakes[0].objectElements[0].style.cssText.includes('translate(2em,0em)'));
    assert.equal(fakes[20].objectElements[0].style.cssText, '');
    await sleep(250);
    assert.ok(fakes[20].objectElements[0].style.cssText.includes('translate(2em,0em)'));
    controllers.forEach((controller) => controller.destroy());
});

test('制御: 可視監視は関数を返し、環境がなければ何もしない', () => {
    const { root } = createFakeRoot({ objects: {}, placements: [] });
    const controller = attachNyarkDownAnimation(root);
    const unobserve = observeNyarkDownVisibility(root, controller);
    assert.equal(typeof unobserve, 'function');
    unobserve();
    controller.destroy();
});
