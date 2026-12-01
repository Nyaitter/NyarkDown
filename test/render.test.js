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

test('allowAnimations は受け取るだけで出力に影響しない', () => {
    const source = '[color=red]**x**[/color]';
    const options = { allowMarkdown: true, allowContentDecorations: true };
    assert.equal(
        renderer.renderNyarkDown(source, { ...options, allowAnimations: true }),
        renderer.renderNyarkDown(source, options),
    );
});
