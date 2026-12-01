import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeHtmlEntities } from '../src/entities.js';

test('名前付き参照', () => {
    assert.equal(decodeHtmlEntities('&amp;'), '&');
    assert.equal(decodeHtmlEntities('&lt;&gt;&quot;&apos;'), '<>"\'');
    assert.equal(decodeHtmlEntities('&notin;'), '∉');
    assert.equal(decodeHtmlEntities('&ThickSpace;'), '\u205F\u200A');
    assert.equal(decodeHtmlEntities('&acE;'), '\u223E\u0333');
    assert.equal(decodeHtmlEntities('&unknownentity;'), '&unknownentity;');
});

test('セミコロンなしの旧来参照', () => {
    assert.equal(decodeHtmlEntities('&amp'), '&');
    assert.equal(decodeHtmlEntities('&ampx'), '&x');
    assert.equal(decodeHtmlEntities('&notit;'), '¬it;');
    assert.equal(decodeHtmlEntities('&Aacute'), 'Á');
    assert.equal(decodeHtmlEntities('&ThickSpace'), '&ThickSpace');
    assert.equal(decodeHtmlEntities('&fjlig'), '&fjlig');
});

test('数値参照', () => {
    assert.equal(decodeHtmlEntities('&#65;'), 'A');
    assert.equal(decodeHtmlEntities('&#x41;'), 'A');
    assert.equal(decodeHtmlEntities('&#X41;'), 'A');
    assert.equal(decodeHtmlEntities('&#65'), 'A');
    assert.equal(decodeHtmlEntities('&#0;'), '�');
    assert.equal(decodeHtmlEntities('&#x0;'), '�');
    assert.equal(decodeHtmlEntities('&#128;'), '€');
    assert.equal(decodeHtmlEntities('&#159;'), 'Ÿ');
    assert.equal(decodeHtmlEntities('&#xD800;'), '�');
    assert.equal(decodeHtmlEntities('&#xD83D;&#xDE00;'), '��');
    assert.equal(decodeHtmlEntities('&#x110000;'), '�');
    assert.equal(decodeHtmlEntities('&#x10FFFF;'), '\u{10FFFF}');
    assert.equal(decodeHtmlEntities('&#xZZ;'), '&#xZZ;');
    assert.equal(decodeHtmlEntities('&#;'), '&#;');
});

test('改行の正規化は & を含む文字列でのみ起きる', () => {
    assert.equal(decodeHtmlEntities('a\r\nb\rc'), 'a\r\nb\rc');
    assert.equal(decodeHtmlEntities('a\r\nb\rc&amp;'), 'a\nb\nc&');
    assert.equal(decodeHtmlEntities('&#13;'), '\n');
    assert.equal(decodeHtmlEntities('&#13;&#10;'), '\n');
    assert.equal(decodeHtmlEntities('&#10;&#13;'), '\n\n');
});

test('NUL は除去され参照の形成を妨げる', () => {
    assert.equal(decodeHtmlEntities('a\0b&amp;'), 'ab&');
    assert.equal(decodeHtmlEntities('&\0amp;'), '&amp;');
    assert.equal(decodeHtmlEntities('a\0b'), 'a\0b');
});
