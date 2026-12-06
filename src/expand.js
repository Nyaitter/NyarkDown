import {
    resolveBracketTagName,
    isBracketCloseTagFor,
    resolveStandaloneTagName,
    matchAttachElementAt,
} from './tags.js';
import {
    resolveDecorationName,
    resolveDirectiveName,
    parseDecorationValue,
    isEscapedDecorationStart,
    DECORATION_DIRECTIVE_PATTERN,
} from './decorations.js';
import { getSafeHttpUrl } from './utils.js';
import { convertMathToMathML, matchMathSpanAt } from './math.js';
import { renderDrawSvg, matchDrawSpanAt } from './draw.js';

const INLINE_CONTENT_LIMITS = {
    '**': 500,
    '*': 500,
    '~~': 500,
    '==': 500,
    '++': 500,
    '||': 1000,
    '^': 200,
    '~': 200,
};

const FOOTNOTE_LABEL_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const OBJ_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const ANIMATION_LIMITS = { definitions: 50, animates: 100, codesPerAnimate: 24 };

const PARSE_STEP_LIMIT_EXCEEDED = Symbol('parseStepLimitExceeded');

// タグの文字列の中の名前の部分だけを正式名へ差し替える。
function expandTagName(tagText, writtenName, fullName) {
    if (!writtenName || writtenName === fullName) return tagText;
    const offset = tagText.startsWith('[/') ? 2 : 1;
    return tagText.slice(0, offset) + fullName + tagText.slice(offset + writtenName.length);
}

// 閉じタグの名前を正式名へ差し替える。[/] は専用コードなのでそのまま返す。
function expandCloseTag(closeText, fullName) {
    const name = closeText.slice(2, -1);
    return name ? expandTagName(closeText, name, fullName) : closeText;
}

function expandSpanText(span, fullName) {
    return expandTagName(span.openText, span.openText.slice(1, -1), fullName)
        + span.innerSource
        + expandCloseTag(span.closeText, fullName);
}

