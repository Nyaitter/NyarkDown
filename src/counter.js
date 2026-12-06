import { decodeHtmlEntities } from './entities.js';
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
const ALERT_MARKER_PATTERN = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i;
const OBJ_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

const PARSE_STEP_LIMIT_EXCEEDED = Symbol('parseStepLimitExceeded');

function isTableDelimiter(line) {
    if (!line.includes('|')) return false;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|');
    if (cells.length === 0) return false;
    return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function splitTableCells(line) {
    return line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
}

// NyarkDown ソースの有効文字数を数える。記法の記号は数えず、
// 表示される中身のテキストを String.length で数える。
// 括弧の装飾コードは、コード分の合計文字数の 1/3（切り上げ）を数える。
// 省略形の名前は正式名の長さで数える。
export function countEffectiveCharacters(input) {
    const normalized = decodeHtmlEntities(String(input ?? '')).replace(/\r\n?/g, '\n');

    // レンダラーと同じ規則でエスケープをプレースホルダへ置き換える。
    let prefix = '\uE000';
    while (normalized.includes(prefix)) prefix += '\uE000';
    const escaped = [];
    const source = normalized.replace(
        /^```[^`\r\n]*\r?\n[\s\S]*?^```\s*$|`[^`\r\n]{1,500}`|\\(\*\*|~~|\|\||==|\+\+)|\\([\\`*_[\]{}()#+\-.!~^=|>\/])/gm,
        (match, pair, character) => {
            if (pair === undefined && character === undefined) return match;
            const token = `${prefix}${escaped.length}\uE001`;
            escaped.push(pair ?? character);
            return token;
        },
    );
    const placeholderPattern = new RegExp(`${prefix}(\\d+)\uE001`, 'g');
    const restoreText = (text) => text.replace(
        placeholderPattern,
        (_, index) => escaped[Number(index)],
    );
    const restoreSource = (text) => text.replace(
        placeholderPattern,
        (_, index) => `\\${escaped[Number(index)]}`,
    );

    // プレーンなテキスト断片の文字数。ルビの読みと tip の文は数えない。
    const countPlainRun = (text) => {
        const substituted = text
            .replace(
                /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/gi,
                (match, openName, _arg, base, closeName) => (resolveBracketTagName(openName) === 'ruby' && isBracketCloseTagFor(closeName, 'ruby') ? base : match),
            )
            .replace(
                /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/gi,
                (match, openName, _arg, base, closeName) => (resolveBracketTagName(openName) === 'tip' && isBracketCloseTagFor(closeName, 'tip') ? base : match),
            );
        return restoreText(substituted).length;
    };

    // 有効な装飾コードの文字数の合計。最後に 1/3（切り上げ）を加える。
    let decorationCodeLength = 0;

    // テキスト断片の文字数。有効な装飾コードはコード分の合計へ回す。
    const countTextRun = (run) => {
        let count = 0;
        let previousIndex = 0;
        let directiveCount = 0;
        let match;
        const pattern = new RegExp(DECORATION_DIRECTIVE_PATTERN.source, 'gi');
        while ((match = pattern.exec(run)) !== null) {
            count += countPlainRun(run.slice(previousIndex, match.index));
            let valid = false;
            let codeLength = match[0].length;
            if (match[0].startsWith('[/')) {
                const resetName = match[1] ? resolveDecorationName(match[1]) : 'all';
                valid = Boolean(resetName);
                if (valid && match[1]) codeLength += resetName.length - match[1].length;
            } else {
                const name = match[2] ? resolveDirectiveName(match[2], match[3] !== undefined) : null;
                const parsedValue = name ? parseDecorationValue(name, match[3]) : null;
                valid = Boolean(name && parsedValue !== null && directiveCount < 24);
                if (valid) {
                    directiveCount += 1;
                    codeLength += name.length - match[2].length;
                }
            }
            if (valid) decorationCodeLength += codeLength;
            else count += countPlainRun(match[0]);
            previousIndex = pattern.lastIndex;
        }
        return count + countPlainRun(run.slice(previousIndex));
    };

    // 脚注の定義を先に集める。参照された定義の本文だけが文末に出る。
    const footnoteDefs = new Map();
    const footnoteDefIndexes = new Set();
    const footnoteOrder = [];
    const footnoteSeen = new Set();
    {
        const lines = source.split('\n');
        let inFence = false;
        lines.forEach((line, i) => {
            if (/^```/.test(line)) { inFence = !inFence; return; }
            if (inFence) return;
            const match = /^\[\^([A-Za-z0-9_-]{1,32})\]:[ \t]*(.*)$/.exec(line);
            if (match && FOOTNOTE_LABEL_PATTERN.test(match[1])) {
                if (!footnoteDefs.has(match[1])) footnoteDefs.set(match[1], match[2]);
                footnoteDefIndexes.add(i);
            }
        });
    }

    const countInline = (inlineSource) => {
        const length = inlineSource.length;

        // レンダラーと同じ作業量の上限。超えたら記号を解釈せず数える。
        const stepLimit = 1000 + Math.min(length * 50, 50000);
        let stepCount = 0;

        const findObjectClose = (from) => {
            const pattern = /\[\/([a-z]{0,8})\]/g;
            pattern.lastIndex = from;
            let candidate;
            while ((candidate = pattern.exec(inlineSource)) !== null) {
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
            while ((candidate = pattern.exec(inlineSource)) !== null) {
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

        const parseSequence = (start, stopMarker, limit) => {
            let count = 0;
            let textStart = start;
            let index = start;
            const flushText = (end) => {
                if (end > textStart) count += countTextRun(inlineSource.slice(textStart, end));
            };
            while (index < length) {
                stepCount += 1;
                if (stepCount > stepLimit) throw PARSE_STEP_LIMIT_EXCEEDED;
                if (stopMarker && inlineSource.startsWith(stopMarker, index)) {
                    flushText(index);
                    return { count, next: index + stopMarker.length, closed: true };
                }
                if (index > limit) break;
                if (stopMarker && inlineSource[index] === '\n') break;
                const char = inlineSource[index];
                const pair = inlineSource.slice(index, index + 2);
                if (char === '`') {
                    const closeIndex = inlineSource.indexOf('`', index + 1);
                    const content = closeIndex === -1 ? '' : inlineSource.slice(index + 1, closeIndex);
                    if (closeIndex === -1 || content.length < 1 || content.length > 500 || content.includes('\n')) {
                        index += 1;
                        continue;
                    }
                    flushText(index);
                    count += content.length;
                    index = closeIndex + 1;
                    textStart = index;
                    continue;
                }
                if (pair === '[[') {
                    const closeIndex = inlineSource.indexOf(']]', index + 2);
                    const content = closeIndex === -1 ? '' : inlineSource.slice(index + 2, closeIndex);
                    if (closeIndex === -1 || content.length < 1 || content.length > 100 || content.includes(']') || content.includes('\n')) {
                        index += 2;
                        continue;
                    }
                    flushText(index);
                    count += restoreText(content).length;
                    index = closeIndex + 2;
                    textStart = index;
                    continue;
                }
                if (char === '[') {
                    const rest = inlineSource.slice(index);
                    const footnoteMatch = /^\[\^([A-Za-z0-9_-]{1,32})\]/.exec(rest);
                    if (footnoteMatch && footnoteDefs.has(footnoteMatch[1])) {
                        flushText(index);
                        if (!footnoteSeen.has(footnoteMatch[1])) {
                            footnoteSeen.add(footnoteMatch[1]);
                            footnoteOrder.push(footnoteMatch[1]);
                        }
                        index += footnoteMatch[0].length;
                        textStart = index;
                        continue;
                    }
                    const linkMatch = /^\[([^\]\r\n]{1,200})\]\((https?:\/\/[^\s<>"']{1,2048})\)/.exec(rest);
                    if (linkMatch) {
                        flushText(index);
                        count += getSafeHttpUrl(linkMatch[2])
                            ? countPlainRun(linkMatch[1])
                            : countTextRun(linkMatch[0]);
                        index += linkMatch[0].length;
                        textStart = index;
                        continue;
                    }
                    const attachMatch = matchAttachElementAt(rest);
                    if (attachMatch && resolveStandaloneTagName(attachMatch[1]) === 'attach') {
                        flushText(index);
                        index += attachMatch[0].length;
                        textStart = index;
                        continue;
                    }
                    const mathSpan = matchMathSpanAt(inlineSource, index);
                    if (mathSpan) {
                        const inner = restoreSource(mathSpan.innerSource);
                        if (convertMathToMathML(inner)) {
                            flushText(index);
                            count += inner.length;
                            index = mathSpan.end;
                            textStart = index;
                            continue;
                        }
                    }
                    const drawSpan = matchDrawSpanAt(inlineSource, index);
                    if (drawSpan && renderDrawSvg(restoreSource(drawSpan.innerSource))) {
                        flushText(index);
                        index = drawSpan.end;
                        textStart = index;
                        continue;
                    }
                    const objectRef = /^\[([a-z]{1,8})=([^\]\s]{1,40}?)\s*\/\]/.exec(rest);
                    if (objectRef && resolveBracketTagName(objectRef[1]) === 'object' && OBJ_ID_PATTERN.test(objectRef[2])) {
                        flushText(index);
                        index += objectRef[0].length;
                        textStart = index;
                        continue;
                    }
                    const bracketOpen = /^\[([a-z]{1,8})=([^\]\r\n]{1,200})\]/.exec(rest);
                    if (bracketOpen && resolveBracketTagName(bracketOpen[1]) === 'object' && OBJ_ID_PATTERN.test(bracketOpen[2])) {
                        const close = findObjectClose(index + bracketOpen[0].length);
                        if (close) {
                            flushText(index);
                            count += countInline(inlineSource.slice(index + bracketOpen[0].length, close.index));
                            index = close.end;
                            textStart = index;
                            continue;
                        }
                    }
                    if (bracketOpen && resolveBracketTagName(bracketOpen[1]) === 'animate') {
                        const tokens = bracketOpen[2].trim().split(/\s+/).filter(Boolean);
                        if (tokens.length > 0 && OBJ_ID_PATTERN.test(tokens[0])) {
                            const close = findAnimateClose(index + bracketOpen[0].length);
                            if (close) {
                                flushText(index);
                                index = close.end;
                                textStart = index;
                                continue;
                            }
                        }
                    }
                    const rubyMatch = /^\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/i.exec(rest);
                    if (
                        rubyMatch
                        && resolveBracketTagName(rubyMatch[1]) === 'ruby'
                        && isBracketCloseTagFor(rubyMatch[4], 'ruby')
                    ) {
                        flushText(index);
                        count += countTextRun(rubyMatch[3]);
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
                        while ((candidate = closePattern.exec(inlineSource)) !== null) {
                            if (candidate.index - innerStart > 1000) break;
                            if (isBracketCloseTagFor(candidate[1], 'tip')) {
                                tipClose = candidate;
                                break;
                            }
                        }
                        const innerSource = tipClose ? inlineSource.slice(innerStart, tipClose.index) : '';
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
                                count += inner.count;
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
                    (candidate) => inlineSource.startsWith(candidate, index),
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
                count += inner.count;
                index = inner.next;
                textStart = index;
            }
            flushText(index);
            return { count, next: index, closed: false };
        };

        const savedDecorationCodeLength = decorationCodeLength;
        try {
            return parseSequence(0, null, length).count;
        } catch (error) {
            if (error !== PARSE_STEP_LIMIT_EXCEEDED) throw error;
            decorationCodeLength = savedDecorationCodeLength;
            return countTextRun(inlineSource);
        }
    };

    // 閉じていない [draw] の開始位置。閉じたものは読み飛ばす。無ければ -1。
    const findUnclosedDrawStart = (text) => {
        const openPattern = /\[([a-z]{1,8})\]/g;
        let match;
        let unclosedStart = -1;
        while ((match = openPattern.exec(text)) !== null) {
            if (resolveBracketTagName(match[1]) !== 'draw') continue;
            const span = matchDrawSpanAt(text, match.index);
            if (span) {
                openPattern.lastIndex = span.end;
            } else if (!isEscapedDecorationStart(text, match.index)) {
                unclosedStart = match.index;
            }
        }
        return unclosedStart;
    };

    const lines = source.split('\n');

    const drawClosesLater = (text, start, fromIndex) => {
        let candidate = text;
        for (let i = fromIndex + 1; i < lines.length; i += 1) {
            candidate += `\n${lines[i]}`;
            if (candidate.length - start > 8100) return false;
            if (matchDrawSpanAt(candidate, start)) return true;
        }
        return false;
    };

    let total = 0;
    const paragraphLines = [];
    const flushParagraph = () => {
        if (paragraphLines.length === 0) return;
        total += countInline(paragraphLines.join('\n'));
        paragraphLines.length = 0;
    };

    for (let index = 0; index < lines.length;) {
        const line = lines[index];

        if (footnoteDefIndexes.has(index)) {
            flushParagraph();
            index += 1;
            continue;
        }

        if (/^```[^`\r\n]*$/.test(line)) {
            let endIndex = index + 1;
            while (endIndex < lines.length && !/^```\s*$/.test(lines[endIndex])) {
                endIndex += 1;
            }
            if (endIndex < lines.length) {
                flushParagraph();
                total += lines.slice(index + 1, endIndex).join('\n').length;
                index = endIndex + 1;
                continue;
            }
        }

        if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
            flushParagraph();
            index += 1;
            continue;
        }

        if (line.includes('|') && index + 1 < lines.length && isTableDelimiter(lines[index + 1])) {
            flushParagraph();
            for (const cell of splitTableCells(line)) total += countInline(cell);
            index += 2;
            while (index < lines.length && lines[index].includes('|') && lines[index].trim() !== '') {
                for (const cell of splitTableCells(lines[index])) total += countInline(cell);
                index += 1;
            }
            continue;
        }

        const headingMatch = /^(#{1,6})\s+([^\s].*)$/.exec(line);
        if (headingMatch) {
            flushParagraph();
            total += countInline(headingMatch[2]);
            index += 1;
            continue;
        }

        if (/^> /.test(line)) {
            flushParagraph();
            const quoteLines = [];
            while (index < lines.length && /^> /.test(lines[index])) {
                quoteLines.push(lines[index].replace(/^> /, ''));
                index += 1;
            }
            if (quoteLines.length > 0 && ALERT_MARKER_PATTERN.test(quoteLines[0].trim())) {
                const bodyLines = quoteLines.slice(1);
                if (bodyLines.length) total += countInline(bodyLines.join('\n'));
            } else {
                total += countInline(quoteLines.join('\n'));
            }
            continue;
        }

        if (/^[-*+]\s+(.+)$/.test(line)) {
            flushParagraph();
            while (index < lines.length) {
                const itemMatch = /^[-*+]\s+(.+)$/.exec(lines[index]);
                if (!itemMatch) break;
                const taskMatch = /^\[([ xX])\]\s*(.*)$/.exec(itemMatch[1]);
                total += countInline(taskMatch ? taskMatch[2] : itemMatch[1]);
                index += 1;
            }
            continue;
        }

        if (/^\d{1,3}[.)]\s+(.+)$/.test(line)) {
            flushParagraph();
            while (index < lines.length) {
                const itemMatch = /^\d{1,3}[.)]\s+(.+)$/.exec(lines[index]);
                if (!itemMatch) break;
                total += countInline(itemMatch[1]);
                index += 1;
            }
            continue;
        }

        if (line.trim() === '') {
            const paragraphText = paragraphLines.join('\n');
            const unclosedDrawStart = paragraphLines.length ? findUnclosedDrawStart(paragraphText) : -1;
            if (unclosedDrawStart !== -1 && drawClosesLater(paragraphText, unclosedDrawStart, index)) {
                paragraphLines.push(line);
                index += 1;
                continue;
            }
            flushParagraph();
            index += 1;
            continue;
        }

        paragraphLines.push(line);
        index += 1;
    }

    flushParagraph();

    for (let i = 0; i < footnoteOrder.length; i += 1) {
        const definition = footnoteDefs.get(footnoteOrder[i]);
        if (definition !== undefined) total += countInline(definition);
    }

    return total + Math.ceil(decorationCodeLength / 3);
}
