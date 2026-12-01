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

test('allowAnimations は受け取るだけで出力に影響しない', () => {
    const source = '[color=red]**x**[/color]';
    const options = { allowMarkdown: true, allowContentDecorations: true };
    assert.equal(
        renderer.renderNyarkDown(source, { ...options, allowAnimations: true }),
        renderer.renderNyarkDown(source, options),
    );
});
