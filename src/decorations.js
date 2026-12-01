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

// East Asian Width が Wide または Fullwidth の文字。
const WIDE_CHARACTER_PATTERN =
    /[\u1100-\u115F\u2329\u232A\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4C6\uA960-\uA97C\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE52\uFE54-\uFE66\uFE68-\uFE6B\uFF00-\uFF60\uFFE0-\uFFE6\u{16FE0}-\u{16FE4}\u{17000}-\u{1884F}\u{18B00}-\u{18CD5}\u{1B000}-\u{1B152}\u{1B164}-\u{1B167}\u{1B170}-\u{1B2FB}\u{1F004}\u{1F0CF}\u{1F18E}\u{1F191}-\u{1F19A}\u{1F200}-\u{1F202}\u{1F210}-\u{1F23B}\u{1F240}-\u{1F248}\u{1F250}-\u{1F251}\u{1F260}-\u{1F265}\u{1F300}-\u{1F320}\u{1F32D}-\u{1F335}\u{1F337}-\u{1F37C}\u{1F37E}-\u{1F393}\u{1F3A0}-\u{1F3CA}\u{1F3CF}-\u{1F3D3}\u{1F3E0}-\u{1F3F0}\u{1F3F4}\u{1F3F8}-\u{1F43E}\u{1F440}\u{1F442}-\u{1F4FC}\u{1F4FF}-\u{1F53D}\u{1F54B}-\u{1F54E}\u{1F550}-\u{1F567}\u{1F57A}\u{1F595}-\u{1F596}\u{1F5A4}\u{1F5FB}-\u{1F64F}\u{1F680}-\u{1F6C5}\u{1F6CC}\u{1F6D0}-\u{1F6D2}\u{1F6D5}-\u{1F6D7}\u{1F6DC}-\u{1F6DF}\u{1F6EB}-\u{1F6EC}\u{1F6F4}-\u{1F6FC}\u{1F7E0}-\u{1F7EB}\u{1F7F0}\u{1F900}-\u{1FAFF}\u{20000}-\u{2A6DF}\u{2A700}-\u{2B73F}\u{2B740}-\u{2B81F}\u{2B820}-\u{2CEAF}\u{2CEB0}-\u{2EBE0}\u{2EBF0}-\u{2F73F}\u{2F800}-\u{2FA1F}\u{30000}-\u{3134F}\u{31350}-\u{323AF}]/u;

export function containsWideCharacter(text) {
    return WIDE_CHARACTER_PATTERN.test(text);
}
