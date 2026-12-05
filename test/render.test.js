import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createNyarkDownRenderer, findAttachReferences } from '../src/index.js';

const corpus = JSON.parse(readFileSync(new URL('./corpus.json', import.meta.url), 'utf8'));

const userById = new Map(corpus.users.map((user) => [user.id, user]));
const renderer = createNyarkDownRenderer({
    resolveUserById: (id, userCache) => (userCache instanceof Map ? userCache.get(Number(id)) ?? userCache.get(String(id)) : undefined) ?? userById.get(Number(id)),
    resolveUserByHandleId: (handleId, userCache) => {
        const needle = String(handleId).toLowerCase();
        const pools = userCache instanceof Map ? [userCache, userById] : [userById];
        for (const pool of pools) {
            for (const user of pool.values()) {
                if (String(user?.handle_id || '').toLowerCase() === needle) return user;
            }
        }
        return undefined;
    },
    getEmojiSetting: () => 'twemoji',
    getCustomEmojiSet: () => new Set(corpus.customEmojiIds),
    customEmojiBaseUrl: corpus.customEmojiBaseUrl,
    spoilerLabel: corpus.spoilerLabel,
    copyLabel: corpus.copyLabel,
    copyIcon: corpus.copyIcon,
});

const attachStub = (id, source) => `<span class="attach-stub" data-id="${id}">${source}</span>`;

for (const entry of corpus.cases) {
    test(`corpus: ${entry.name}`, () => {
        const options = { ...entry.options };
        if (options.renderAttachment === 'stub') options.renderAttachment = attachStub;
        options.userCache = new Map(corpus.users.map((user) => [user.id, user]));
        assert.equal(renderer.renderNyarkDown(entry.source, options), entry.expected);
    });
}

test('findAttachReferences: 基本形と除外', () => {
    assert.deepEqual(findAttachReferences('a [attach=x1] b'), ['x1']);
    assert.deepEqual(findAttachReferences('[attach=x1 /]'), ['x1']);
    assert.deepEqual(findAttachReferences('前[a=x2]後'), ['x2']);
    assert.deepEqual(findAttachReferences('\\[attach=x3]'), []);
    assert.deepEqual(findAttachReferences('`[attach=x4]`'), []);
    assert.deepEqual(findAttachReferences('```\n[attach=x5]\n```'), []);
    assert.deepEqual(findAttachReferences('[attach=abc][attach=abc][attach=def]'), ['abc', 'def']);
    assert.deepEqual(findAttachReferences(`[attach=${'a'.repeat(32)}]`), ['a'.repeat(32)]);
    assert.deepEqual(findAttachReferences(`[attach=${'a'.repeat(34)}]`), []);
    assert.deepEqual(findAttachReferences('text [foo=bar]'), []);
});

test('x の単位は断片の内容で切り替わる', () => {
    const options = { allowContentDecorations: true };
    const render = (source) => renderer.renderNyarkDown(source, options);
    // 全角のみの断片は em
    assert.equal(
        render('[x=1]あ[/x]'),
        '<span class="nyarkdown-decoration" style="display:inline-block;transform:translate(1em,0em) rotate(0deg);transform-origin:center">あ</span>',
    );
    // 半角のみの断片は ch
    assert.equal(
        render('[x=1]abc[/x]'),
        '<span class="nyarkdown-decoration" style="display:inline-block;transform:translate(1ch,0em) rotate(0deg);transform-origin:center">abc</span>',
    );
    // 全角と半角の混在は em
    assert.equal(
        render('[x=1]aあ[/x]'),
        '<span class="nyarkdown-decoration" style="display:inline-block;transform:translate(1em,0em) rotate(0deg);transform-origin:center">aあ</span>',
    );
    // y は常に em
    assert.equal(
        render('[x=1][y=1]abc[/x]'),
        '<span class="nyarkdown-decoration" style="display:inline-block;transform:translate(1ch,-1em) rotate(0deg);transform-origin:center">abc</span>',
    );
    // ネストした装飾でも断片ごとに判定する
    assert.equal(
        render('[size=2][x=1]ab[/size]あ[/x]'),
        '<span class="nyarkdown-decoration" style="font-size:2em;display:inline-block;transform:translate(1ch,0em) rotate(0deg);transform-origin:center">ab</span>'
            + '<span class="nyarkdown-decoration" style="display:inline-block;transform:translate(1em,0em) rotate(0deg);transform-origin:center">あ</span>',
    );
});