// レンダラーと同じ規則でエスケープをプレースホルダへ置き換える。
function preprocessEscapes(text) {
    let prefix = '\uE000';
    while (text.includes(prefix)) prefix += '\uE000';
    const escaped = [];
    const processed = text.replace(
        /^```[^`\r\n]*\r?\n[\s\S]*?^```\s*$|`[^`\r\n]{1,500}`|\\(\*\*|~~|\|\||==|\+\+)|\\([\\`*_[\]{}()#+\-.!~^=|>\/])/gm,
        (match, pair, character) => {
            if (pair === undefined && character === undefined) return match;
            const token = `${prefix}${escaped.length}\uE001`;
            escaped.push(pair ?? character);
            return token;
        },
    );
    const placeholderPattern = new RegExp(`${prefix}(\\d+)\uE001`, 'g');
    const restore = (value) => value.replace(
        placeholderPattern,
        (_, index) => `\\${escaped[Number(index)]}`,
    );
    return { processed, restore };
}

function collectFootnoteLabels(processed) {
    const labels = new Set();
    let inFence = false;
    for (const line of processed.split('\n')) {
        if (/^```/.test(line)) { inFence = !inFence; continue; }
        if (inFence) continue;
        const match = /^\[\^([A-Za-z0-9_-]{1,32})\]:[ \t]*/.exec(line);
        if (match && FOOTNOTE_LABEL_PATTERN.test(match[1])) labels.add(match[1]);
    }
    return labels;
}

// プレーンなテキスト内での ruby と tip の対の名前を正式名へ広げる。
// リンクのラベルなど、装飾が効かない場所で使う。
function rewritePlainPair(text) {
    const expandPair = (value, fullName) => value.replace(
        /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/gi,
        (match, openName, arg, base, closeName) => (resolveBracketTagName(openName) === fullName && isBracketCloseTagFor(closeName, fullName)
            ? `${expandTagName(`[${openName}=${arg}]`, openName, fullName)}${base}${closeName ? `[/${fullName}]` : '[/]'}`
            : match),
    );
    return expandPair(expandPair(text, 'ruby'), 'tip');
}

// エスケープのプレースホルダ化をしたテキストを走査し、解決できる
// 省略形の名前を正式名へ広げる。レンダラーのインライン解析と同じ規則で
// 構文をたどるため、広げた結果の描画は元の文と変わらない。
function walkInline(source, restore, footnoteLabels) {
    const length = source.length;

    // レンダラーと同じ作業量の上限。超えたら広げずにそのまま返す。
    const stepLimit = 1000 + Math.min(length * 50, 50000);
    let stepCount = 0;

    const rewriteTextRun = (run) => {
        let output = '';
        let previousIndex = 0;
        let directiveCount = 0;
        let match;
        const pattern = new RegExp(DECORATION_DIRECTIVE_PATTERN.source, 'gi');
        while ((match = pattern.exec(run)) !== null) {
            if (!match[0].startsWith('[/') && match[3] === undefined && match[2]) {
                const bracketName = resolveBracketTagName(match[2]);
                if (bracketName === 'math' || bracketName === 'draw') {
                    const span = bracketName === 'math'
                        ? matchMathSpanAt(run, match.index)
                        : matchDrawSpanAt(run, match.index);
                    const rendered = span
                        ? (bracketName === 'math'
                            ? convertMathToMathML(restore(span.innerSource))
                            : renderDrawSvg(restore(span.innerSource)))
                        : null;
                    if (span && rendered) {
                        output += run.slice(previousIndex, match.index);
                        output += expandSpanText(span, bracketName);
                        previousIndex = span.end;
                        pattern.lastIndex = span.end;
                        continue;
                    }
                }
            }
            let replacement = null;
            if (match[0].startsWith('[/')) {
                const resetName = match[1] ? resolveDecorationName(match[1]) : 'all';
                if (resetName) {
                    replacement = match[1] ? expandTagName(match[0], match[1], resetName) : match[0];
                }
            } else {
                const name = match[2] ? resolveDirectiveName(match[2], match[3] !== undefined) : null;
                const parsedValue = name ? parseDecorationValue(name, match[3]) : null;
                if (name && parsedValue !== null && directiveCount < 24) {
                    directiveCount += 1;
                    replacement = expandTagName(match[0], match[2], name);
                }
            }
            if (replacement === null) continue;
            output += run.slice(previousIndex, match.index) + replacement;
            previousIndex = pattern.lastIndex;
        }
        return output + run.slice(previousIndex);
    };

    const parseSequence = (start, stopMarker, limit) => {
        let output = '';
        let textStart = start;
        let index = start;
        const flushText = (end) => {
            if (end > textStart) output += rewriteTextRun(source.slice(textStart, end));
        };
        while (index < length) {
            stepCount += 1;
            if (stepCount > stepLimit) throw PARSE_STEP_LIMIT_EXCEEDED;
            if (stopMarker && source.startsWith(stopMarker, index)) {
                flushText(index);
                return { output, next: index + stopMarker.length, closed: true };
            }
            if (index > limit) break;
            if (stopMarker && source[index] === '\n') break;
            const char = source[index];
            const pair = source.slice(index, index + 2);
            if (char === '`') {
                const closeIndex = source.indexOf('`', index + 1);
                const content = closeIndex === -1 ? '' : source.slice(index + 1, closeIndex);
                if (closeIndex === -1 || content.length < 1 || content.length > 500 || content.includes('\n')) {
                    index += 1;
                    continue;
                }
                flushText(index);
                output += source.slice(index, closeIndex + 1);
                index = closeIndex + 1;
                textStart = index;
                continue;
            }
            if (pair === '[[') {
                const closeIndex = source.indexOf(']]', index + 2);
                const content = closeIndex === -1 ? '' : source.slice(index + 2, closeIndex);
                if (closeIndex === -1 || content.length < 1 || content.length > 100 || content.includes(']') || content.includes('\n')) {
                    index += 2;
                    continue;
                }
                flushText(index);
                output += source.slice(index, closeIndex + 2);
                index = closeIndex + 2;
                textStart = index;
                continue;
            }
            if (char === '[') {
                const rest = source.slice(index);
                const footnoteMatch = /^\[\^([A-Za-z0-9_-]{1,32})\]/.exec(rest);
                if (footnoteMatch && footnoteLabels.has(footnoteMatch[1])) {
                    flushText(index);
                    output += footnoteMatch[0];
                    index += footnoteMatch[0].length;
                    textStart = index;
                    continue;
                }
                const linkMatch = /^\[([^\]\r\n]{1,200})\]\((https?:\/\/[^\s<>"']{1,2048})\)/.exec(rest);
                if (linkMatch) {
                    flushText(index);
                    output += getSafeHttpUrl(linkMatch[2])
                        ? `[${rewritePlainPair(linkMatch[1])}](${linkMatch[2]})`
                        : rewriteTextRun(linkMatch[0]);
                    index += linkMatch[0].length;
                    textStart = index;
                    continue;
                }
                const attachMatch = matchAttachElementAt(rest);
                if (attachMatch && resolveStandaloneTagName(attachMatch[1]) === 'attach') {
                    flushText(index);
                    output += expandTagName(attachMatch[0], attachMatch[1], 'attach');
                    index += attachMatch[0].length;
                    textStart = index;
                    continue;
                }
                const mathSpan = matchMathSpanAt(source, index);
                if (mathSpan && convertMathToMathML(restore(mathSpan.innerSource))) {
                    flushText(index);
                    output += expandSpanText(mathSpan, 'math');
                    index = mathSpan.end;
                    textStart = index;
                    continue;
                }
                const drawSpan = matchDrawSpanAt(source, index);
                if (drawSpan && renderDrawSvg(restore(drawSpan.innerSource))) {
                    flushText(index);
                    output += expandSpanText(drawSpan, 'draw');
                    index = drawSpan.end;
                    textStart = index;
                    continue;
                }
                const rubyMatch = /^\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/i.exec(rest);
                if (
                    rubyMatch
                    && resolveBracketTagName(rubyMatch[1]) === 'ruby'
                    && isBracketCloseTagFor(rubyMatch[4], 'ruby')
                ) {
                    flushText(index);
                    output += expandTagName(`[${rubyMatch[1]}=${rubyMatch[2]}]`, rubyMatch[1], 'ruby')
                        + rubyMatch[3]
                        + expandCloseTag(`[/${rubyMatch[4]}]`, 'ruby');
                    index += rubyMatch[0].length;
                    textStart = index;
                    continue;
                }
                const tipOpen = /^\[([a-z]{1,6})=([^\]\r\n]{1,100})\]/.exec(rest);
                if (tipOpen && resolveBracketTagName(tipOpen[1]) === 'tip') {
                    const innerStart = index + tipOpen[0].length;
                    const closePattern = /\[\/([a-z]{0,6})\]/g;
                    closePattern.lastIndex = innerStart;
                    let tipClose = null;
                    let candidate;
                    while ((candidate = closePattern.exec(source)) !== null) {
                        if (candidate.index - innerStart > 1000) break;
                        if (isBracketCloseTagFor(candidate[1], 'tip')) {
                            tipClose = candidate;
                            break;
                        }
                    }
                    const innerSource = tipClose ? source.slice(innerStart, tipClose.index) : '';
                    let hasNestedTip = false;
                    if (innerSource) {
                        for (const openMatch of innerSource.matchAll(/\[([a-z]{1,6})=[^\]\r\n]{1,100}\]/g)) {
                            if (resolveBracketTagName(openMatch[1]) === 'tip') {
                                hasNestedTip = true;
                                break;
                            }
                        }
                    }
                    if (
                        tipClose
                        && innerSource.length >= 1
                        && !innerSource.includes('\n')
                        && !hasNestedTip
                    ) {
                        flushText(index);
                        textStart = index;
                        const inner = parseSequence(innerStart, null, tipClose.index - 1);
                        if (inner.next === tipClose.index) {
                            output += expandTagName(tipOpen[0], tipOpen[1], 'tip');
                            output += inner.output;
                            output += expandCloseTag(tipClose[0], 'tip');
                            index = tipClose.index + tipClose[0].length;
                            textStart = index;
                            continue;
                        }
                    }
                }
                index += 1;
                continue;
            }
            const marker = ['**', '~~', '==', '++', '||', '*', '^', '~'].find(
                (candidate) => source.startsWith(candidate, index),
            );
            if (!marker) {
                index += 1;
                continue;
            }
            flushText(index);
            textStart = index;
            const inner = parseSequence(
                index + marker.length,
                marker,
                Math.min(limit, index + marker.length + INLINE_CONTENT_LIMITS[marker]),
            );
            if (!inner.closed || inner.next - marker.length <= index + marker.length) {
                index += marker.length;
                continue;
            }
            output += marker + inner.output + marker;
            index = inner.next;
            textStart = index;
        }
        flushText(index);
        return { output, next: index, closed: false };
    };

    try {
        return parseSequence(0, null, length).output;
    } catch (error) {
        if (error !== PARSE_STEP_LIMIT_EXCEEDED) throw error;
        return source;
    }
}

// 独立したインライン文脈（object の中身など）を広げる。
function rewriteInlineText(rawText) {
    const { processed, restore } = preprocessEscapes(rawText);
    return restore(walkInline(processed, restore, collectFootnoteLabels(processed)));
}

// [animate] の中身を広げる。中では装飾コードだけが解決される。
function rewriteAnimateContent(contentSource) {
    let output = '';
    let previousIndex = 0;
    let count = 0;
    const pattern = new RegExp(DECORATION_DIRECTIVE_PATTERN.source, 'gi');
    let match;
    while ((match = pattern.exec(contentSource)) !== null) {
        if (isEscapedDecorationStart(contentSource, match.index)) continue;
        if (count >= ANIMATION_LIMITS.codesPerAnimate) break;
        if (match[0].startsWith('[/')) {
            const resetName = match[1] ? resolveDecorationName(match[1]) : 'all';
            if (!resetName) continue;
            count += 1;
            output += contentSource.slice(previousIndex, match.index);
            output += match[1] ? expandTagName(match[0], match[1], resetName) : match[0];
            previousIndex = pattern.lastIndex;
            continue;
        }
        const name = match[2] ? resolveDirectiveName(match[2], match[3] !== undefined) : null;
        if (!name) continue;
        if (parseDecorationValue(name, match[3]) === null) continue;
        count += 1;
        output += contentSource.slice(previousIndex, match.index);
        output += expandTagName(match[0], match[2], name);
        previousIndex = pattern.lastIndex;
    }
    return output + contentSource.slice(previousIndex);
}

// 本文全体から object の定義と参照、animate を先に集める。
// レンダラーの scanAnimationConstructs と同じ規則で構文をたどる。
function extractAnimationConstructs(source) {
    const constructs = [];
    const definitions = new Map();
    let animateCount = 0;
    let index = 0;
    let inFence = false;
    const length = source.length;

    const findObjectClose = (from) => {
        const pattern = /\[\/([a-z]{0,8})\]/g;
        pattern.lastIndex = from;
        let candidate;
        while ((candidate = pattern.exec(source)) !== null) {
            if (isBracketCloseTagFor(candidate[1], 'object')) {
                return { index: candidate.index, end: candidate.index + candidate[0].length };
            }
        }
        return null;
    };
    const findAnimateClose = (from) => {
        const pattern = /\[(?:\/([a-z]{0,8})|([a-z]{1,8})(?:=[^\]\r\n]{1,200})?)\]/g;
        pattern.lastIndex = from;
        let depth = 1;
        let candidate;
        while ((candidate = pattern.exec(source)) !== null) {
            if (candidate[0].startsWith('[/')) {
                if (resolveBracketTagName(candidate[1]) === 'animate') {
                    depth -= 1;
                    if (depth === 0) return { index: candidate.index, end: candidate.index + candidate[0].length };
                }
                continue;
            }
            if (candidate[2] && resolveBracketTagName(candidate[2]) === 'animate') depth += 1;
        }
        return null;
    };

    while (index < length) {
        const atLineStart = index === 0 || source[index - 1] === '\n';
        if (atLineStart && source.startsWith('```', index)) {
            inFence = !inFence;
            const eol = source.indexOf('\n', index);
            index = eol === -1 ? length : eol + 1;
            continue;
        }
        if (inFence) {
            const eol = source.indexOf('\n', index);
            index = eol === -1 ? length : eol + 1;
            continue;
        }
        const char = source[index];
        if (char === '`') {
            const close = source.indexOf('`', index + 1);
            const eol = source.indexOf('\n', index);
            if (close !== -1 && (eol === -1 || close < eol)) {
                index = close + 1;
                continue;
            }
            index += 1;
            continue;
        }
        if (char !== '[' || isEscapedDecorationStart(source, index)) {
            index += 1;
            continue;
        }
        const rest = source.slice(index);
        const standalone = /^\[([a-z]{1,8})=([^\]\s]{1,40}?)\s*\/\]/.exec(rest);
        if (standalone && resolveBracketTagName(standalone[1]) === 'object' && OBJ_ID_PATTERN.test(standalone[2])) {
            constructs.push({
                kind: 'ref',
                start: index,
                end: index + standalone[0].length,
                openText: standalone[0],
                openName: standalone[1],
            });
            index += standalone[0].length;
            continue;
        }
        const open = /^\[([a-z]{1,8})=([^\]\r\n]{1,200})\]/.exec(rest);
        if (open && resolveBracketTagName(open[1]) === 'object' && OBJ_ID_PATTERN.test(open[2])) {
            const close = findObjectClose(index + open[0].length);
            if (!close) { index += 1; continue; }
            const id = open[2];
            let kind;
            if (definitions.has(id)) {
                kind = 'refdef';
            } else if (definitions.size < ANIMATION_LIMITS.definitions) {
                definitions.set(id, true);
                kind = 'def';
            } else {
                kind = 'stripdef';
            }
            constructs.push({
                kind,
                start: index,
                end: close.end,
                openText: open[0],
                openName: open[1],
                contentStart: index + open[0].length,
                contentEnd: close.index,
                closeText: source.slice(close.index, close.end),
            });
            index = close.end;
            continue;
        }
        if (open && resolveBracketTagName(open[1]) === 'animate') {
            const tokens = open[2].trim().split(/\s+/).filter(Boolean);
            if (tokens.length === 0 || !OBJ_ID_PATTERN.test(tokens[0])) { index += 1; continue; }
            const close = findAnimateClose(index + open[0].length);
            if (!close) { index += 1; continue; }
            animateCount += 1;
            constructs.push({
                kind: 'animate',
                start: index,
                end: close.end,
                openText: open[0],
                openName: open[1],
                contentStart: index + open[0].length,
                contentEnd: close.index,
                closeText: source.slice(close.index, close.end),
                animateIndex: animateCount,
            });
            index = close.end;
            continue;
        }
        index += 1;
    }
    return constructs;
}

