// […]…[/…] 形式の装飾タグの正式名。省略形はこの正式名への前方一致で解決する。
export const BRACKET_TAG_NAMES = [
    'color', 'size', 'rotate', 'x', 'y', 'ruby', 'tip',
    'object', 'animate', 'math', 'draw',
    'opacity', 'scale', 'blur', 'spacing', 'bg', 'origin', 'z', 'flip', 'shape',
    'shadow', 'blink', 'reveal', 'hide',
    'weight', 'width', 'outline',
    'leading', 'font', 'dot', 'grad', 'wave', 'double', 'glow', 'skew', 'align',
    'vertical', 'frame', 'indent', 'highlight', 'underline',
];

// タグ名の省略形を正式名へ解決する。前方一致する正式名が1つだけのときに限る。
export function resolveBracketTagName(abbreviation) {
    const prefix = String(abbreviation || '').toLowerCase();
    if (!prefix) return null;
    const matches = BRACKET_TAG_NAMES.filter((name) => name.startsWith(prefix));
    return matches.length === 1 ? matches[0] : null;
}

// 閉じタグが対象の装飾を閉じるか。[/] は全装飾を閉じる専用コードで、
// 前方一致の対象ではないため、どの装飾に対しても閉じタグとして扱う。
export function isBracketCloseTagFor(closeName, tagName) {
    if (!closeName) return true;
    return resolveBracketTagName(closeName) === tagName;
}

// 対の形を持たない単独コードの正式名。単独コードでは末尾の / は任意。
// 対の形も持つコードは、単独で使うときに / が必須になる。
export const STANDALONE_TAG_NAMES = ['attach'];

// 単独コード名の省略形を正式名へ解決する。前方一致する正式名が1つだけのときに限る。
export function resolveStandaloneTagName(abbreviation) {
    const prefix = String(abbreviation || '').toLowerCase();
    if (!prefix) return null;
    const matches = STANDALONE_TAG_NAMES.filter((name) => name.startsWith(prefix));
    return matches.length === 1 ? matches[0] : null;
}

// アタッチメントIDはポスト内で定義される短い識別子で、システムが定義する。
// ユーザーが決めるものではない。attach 要素の挿入はクイック挿入が基本で、
// ID は挿入時にシステムが採番する。
export const ATTACH_ID_MAX_LENGTH = 32;
const ATTACH_ELEMENT_SOURCE = `\\[([a-z]{1,6})=([^\\]\\s]{1,${ATTACH_ID_MAX_LENGTH}}?)(?:\\s*\\/)?\\]`;
const ATTACH_ELEMENT_PATTERN = new RegExp(`^${ATTACH_ELEMENT_SOURCE}`);
const ATTACH_ELEMENT_REGEX = new RegExp(ATTACH_ELEMENT_SOURCE, 'g');

export function createAttachElementRegex() {
    return new RegExp(ATTACH_ELEMENT_SOURCE, 'g');
}

export function matchAttachElementAt(source) {
    return ATTACH_ELEMENT_PATTERN.exec(source);
}

// 本文が参照しているアタッチメントのIDを、出現順に重複なく返す。
export function findAttachReferences(content) {
    const source = String(content || '')
        .replace(/```[\s\S]*?(?:```|$)/g, '')
        .replace(/`[^`\r\n]{1,500}`/g, '');
    const ids = [];
    const seen = new Set();
    for (const match of source.matchAll(ATTACH_ELEMENT_REGEX)) {
        if (resolveStandaloneTagName(match[1]) !== 'attach') continue;
        let slashes = 0;
        for (let i = match.index - 1; i >= 0 && source[i] === '\\'; i -= 1) slashes += 1;
        if (slashes % 2 === 1) continue;
        if (!seen.has(match[2])) {
            seen.add(match[2]);
            ids.push(match[2]);
        }
    }
    return ids;
}