test('カスタム絵文字: 形式を指定した絵文字はその拡張子で描画される', () => {
    const rasterRenderer = createNyarkDownRenderer({
        getCustomEmojiSet: () => new Set(['neko', 'oishii']),
        getCustomEmojiFormats: () => new Map([['oishii', 'webp']]),
        customEmojiBaseUrl: 'https://example.com/emoji/',
    });
    assert.equal(
        rasterRenderer.renderNyarkDown('_oishii_'),
        '<img src="https://example.com/emoji/oishii.webp" alt="_oishii_" data-emoji-id="oishii" style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji">',
    );
    // 形式を指定しない絵文字は svg のまま
    assert.equal(
        rasterRenderer.renderNyarkDown('_neko_'),
        '<img src="https://example.com/emoji/neko.svg" alt="_neko_" data-emoji-id="neko" style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji">',
    );
    // エディタ表示でも同じ拡張子になる
    assert.equal(
        rasterRenderer.renderNyarkDown('_oishii_', { editorSyntax: true }),
        '<span class="markdown-editor-emoji" data-emoji-id="oishii" contenteditable="false"><img src="https://example.com/emoji/oishii.webp" alt="_oishii_" data-emoji-id="oishii" style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji"></span>',
    );
});

test('カスタム絵文字: 不正な形式は svg で描画される', () => {
    const badFormatRenderer = createNyarkDownRenderer({
        getCustomEmojiSet: () => new Set(['oishii']),
        getCustomEmojiFormats: () => new Map([['oishii', 'we bp!']]),
        customEmojiBaseUrl: 'https://example.com/emoji/',
    });
    assert.equal(
        badFormatRenderer.renderNyarkDown('_oishii_'),
        '<img src="https://example.com/emoji/oishii.svg" alt="_oishii_" data-emoji-id="oishii" style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji">',
    );
});

test('カスタム絵文字: 並べて書ける', () => {
    const sequenceRenderer = createNyarkDownRenderer({
        getCustomEmojiSet: () => new Set(['a', 'b', 'c', 'my_emoji', 'neko']),
        customEmojiBaseUrl: 'https://example.com/emoji/',
    });
    const img = (id) => `<img src="https://example.com/emoji/${id}.svg" alt="_${id}_" data-emoji-id="${id}" style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji">`;
    const render = (source) => sequenceRenderer.renderNyarkDown(source, { allowMarkdown: true });
    assert.equal(render('_a__b_'), `<p>${img('a')}${img('b')}</p>`);
    assert.equal(render('_a__b__c_'), `<p>${img('a')}${img('b')}${img('c')}</p>`);
    // ID 自体にアンダースコアを含む絵文字の並び
    assert.equal(render('_my_emoji__my_emoji_'), `<p>${img('my_emoji')}${img('my_emoji')}</p>`);
    // 文章に隣接した並び
    assert.equal(render('あ_neko__neko_い'), `<p>あ${img('neko')}${img('neko')}い</p>`);
});

test('アンダースコアの並びは太字にならない', () => {
    assert.equal(
        renderer.renderNyarkDown('__太字__', { allowMarkdown: true }),
        '<p>__太字__</p>',
    );
    assert.equal(
        renderer.renderNyarkDown('**太字**', { allowMarkdown: true }),
        '<p><strong>太字</strong></p>',
    );
});

test('allowAnimations は受け取るだけで出力に影響しない', () => {
    const source = '[color=red]**x**[/color]';
    const options = { allowMarkdown: true, allowContentDecorations: true };
    assert.equal(
        renderer.renderNyarkDown(source, { ...options, allowAnimations: true }),
        renderer.renderNyarkDown(source, options),
    );
});
