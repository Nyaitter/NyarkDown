import assert from 'node:assert/strict';
import test from 'node:test';
import { createNyarkDownRenderer } from '../src/index.js';

const { validateNyarkDown } = createNyarkDownRenderer({});

const kinds = (source) => validateNyarkDown(source).map((entry) => entry.kind);

test('問題のない本文は空のリスト', () => {
    assert.deepEqual(validateNyarkDown('通常の本文 **太字** [color=red]x[/color]'), []);
    assert.deepEqual(validateNyarkDown(''), []);
});

test('装飾の値の誤りを検出する', () => {
    const result = validateNyarkDown('[color=notacolor]x[/color]');
    assert.equal(result.length, 1);
    assert.equal(result[0].kind, 'invalid-decoration-value');
    assert.equal(result[0].index, 0);
    assert.equal(validateNyarkDown('[size=abc]x[/size]')[0].kind, 'invalid-decoration-value');
});

test('未知のタグと曖昧な省略形を検出する', () => {
    assert.deepEqual(kinds('[foo=1]x[/foo]'), ['unknown-tag', 'unknown-tag']);
    assert.deepEqual(kinds('[r=2]x[/r]'), ['ambiguous-tag', 'ambiguous-tag']);
    assert.deepEqual(kinds('[rb=ねこ]猫[/rb]'), ['unknown-tag', 'unknown-tag']);
});

test('tip の不備を検出する', () => {
    assert.deepEqual(kinds('[tip=説明]単語'), ['unclosed-tip']);
    assert.deepEqual(kinds('[tip=説明]1行目\n2行目[/tip]'), ['tip-multiline']);
    assert.deepEqual(kinds('[tip=a][tip=b]x[/tip][/tip]'), ['nested-tip']);
    assert.deepEqual(kinds('[tip=説明]単語[/tip]'), []);
});

test('アタッチメントId の長さ超過を検出する', () => {
    assert.deepEqual(kinds(`[attach=${'a'.repeat(33)}]`), ['attach-id-too-long']);
    assert.deepEqual(kinds(`[attach=${'a'.repeat(32)}]`), []);
});

test('装飾の上限超過を検出する', () => {
    const source = '[size=2]'.repeat(25) + 'x';
    const result = validateNyarkDown(source);
    assert.equal(result.length, 1);
    assert.equal(result[0].kind, 'decoration-limit');
    assert.equal(result[0].index, source.indexOf('[size=2]', 1) > 0 ? '[size=2]'.repeat(24).length : 0);
});
