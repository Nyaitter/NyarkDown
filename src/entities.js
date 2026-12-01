import { NAMED_CHARACTER_REFERENCES } from './entities-data.js';

// 数値参照で 0x80–0x9F が指す文字は、HTML 標準の対応表で置き換える。
const NUMERIC_REFERENCE_REPLACEMENTS = {
    0x80: 0x20AC, 0x81: 0x0081, 0x82: 0x201A, 0x83: 0x0192,
    0x84: 0x201E, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021,
    0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160, 0x8B: 0x2039,
    0x8C: 0x0152, 0x8D: 0x008D, 0x8E: 0x017D, 0x8F: 0x008F,
    0x90: 0x0090, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201C,
    0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
    0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A,
    0x9C: 0x0153, 0x9D: 0x009D, 0x9E: 0x017E, 0x9F: 0x0178,
};

const MAX_REFERENCE_LENGTH = 32;

function resolveNumericReference(codePoint) {
    if (codePoint === 0 || codePoint > 0x10FFFF) return '�';
    if (codePoint >= 0xD800 && codePoint <= 0xDFFF) return '�';
    const replacement = NUMERIC_REFERENCE_REPLACEMENTS[codePoint];
    if (replacement !== undefined) return String.fromCodePoint(replacement);
    return String.fromCodePoint(codePoint);
}

// HTML の文字参照を、DOM を使わずにデコードする。ブラウザが textarea の
// innerHTML 経由でデコードする結果に合わせ、NUL は除去し、改行は LF にそろえる。
// & を含まない文字列はデコード自体が起きないため、そのまま返す。
export function decodeHtmlEntities(value) {
    const source = String(value ?? '');
    if (!source.includes('&')) return source;
    let output = '';
    let index = 0;
    while (index < source.length) {
        const character = source[index];
        if (character === '\0') {
            index += 1;
            continue;
        }
        if (character !== '&') {
            output += character;
            index += 1;
            continue;
        }
        const rest = source.slice(index + 1, index + 1 + MAX_REFERENCE_LENGTH + 10);
        const numeric = /^#(?:[xX]([0-9a-fA-F]+)|([0-9]+));?/.exec(source.slice(index + 1));
        if (numeric) {
            const digits = (numeric[1] ?? numeric[2]).replace(/^0+/, '') || '0';
            const codePoint = digits.length > 8 ? 0x110000 : parseInt(digits, numeric[1] ? 16 : 10);
            output += resolveNumericReference(codePoint);
            index += 1 + numeric[0].length;
            continue;
        }
        let matched = null;
        const limit = Math.min(MAX_REFERENCE_LENGTH, rest.length);
        for (let length = limit; length >= 1; length -= 1) {
            const candidate = rest.slice(0, length);
            if (Object.prototype.hasOwnProperty.call(NAMED_CHARACTER_REFERENCES, candidate)) {
                matched = candidate;
                break;
            }
        }
        if (matched !== null) {
            output += NAMED_CHARACTER_REFERENCES[matched];
            index += 1 + matched.length;
            continue;
        }
        output += '&';
        index += 1;
    }
    return output.replace(/\r\n?/g, '\n');
}
