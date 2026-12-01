import {
    BRACKET_TAG_NAMES,
    STANDALONE_TAG_NAMES,
    ATTACH_ID_MAX_LENGTH,
    resolveBracketTagName,
    resolveStandaloneTagName,
    isBracketCloseTagFor,
} from './tags.js';
import {
    resolveDecorationName,
    resolveDirectiveName,
    parseDecorationValue,
    isEscapedDecorationStart,
} from './decorations.js';

const DECORATION_LIMIT_PER_SEGMENT = 24;
const OBJECT_DEFINITION_LIMIT = 50;
const ANIMATE_LIMIT = 100;
const OBJ_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

function countPrefixMatches(names, prefix) {
    return names.filter((name) => name.startsWith(prefix)).length;
}

// 構文として無効な箇所と、制限を超えた定義を、位置と種別の一覧で返す。
// 表示には使わず、作者のプレビューで注意を出すために使う。
export function validateNyarkDownSource(source) {
    const text = String(source || '');
    const diagnostics = [];
    const report = (index, kind, detail = {}) => {
        diagnostics.push({ index, kind, ...detail });
    };

    // 装飾コード: 無効な値、解決できない名前、区間ごとの個数上限。
    // 個数はブロック（空行区切り）ごとに数える。変換側の数え方に合わせた近似。
    const directivePattern = /\[(?:\/([a-z]{0,9})|([a-z]{1,9})(?:=([^\]\r\n]{1,32}))?)\]/gi;
    let directiveCount = 0;
    let previousEnd = 0;
    let match;
    while ((match = directivePattern.exec(text)) !== null) {
        if (/\n[ \t]*\n/.test(text.slice(previousEnd, match.index))) directiveCount = 0;
        previousEnd = match.index + match[0].length;
        if (isEscapedDecorationStart(text, match.index)) continue;
        if (match[0].startsWith('[/')) {
            const closeName = match[1];
            if (closeName && !resolveDecorationName(closeName) && !resolveBracketTagName(closeName)) {
                const matches = countPrefixMatches(BRACKET_TAG_NAMES, closeName.toLowerCase());
                report(match.index, matches > 1 ? 'ambiguous-tag' : 'unknown-tag', { name: closeName });
            }
            continue;
        }
        const name = match[2];
        const resolved = resolveDirectiveName(name, match[3] !== undefined);
        if (resolved) {
            if (parseDecorationValue(resolved, match[3]) === null) {
                report(match.index, 'invalid-decoration-value', { name: resolved, value: match[3] });
            } else {
                directiveCount += 1;
                if (directiveCount > DECORATION_LIMIT_PER_SEGMENT) {
                    report(match.index, 'decoration-limit', { name: resolved });
                }
            }
            continue;
        }
        // 値の形が合わない装飾名は、値の誤りとして扱う。
        const decorationName = resolveDecorationName(name);
        if (decorationName) {
            report(match.index, 'invalid-decoration-value', { name: decorationName, value: match[3] });
            continue;
        }
        // 装飾でないブラケットタグは ruby / tip / attach / object / animate / math の形だけを見る。
        if (resolveBracketTagName(name) || resolveStandaloneTagName(name)) continue;
        const lower = name.toLowerCase();
        const matches = countPrefixMatches(BRACKET_TAG_NAMES, lower) + countPrefixMatches(STANDALONE_TAG_NAMES, lower);
        report(match.index, matches > 1 ? 'ambiguous-tag' : 'unknown-tag', { name });
    }

    // tip: 閉じタグがないものと、入れ子になっているものを拾う。
    const tipOpenPattern = /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]/g;
    while ((match = tipOpenPattern.exec(text)) !== null) {
        if (resolveBracketTagName(match[1]) !== 'tip') continue;
        if (isEscapedDecorationStart(text, match.index)) continue;
        const innerStart = match.index + match[0].length;
        const closePattern = /\[\/([a-z]{0,6})\]/g;
        closePattern.lastIndex = innerStart;
        let tipClose = null;
        let candidate;
        while ((candidate = closePattern.exec(text)) !== null) {
            if (candidate.index - innerStart > 1000) break;
            if (isBracketCloseTagFor(candidate[1], 'tip')) {
                tipClose = candidate;
                break;
            }
        }
        if (!tipClose) {
            report(match.index, 'unclosed-tip');
            continue;
        }
        const innerSource = text.slice(innerStart, tipClose.index);
        if (innerSource.includes('\n')) {
            report(match.index, 'tip-multiline');
        }
        for (const openMatch of innerSource.matchAll(/\[([a-z]{1,6})=[^\]\r\n]{1,100}\]/g)) {
            if (resolveBracketTagName(openMatch[1]) === 'tip') {
                report(match.index, 'nested-tip');
                break;
            }
        }
    }

    // attach: ID が上限を超える要素は、要素として解釈されない。
    const attachPattern = /\[([a-z]{1,6})=([^\]\s]+?)(?:\s*\/)?\]/g;
    while ((match = attachPattern.exec(text)) !== null) {
        if (resolveStandaloneTagName(match[1]) !== 'attach') continue;
        if (isEscapedDecorationStart(text, match.index)) continue;
        if (match[2].length > ATTACH_ID_MAX_LENGTH) {
            report(match.index, 'attach-id-too-long', { id: match[2] });
        }
    }

    // object / animate / math: 閉じタグの欠落、Id の形式、個数の上限。
    const objectOpenPattern = /\[([a-z]{1,8})=([^\]\r\n]{1,200})\]/g;
    let objectCount = 0;
    let animateCount = 0;
    while ((match = objectOpenPattern.exec(text)) !== null) {
        if (isEscapedDecorationStart(text, match.index)) continue;
        const resolved = resolveBracketTagName(match[1]);
        if (resolved !== 'object' && resolved !== 'animate') continue;
        const innerStart = match.index + match[0].length;
        if (resolved === 'object') {
            if (!OBJ_ID_PATTERN.test(match[2])) {
                report(match.index, 'invalid-obj-id', { id: match[2] });
                continue;
            }
            const closePattern = /\[\/([a-z]{0,8})\]/g;
            closePattern.lastIndex = innerStart;
            let found = null;
            let candidate;
            while ((candidate = closePattern.exec(text)) !== null) {
                if (isBracketCloseTagFor(candidate[1], 'object')) { found = candidate; break; }
            }
            if (!found) {
                report(match.index, 'unclosed-object');
                continue;
            }
            objectCount += 1;
            if (objectCount > OBJECT_DEFINITION_LIMIT) {
                report(match.index, 'object-limit');
            }
            continue;
        }
        const closePattern = /\[\/([a-z]{0,8})\]/g;
        closePattern.lastIndex = innerStart;
        let found = null;
        let candidate;
        while ((candidate = closePattern.exec(text)) !== null) {
            if (isBracketCloseTagFor(candidate[1], 'animate')) { found = candidate; break; }
        }
        if (!found) {
            report(match.index, 'unclosed-animate');
            continue;
        }
        animateCount += 1;
        if (animateCount > ANIMATE_LIMIT) {
            report(match.index, 'animate-limit');
        }
    }

    const mathOpenPattern = /\[([a-z]{1,8})\]/g;
    while ((match = mathOpenPattern.exec(text)) !== null) {
        if (resolveBracketTagName(match[1]) !== 'math') continue;
        if (isEscapedDecorationStart(text, match.index)) continue;
        const innerStart = match.index + match[0].length;
        const closePattern = /\[\/([a-z]{0,8})\]/g;
        closePattern.lastIndex = innerStart;
        let found = null;
        let candidate;
        while ((candidate = closePattern.exec(text)) !== null) {
            if (candidate.index - innerStart > 1000) break;
            if (isBracketCloseTagFor(candidate[1], 'math')) { found = candidate; break; }
        }
        if (!found) report(match.index, 'unclosed-math');
    }

    const drawOpenPattern = /\[([a-z]{1,8})\]/g;
    while ((match = drawOpenPattern.exec(text)) !== null) {
        if (resolveBracketTagName(match[1]) !== 'draw') continue;
        if (isEscapedDecorationStart(text, match.index)) continue;
        const innerStart = match.index + match[0].length;
        const closePattern = /\[\/([a-z]{0,8})\]/g;
        closePattern.lastIndex = innerStart;
        let found = null;
        let candidate;
        while ((candidate = closePattern.exec(text)) !== null) {
            if (candidate.index - innerStart > 8000) break;
            if (isBracketCloseTagFor(candidate[1], 'draw')) { found = candidate; break; }
        }
        if (!found) report(match.index, 'unclosed-draw');
    }

    diagnostics.sort((a, b) => a.index - b.index);
    return diagnostics;
}
