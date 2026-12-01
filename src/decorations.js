import { resolveBracketTagName } from './tags.js';

const NAMED_COLORS = new Set([
    'black', 'white', 'red', 'green', 'blue', 'yellow', 'orange',
    'purple', 'pink', 'gray', 'grey', 'brown', 'cyan', 'magenta',
    'lime', 'navy', 'teal', 'silver', 'maroon', 'olive', 'aqua',
    'fuchsia',
]);

export const DECORATION_NAMES = ['color', 'size', 'rotate', 'x', 'y'];

// 状態を持つ装飾の名前として解決できた場合だけ正式名を返す。
// 省略形の解決は装飾タグ全体の正式名に対して行うため、rotate と ruby の
// 両方に前方一致する r などは装飾として扱わない。
export function resolveDecorationName(abbreviation) {
    const resolved = resolveBracketTagName(abbreviation);
    return resolved && DECORATION_NAMES.includes(resolved) ? resolved : null;
}

export function parseDecorationValue(name, rawValue) {
    const value = String(rawValue || '').trim().toLowerCase();
    if (name === 'color') {
        if (/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value)) return value;
        return NAMED_COLORS.has(value) ? value : null;
    }
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    const normalized = Math.round(number * 1000) / 1000;
    return Object.is(normalized, -0) ? 0 : normalized;
}

export const ESCAPABLE_CHARS = new Set(['\\', '`', '*', '_', '[', ']', '{', '}', '(', ')', '#', '+', '-', '.', '!', '~', '^', '=', '|', '>', '/']);

export function unescapeDecorationEscapes(value) {
    let output = '';
    for (let index = 0; index < value.length; index += 1) {
        const character = value[index];
        const nextCharacter = value[index + 1];
        if (character === '\\' && ESCAPABLE_CHARS.has(nextCharacter)) {
            output += nextCharacter;
            index += 1;
            continue;
        }
        output += character;
    }
    return output;
}

export function isEscapedDecorationStart(value, index) {
    let slashCount = 0;
    for (let position = index - 1; position >= 0; position -= 1) {
        if (value[position] !== '\\') break;
        slashCount += 1;
    }
    return slashCount % 2 === 1;
}

export const DECORATION_DIRECTIVE_PATTERN =
    /\[(?:\/([a-z]{0,6})|([a-z]{1,6})=([^\]\r\n]{1,32}))\]/gi;