function buildConstructReplacement(construct, source) {
    const content = source.slice(construct.contentStart, construct.contentEnd);
    switch (construct.kind) {
        case 'ref':
            return expandTagName(construct.openText, construct.openName, 'object');
        case 'def':
            return expandTagName(construct.openText, construct.openName, 'object')
                + rewriteInlineText(content)
                + expandCloseTag(construct.closeText, 'object');
        case 'animate':
            return expandTagName(construct.openText, construct.openName, 'animate')
                + (construct.animateIndex <= ANIMATION_LIMITS.animates
                    ? rewriteAnimateContent(content)
                    : content)
                + expandCloseTag(construct.closeText, 'animate');
        default:
            return source.slice(construct.start, construct.end);
    }
}

// 本文を広げる。コードブロックの中身はそのまま残す。
function rewriteMainText(source) {
    const { processed, restore } = preprocessEscapes(source);
    const footnoteLabels = collectFootnoteLabels(processed);
    const lines = processed.split('\n');
    const pieces = [];
    let segmentLines = [];
    const flushSegment = () => {
        if (segmentLines.length === 0) return;
        pieces.push(walkInline(segmentLines.join('\n'), restore, footnoteLabels));
        segmentLines = [];
    };
    for (let index = 0; index < lines.length;) {
        const line = lines[index];
        if (/^```[^`\r\n]*$/.test(line)) {
            let endIndex = index + 1;
            while (endIndex < lines.length && !/^```\s*$/.test(lines[endIndex])) {
                endIndex += 1;
            }
            if (endIndex < lines.length) {
                flushSegment();
                pieces.push(lines.slice(index, endIndex + 1).join('\n'));
                index = endIndex + 1;
                continue;
            }
        }
        segmentLines.push(line);
        index += 1;
    }
    flushSegment();
    return restore(pieces.join('\n'));
}

// 省略形で書かれたコードの名前を正式名へ書き直す。解決できない
// 省略形は文字どおりの文として残し、[/] は対象に含めない。
export function expandAbbreviatedTags(input) {
    const source = String(input ?? '');
    const constructs = extractAnimationConstructs(source);
    if (constructs.length === 0) return rewriteMainText(source);

    let tokenPrefix = '\uE002';
    while (source.includes(tokenPrefix)) tokenPrefix += '\uE002';
    const replacements = new Map();
    const nextToken = () => `${tokenPrefix}${replacements.size}\uE003`;

    let text = '';
    let cursor = 0;
    for (const construct of constructs) {
        text += source.slice(cursor, construct.start);
        if (construct.kind === 'stripdef') {
            const openToken = nextToken();
            replacements.set(openToken, expandTagName(construct.openText, construct.openName, 'object'));
            text += openToken;
            text += source.slice(construct.contentStart, construct.contentEnd);
            const closeToken = nextToken();
            replacements.set(closeToken, expandCloseTag(construct.closeText, 'object'));
            text += closeToken;
        } else {
            const token = nextToken();
            replacements.set(token, buildConstructReplacement(construct, source));
            text += token;
        }
        cursor = construct.end;
    }
    text += source.slice(cursor);

    let output = rewriteMainText(text);
    for (const [token, replacement] of replacements) {
        output = output.replaceAll(token, replacement);
    }
    return output;
}
