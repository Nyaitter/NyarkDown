import { escapeHtml, getSafeHttpUrl, getSafeLinkUrl } from './utils.js';
import { decodeHtmlEntities } from './entities.js';
import {
    resolveBracketTagName,
    isBracketCloseTagFor,
    resolveStandaloneTagName,
    ATTACH_ID_MAX_LENGTH,
    matchAttachElementAt,
} from './tags.js';
import {
    resolveDecorationName,
    resolveDirectiveName,
    parseDecorationValue,
    unescapeDecorationEscapes,
    isEscapedDecorationStart,
    containsWideCharacter,
    DECORATION_DIRECTIVE_PATTERN,
    VALUELESS_DECORATION_NAMES,
} from './decorations.js';
import { convertEmoji, replaceCustomEmojis } from './emoji.js';
import { detectCodeLanguage, normalizeCodeLanguage } from './codeLanguage.js';
import { convertMathToMathML, matchMathSpanAt } from './math.js';
import { renderDrawSvg, matchDrawSpanAt } from './draw.js';
import './tipLayer.js';
import { validateNyarkDownSource } from './validate.js';

const URL_REGEX =
    /(https?:\/\/(?:www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b(?:[-a-zA-Z0-9()@:%_\+.~#?&//=;]*))/g;
const HASHTAG_REGEX = /(?<!&)#([^<>\/@#&\s]+)/g;
const MENTION_REGEX = /@(\d+|[A-Za-z0-9._~!$()*,-]{1,32})/g;

const FONT_STACKS = {
    serif: '"Hiragino Mincho ProN","Yu Mincho","MS PMincho",serif',
    sans: '"Hiragino Kaku Gothic ProN","Yu Gothic","MS PGothic",sans-serif',
    mono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
};

const DEFAULT_ALERT_LABELS = {
    note: 'Note',
    tip: 'Tip',
    important: 'Important',
    warning: 'Warning',
    caution: 'Caution',
};

const FOOTNOTE_LABEL_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

function resolveConfigText(value, fallback) {
    const resolved = typeof value === 'function' ? value() : value;
    return resolved === undefined || resolved === null ? fallback : String(resolved);
}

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

const PARSE_STEP_LIMIT_EXCEEDED = Symbol('parseStepLimitExceeded');

// 描画済み HTML を、文字と要素を単位として数えられる形に分ける。
// reveal の表示割合に使う。
function splitRenderedUnits(html) {
    const units = [];
    let index = 0;
    while (index < html.length) {
        const char = html[index];
        if (char === '<') {
            let depth = 0;
            let end = index;
            while (end < html.length) {
                const tagEnd = html.indexOf('>', end);
                if (tagEnd === -1) { end = html.length; break; }
                const tag = html.slice(end === index ? index : end, tagEnd + 1);
                const isClose = /^<\//.test(tag);
                const isSelfClosing = /\/>$/.test(tag) || /^<(?:img|br|hr|input|meta|link)\b/i.test(tag);
                if (isClose) depth -= 1;
                else if (!isSelfClosing) depth += 1;
                end = tagEnd + 1;
                if (depth <= 0) break;
            }
            units.push(html.slice(index, end));
            index = end;
            continue;
        }
        if (char === '&') {
            const entityEnd = html.indexOf(';', index);
            if (entityEnd !== -1 && entityEnd - index <= 10) {
                units.push(html.slice(index, entityEnd + 1));
                index = entityEnd + 1;
                continue;
            }
        }
        const codePoint = html.codePointAt(index);
        const charLength = codePoint > 0xffff ? 2 : 1;
        units.push(html.slice(index, index + charLength));
        index += charLength;
    }
    return units;
}

function applyRevealToHtml(html, fraction) {
    const units = splitRenderedUnits(html);
    if (units.length === 0) return html;
    const visibleCount = Math.round(units.length * fraction);
    return units
        .map((unit, i) => (i < visibleCount
            ? `<span class="nd-unit">${unit}</span>`
            : `<span class="nd-unit" style="visibility:hidden">${unit}</span>`))
        .join('');
}

function renderInlineMarkdown(
    source,
    { renderText, renderLinkLabel, sanitizeUrl, renderSyntax = () => '', renderAttachment = null, renderMathSpan = null, renderDrawSpan = null, renderFootnoteRef = null, spoilerLabel = '' },
) {
    const length = source.length;

    // 対にならない記号が多い入力では、閉じ記号を探す読み直しが際限なく
    // 増える。作業量が上限を超えたら記号を解釈せずテキストとして描く。
    const stepLimit = 1000 + Math.min(length * 50, 50000);
    let stepCount = 0;

    const renderPaired = (marker, inner) => {
        switch (marker) {
            case '**':
                return `${renderSyntax(marker)}<strong>${inner}</strong>${renderSyntax(marker)}`;
            case '*':
                return `${renderSyntax(marker)}<em>${inner}</em>${renderSyntax(marker)}`;
            case '~~':
                return `${renderSyntax(marker)}<del>${inner}</del>${renderSyntax(marker)}`;
            case '==':
                return `${renderSyntax(marker)}<mark class="markdown-mark">${inner}</mark>${renderSyntax(marker)}`;
            case '++':
                return `${renderSyntax(marker)}<ins>${inner}</ins>${renderSyntax(marker)}`;
            case '||':
                return `${renderSyntax(marker)}<span class="markdown-spoiler" role="button" tabindex="0" aria-expanded="false" aria-label="${spoilerLabel}"><span class="markdown-spoiler-content" aria-hidden="true">${inner}</span></span>${renderSyntax(marker)}`;
            case '^':
                return `${renderSyntax(marker)}<sup>${inner}</sup>${renderSyntax(marker)}`;
            case '~':
                return `${renderSyntax(marker)}<sub>${inner}</sub>${renderSyntax(marker)}`;
            default:
                return inner;
        }
    };

    // stopMarker までを読み、対応する閉じ記号があれば closed で返す。
    // 対にならなかった開始記号は文字として残し、中身は呼び出し側で読み直す。
    const parseSequence = (start, stopMarker, limit) => {
        let output = '';
        let textStart = start;
        let index = start;
        const flushText = (end) => {
            if (end > textStart) output += renderText(source.slice(textStart, end));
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
                output += `${renderSyntax('`')}<code>${escapeHtml(content)}</code>${renderSyntax('`')}`;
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
                output += `${renderSyntax('[[')}<kbd class="markdown-kbd">${escapeHtml(content)}</kbd>${renderSyntax(']]')}`;
                index = closeIndex + 2;
                textStart = index;
                continue;
            }
            if (char === '[') {
                const rest = source.slice(index);
                const footnoteMatch = /^\[\^([A-Za-z0-9_-]{1,32})\]/.exec(rest);
                if (footnoteMatch && renderFootnoteRef) {
                    const rendered = renderFootnoteRef(footnoteMatch[1]);
                    if (rendered) {
                        flushText(index);
                        output += rendered;
                        index += footnoteMatch[0].length;
                        textStart = index;
                        continue;
                    }
                }
                const linkMatch = /^\[([^\]\r\n]{1,200})\]\((https?:\/\/[^\s<>"']{1,2048})\)/.exec(rest);
                if (linkMatch) {
                    flushText(index);
                    const safeUrl = sanitizeUrl(linkMatch[2]);
                    output += safeUrl
                        ? `${renderSyntax('[')}<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${renderLinkLabel(linkMatch[1])}</a>${renderSyntax('](')}${renderSyntax(linkMatch[2])}${renderSyntax(')')}`
                        : renderText(linkMatch[0]);
                    index += linkMatch[0].length;
                    textStart = index;
                    continue;
                }
                const attachMatch = matchAttachElementAt(rest);
                if (attachMatch && resolveStandaloneTagName(attachMatch[1]) === 'attach') {
                    flushText(index);
                    const rendered = renderAttachment
                        ? renderAttachment(attachMatch[2], attachMatch[0])
                        : null;
                    output += rendered ?? renderSyntax(attachMatch[0]);
                    index += attachMatch[0].length;
                    textStart = index;
                    continue;
                }
                if (renderMathSpan) {
                    const mathSpan = matchMathSpanAt(source, index);
                    if (mathSpan) {
                        const rendered = renderMathSpan(mathSpan);
                        if (rendered !== null) {
                            flushText(index);
                            output += rendered;
                            index = mathSpan.end;
                            textStart = index;
                            continue;
                        }
                    }
                }
                if (renderDrawSpan) {
                    const drawSpan = matchDrawSpanAt(source, index);
                    if (drawSpan) {
                        const rendered = renderDrawSpan(drawSpan);
                        if (rendered !== null) {
                            flushText(index);
                            output += rendered;
                            index = drawSpan.end;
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
                    const rubyText = escapeHtml(rubyMatch[2]);
                    const baseText = renderText(rubyMatch[3]);
                    output += `${renderSyntax(`[${rubyMatch[1]}=${rubyMatch[2]}]`)}<ruby class="markdown-ruby">${baseText}<rp contenteditable="false">(</rp><rt class="markdown-rt" contenteditable="false">${rubyText}</rt><rp contenteditable="false">)</rp></ruby>${renderSyntax(`[/${rubyMatch[4]}]`)}`;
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
                        // 前のテキストを先に描く。装飾の状態は描画順に依存する。
                        flushText(index);
                        textStart = index;
                        const inner = parseSequence(innerStart, null, tipClose.index - 1);
                        if (inner.next === tipClose.index) {
                            output += `${renderSyntax(`[${tipOpen[1]}=${tipOpen[2]}]`)}<span class="markdown-tip" tabindex="0">${inner.output}<span class="markdown-tip-bubble" contenteditable="false">${escapeHtml(tipOpen[2])}</span></span>${renderSyntax(`[/${tipClose[1]}]`)}`;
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
            // マーカーより前のテキストを先に描く。装飾の状態はテキストの
            // 描画順に依存するため、中身を先に描くと前後の装飾がずれる。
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
            output += renderPaired(marker, inner.output);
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
        return renderText(source);
    }
}

function parseTableAlignments(delimiterLine) {
    const cells = delimiterLine.trim().replace(/^\||\|$/g, '').split('|');
    return cells.map((cell) => {
        const trimmed = cell.trim();
        const left = trimmed.startsWith(':');
        const right = trimmed.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        if (left) return 'left';
        return '';
    });
}

function isTableDelimiter(line) {
    if (!line.includes('|')) return false;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|');
    if (cells.length === 0) return false;
    return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function splitTableCells(line) {
    return line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
}

// 段落をアタッチメント要素の位置で分割する。コード内とエスケープされた要素は対象にしない。
function splitParagraphAtAttachments(text) {
    const parts = [];
    let index = 0;
    let textStart = 0;
    while (index < text.length) {
        const char = text[index];
        if (char === '`') {
            const close = text.indexOf('`', index + 1);
            index = close === -1 ? index + 1 : close + 1;
            continue;
        }
        if (char === '\\') {
            index += 2;
            continue;
        }
        if (char === '[') {
            const match = matchAttachElementAt(text.slice(index));
            if (match && resolveStandaloneTagName(match[1]) === 'attach') {
                if (index > textStart) parts.push({ type: 'text', value: text.slice(textStart, index) });
                parts.push({ type: 'attach', value: match[0] });
                index += match[0].length;
                textStart = index;
                continue;
            }
        }
        index += 1;
    }
    if (parts.length === 0) return null;
    if (textStart < text.length) parts.push({ type: 'text', value: text.slice(textStart) });
    return parts;
}

const ALERT_MARKER_PATTERN = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i;

/**
 * 生HTMLを一切許可しない、投稿・DM用の限定Markdown。
 * 許可記法:
 * - インライン: ***太字斜体*** / **太字** / *斜体* / ~~取り消し線~~ / ==ハイライト== / ++下線++ / `コード` / ||ネタバレ|| / ^上付き^ / ~下付き~ / [[キー]]
 * - リンク: [ラベル](https://example.com)
 * - ブロック: # 〜 ###### 見出し、> 引用、- 箇条書き、1. 番号付きリスト、--- 水平線、| 表 | テーブル、```コードブロック```
 *
 * HTML、外部埋め込み、任意スクリプト属性はすべて無害化する。
 */
function renderLimitedMarkdown(
    input,
    {
        renderText = escapeHtml,
        renderLinkLabel = escapeHtml,
        sanitizeUrl = getSafeLinkUrl,
        renderSyntax = () => '',
        allowHeadings = true,
        allowBlockquotes = true,
        codeBlockChrome = true,
        editorSyntax = false,
        renderAttachment = null,
        renderMathSpan = null,
        renderDrawSpan = null,
        footnoteState = null,
        alertLabels = null,
        consumeBlockHints = null,
        spoilerLabel = 'ネタバレを表示',
        copyLabel = 'コピー',
        copyIcon = '',
    } = {},
) {
    const original = typeof input === 'string' ? input : '';
    let prefix = '\uE000';
    while (original.includes(prefix)) prefix += '\uE000';
    const escaped = [];
    const source = original.replace(/^```[^`\r\n]*\r?\n[\s\S]*?^```\s*$|`[^`\r\n]{1,500}`|\\(\*\*|~~|\|\||==|\+\+)|\\([\\`*_[\]{}()#+\-.!~^=|>\/])/gm, (match, pair, character) => {
        if (pair === undefined && character === undefined) return match;
        const token = `${prefix}${escaped.length}\uE001`;
        escaped.push(pair ?? character);
        return token;
    });
    const renderFootnoteRef = footnoteState
        ? (label) => footnoteState.renderRef(label)
        : null;
    // 数式・図形のソースには、エスケープのプレースホルダでなく元の文字列を渡す。
    const restoreEscapedSource = (text) => {
        let restored = text;
        escaped.forEach((character, index) => {
            restored = restored.replaceAll(`${prefix}${index}\uE001`, `\\${character}`);
        });
        return restored;
    };
    const wrapSpanRenderer = (spanRenderer) => (spanRenderer
        ? (span) => spanRenderer({ ...span, innerSource: restoreEscapedSource(span.innerSource) })
        : null);
    const inlineOptions = {
        renderText,
        renderLinkLabel,
        sanitizeUrl,
        renderSyntax,
        renderAttachment,
        renderMathSpan: wrapSpanRenderer(renderMathSpan),
        renderDrawSpan: wrapSpanRenderer(renderDrawSpan),
        renderFootnoteRef,
        spoilerLabel,
    };
    const renderInline = (value) => renderInlineMarkdown(value, inlineOptions);
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const output = [];
    const paragraphLines = [];

    const takeHintStyle = () => {
        if (!consumeBlockHints) return '';
        const hints = consumeBlockHints();
        const parts = [];
        if (hints.align) parts.push(`text-align:${hints.align}`);
        if (hints.indent !== null && hints.indent !== undefined) parts.push(`text-indent:${hints.indent}em`);
        return parts.length ? ` style="${parts.join(';')}"` : '';
    };
    const discardHints = () => { if (consumeBlockHints) consumeBlockHints(); };

    const flushParagraph = () => {
        if (paragraphLines.length === 0) return;
        const text = paragraphLines.join('\n');
        paragraphLines.length = 0;
        // アタッチメントは本文と同じ行に置かず、段落から独立した行として出す。
        const parts = renderAttachment && !editorSyntax ? splitParagraphAtAttachments(text) : null;
        if (!parts) {
            const inner = renderInline(text);
            output.push(`<p${takeHintStyle()}>${inner}</p>`);
            return;
        }
        const blockHtmls = [];
        for (const part of parts) {
            if (part.type === 'attach') {
                blockHtmls.push(renderInline(part.value));
                continue;
            }
            const trimmed = part.value.replace(/^\n+|\n+$/g, '');
            if (trimmed.trim() === '') continue;
            blockHtmls.push(`<p>${renderInline(trimmed)}</p>`);
        }
        const hintStyle = takeHintStyle();
        if (hintStyle) {
            const target = blockHtmls.findIndex((html) => html.startsWith('<p>'));
            if (target !== -1) blockHtmls[target] = blockHtmls[target].replace(/^<p>/, `<p${hintStyle}>`);
        }
        output.push(...blockHtmls);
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

    // 段落内の [draw] がこの先の行で閉じるかどうか。
    const drawClosesLater = (text, start, fromIndex) => {
        let candidate = text;
        for (let i = fromIndex + 1; i < lines.length; i += 1) {
            candidate += `\n${lines[i]}`;
            if (candidate.length - start > 8100) return false;
            if (matchDrawSpanAt(candidate, start)) return true;
        }
        return false;
    };

    for (let index = 0; index < lines.length;) {
        const line = lines[index];

        // 脚注の定義行は本文には出さず、文末の脚注リストで使う。
        if (footnoteState && footnoteState.defIndexes.has(index)) {
            flushParagraph();
            index += 1;
            continue;
        }

        // 1. コードブロック
        if (/^```[^`\r\n]*$/.test(line)) {
            let endIndex = index + 1;
            while (endIndex < lines.length && !/^```\s*$/.test(lines[endIndex])) {
                endIndex += 1;
            }
            if (endIndex < lines.length) {
                flushParagraph();
                discardHints();
                const codeText = lines.slice(index + 1, endIndex).join('\n');
                const code = escapeHtml(codeText);
                const openingFence = renderSyntax(line.trimEnd());
                const closingFence = renderSyntax('```');
                if (!codeBlockChrome) {
                    output.push(
                        `<pre><code>${openingFence ? `${openingFence}\n` : ''}${code}${closingFence ? `\n${closingFence}` : ''}</code></pre>`,
                    );
                    index = endIndex + 1;
                    continue;
                }
                const fenceInfo = line.slice(3).trim();
                const language = fenceInfo
                    ? normalizeCodeLanguage(fenceInfo)
                    : detectCodeLanguage(codeText);
                output.push(
                    `<div class="markdown-code-block"><div class="markdown-code-header" contenteditable="false"><span class="markdown-code-language">${escapeHtml(language.name)}</span><button type="button" class="markdown-code-copy" aria-label="${escapeHtml(copyLabel)}" title="${escapeHtml(copyLabel)}">${copyIcon}</button></div><pre><code>${code}</code></pre></div>`,
                );
                index = endIndex + 1;
                continue;
            }
        }

        // 2. 水平線 (---, ***, ___)
        if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
            flushParagraph();
            discardHints();
            const syntax = renderSyntax(line);
            output.push(syntax ? `<p class="markdown-editor-rule">${syntax}</p>` : '<hr class="markdown-hr">');
            index += 1;
            continue;
        }

        // 3. テーブル
        if (line.includes('|') && index + 1 < lines.length && isTableDelimiter(lines[index + 1])) {
            flushParagraph();
            discardHints();
            const headerCells = splitTableCells(line);
            const alignments = parseTableAlignments(lines[index + 1]);
            index += 2;

            const bodyRows = [];
            while (index < lines.length && lines[index].includes('|') && lines[index].trim() !== '') {
                bodyRows.push(splitTableCells(lines[index]));
                index += 1;
            }

            const thead = `<thead><tr>${headerCells.map((cell, i) => {
                const align = alignments[i] ? ` style="text-align:${alignments[i]}"` : '';
                return `<th${align}>${renderInline(cell)}</th>`;
            }).join('')}</tr></thead>`;

            const tbody = `<tbody>${bodyRows.map((row) => {
                const cells = editorSyntax ? row : headerCells.map((_, i) => row[i] || '');
                return `<tr>${cells.map((cell, i) => {
                    const align = alignments[i] ? ` style="text-align:${alignments[i]}"` : '';
                    return `<td${align}>${renderInline(cell)}</td>`;
                }).join('')}</tr>`;
            }).join('')}</tbody>`;

            output.push(`<div class="markdown-table-wrapper"><table class="markdown-table">${thead}${tbody}</table></div>`);
            discardHints();
            continue;
        }

        // 4. 見出し (# 〜 ######)
        const headingMatch = /^(#{1,6})\s+([^\s].*)$/.exec(line);
        if (!allowHeadings && headingMatch) {
            flushParagraph();
            output.push(
                `<p>${renderSyntax(headingMatch[1])} ${renderInline(headingMatch[2])}</p>`,
            );
            discardHints();
            index += 1;
            continue;
        }
        if (allowHeadings && headingMatch) {
            flushParagraph();
            const level = headingMatch[1].length;
            const marker = renderSyntax(headingMatch[1]);
            const inner = renderInline(headingMatch[2]);
            output.push(
                `<h${level}${takeHintStyle()}>${marker ? `${marker} ` : ''}${inner}</h${level}>`,
            );
            index += 1;
            continue;
        }

        // 5. 引用
        const quoteMatch = /^> (.*)$/.exec(line);
        if (!allowBlockquotes && quoteMatch) {
            flushParagraph();
            output.push(
                `<p>${renderSyntax('>')} ${renderInline(quoteMatch[1])}</p>`,
            );
            discardHints();
            index += 1;
            continue;
        }
        if (allowBlockquotes && quoteMatch) {
            flushParagraph();
            const quoteLines = [];
            while (index < lines.length && /^> /.test(lines[index])) {
                quoteLines.push(lines[index].replace(/^> /, ''));
                index += 1;
            }
            const marker = renderSyntax('>');
            if (!editorSyntax && alertLabels && quoteLines.length > 0) {
                const alertMatch = ALERT_MARKER_PATTERN.exec(quoteLines[0].trim());
                if (alertMatch) {
                    const type = alertMatch[1].toLowerCase();
                    const bodyLines = quoteLines.slice(1);
                    const body = bodyLines.length ? renderInline(bodyLines.join('\n')) : '';
                    const hintStyle = takeHintStyle();
                    output.push(
                        `<div class="markdown-alert markdown-alert-${type}"${hintStyle}><p class="markdown-alert-title">${escapeHtml(alertLabels[type] || type)}</p>${body ? `<p>${body}</p>` : ''}</div>`,
                    );
                    continue;
                }
            }
            const inner = marker
                ? quoteLines.map((quoteLine) => `${marker} ${renderInline(quoteLine)}`).join('<br>')
                : renderInline(quoteLines.join('\n'));
            output.push(`<blockquote${takeHintStyle()}>${inner}</blockquote>`);
            continue;
        }

        // 6. 箇条書きリスト (タスクリスト - [ ] / - [x] 対応)
        const unorderedMatch = /^[-*+]\s+(.+)$/.exec(line);
        if (unorderedMatch) {
            flushParagraph();
            const items = [];
            while (index < lines.length) {
                const itemMatch = /^[-*+]\s+(.+)$/.exec(lines[index]);
                if (!itemMatch) break;
                const marker = lines[index].match(/^[-*+]\s+/)?.[0] || '';
                const itemText = itemMatch[1];
                const taskMatch = /^\[([ xX])\]\s*(.*)$/.exec(itemText);
                if (taskMatch) {
                    const isChecked = taskMatch[1].toLowerCase() === 'x';
                    const inner = renderInline(taskMatch[2]);
                    items.push(
                        `<li class="markdown-task-item"${takeHintStyle()}><input type="checkbox" class="markdown-task-checkbox" ${isChecked ? 'checked' : ''} disabled aria-disabled="true"> ${inner}</li>`,
                    );
                } else {
                    const inner = renderInline(itemText);
                    items.push(
                        `<li${takeHintStyle()}>${renderSyntax(marker)}${inner}</li>`,
                    );
                }
                index += 1;
            }
            output.push(`<ul>${items.join('')}</ul>`);
            continue;
        }

        // 7. 番号付きリスト
        const orderedMatch = /^\d{1,3}[.)]\s+(.+)$/.exec(line);
        if (orderedMatch) {
            flushParagraph();
            const items = [];
            while (index < lines.length) {
                const itemMatch = /^\d{1,3}[.)]\s+(.+)$/.exec(lines[index]);
                if (!itemMatch) break;
                const marker =
                    lines[index].match(/^\d{1,3}[.)]\s+/)?.[0] || '';
                const inner = renderInline(itemMatch[1]);
                items.push(
                    `<li${takeHintStyle()}>${renderSyntax(marker)}${inner}</li>`,
                );
                index += 1;
            }
            output.push(`<ol>${items.join('')}</ol>`);
            continue;
        }

        // 8. 空行 (エディタでは空白だけの行も入力内容として保持する)
        if (line.trim() === '' && (!editorSyntax || line === '')) {
            // [draw] の途中の空行では段落を切らない。
            const paragraphText = paragraphLines.join('\n');
            const unclosedDrawStart = paragraphLines.length ? findUnclosedDrawStart(paragraphText) : -1;
            if (unclosedDrawStart !== -1 && drawClosesLater(paragraphText, unclosedDrawStart, index)) {
                paragraphLines.push(line);
                index += 1;
                continue;
            }
            flushParagraph();
            output.push('<p class="markdown-empty-line"><br></p>');
            index += 1;
            continue;
        }

        paragraphLines.push(line);
        index += 1;
    }

    flushParagraph();

    if (footnoteState && footnoteState.order.length > 0) {
        const items = [];
        for (let i = 0; i < footnoteState.order.length; i += 1) {
            const label = footnoteState.order[i];
            const number = footnoteState.numbers.get(label);
            const definition = footnoteState.defs.get(label) || '';
            items.push(
                `<li id="ndfn-${footnoteState.seq}-${number}">${renderInline(definition)} <a class="markdown-footnote-back" href="#ndfnref-${footnoteState.seq}-${number}">↩</a></li>`,
            );
        }
        output.push(`<section class="markdown-footnotes"><hr class="markdown-hr"><ol>${items.join('')}</ol></section>`);
    }

    let result = output.join('');
    escaped.forEach((character, index) => {
        result = result.replaceAll(`${prefix}${index}\uE001`, `${renderSyntax('\\')}${escapeHtml(character)}`);
    });
    return result;
}

/**
 * NyarkDownの変換器を作る。
 *
 * config で渡す依存:
 * - resolveUserById(id, userCache): メンション解決用のユーザー取得
 * - resolveUserByHandleId(handleId, userCache): HandleIDからのユーザー取得
 * - getEmojiSetting(): 絵文字設定の取得
 * - getCustomEmojiSet(): カスタム絵文字IDの集合の取得
 * - getCustomEmojiFormats(): カスタム絵文字の画像の拡張子をIDごとに返すMapの取得。省略した絵文字は svg
 * - customEmojiBaseUrl: カスタム絵文字の画像URLの基底
 * - spoilerLabel / copyLabel: 表示文言。関数を渡すと描画のたびに取得する
 * - alertLabels: アラート記法の見出し文言。{ note, tip, important, warning, caution } の
 *   オブジェクトか、それを返す関数を渡す
 * - copyIcon: コードブロックのコピーボタンのアイコン
 */
export function createNyarkDownRenderer(config = {}) {
    const resolveUserById = typeof config.resolveUserById === 'function' ? config.resolveUserById : null;
    const resolveUserByHandleId = typeof config.resolveUserByHandleId === 'function' ? config.resolveUserByHandleId : null;
    const getCustomEmojiSet = typeof config.getCustomEmojiSet === 'function' ? config.getCustomEmojiSet : null;
    const getCustomEmojiFormats = typeof config.getCustomEmojiFormats === 'function' ? config.getCustomEmojiFormats : null;
    const customEmojiBaseUrl = typeof config.customEmojiBaseUrl === 'string' ? config.customEmojiBaseUrl : '';
    let footnoteRenderSeq = 0;

    const getEmoji = (str) => {
        const setting = (typeof config.getEmojiSetting === 'function' ? config.getEmojiSetting() : null) || 'twemoji';
        return convertEmoji(str, setting);
    };

    const resolveAlertLabels = () => {
        const value = typeof config.alertLabels === 'function' ? config.alertLabels() : config.alertLabels;
        if (value && typeof value === 'object') return { ...DEFAULT_ALERT_LABELS, ...value };
        return DEFAULT_ALERT_LABELS;
    };

    /**
     * NyarkDown本文を安全なHTMLへ変換します。
     *
     * @param {string} text 変換対象の本文
     * @param {object} options 表示場所ごとの機能設定。userCacheにはメンション表示名の解決に使用するMapを渡せます
     * @returns {string} サニタイズ済みHTML
     */
    const renderNyarkDown = (
        text,
        {
            allowMarkdown = false,
            editorSyntax = false,
            allowContentDecorations = false,
            codeBlockChrome = true,
            renderAttachment = null,
            allowAnimations = false,
            userCache = new Map(),
        } = {},
    ) => {
        const animationsEnabled = allowAnimations && allowContentDecorations && !editorSyntax;
        const renderSyntax = (syntax) =>
            editorSyntax
                ? `<span class="markdown-syntax">${escapeHtml(syntax)}</span>`
                : '';

        const replaceCustomEmoji = (value) => replaceCustomEmojis(value, {
            customEmojiSet: getCustomEmojiSet ? getCustomEmojiSet() : null,
            customEmojiFormats: getCustomEmojiFormats ? getCustomEmojiFormats() : null,
            baseUrl: customEmojiBaseUrl,
            editorSyntax,
        });

        const decorationDefaults = {
            color: null,
            size: 1,
            rotate: 0,
            x: 0,
            y: 0,
            opacity: 1,
            scale: 1,
            blur: 0,
            spacing: 0,
            bg: null,
            highlight: null,
            origin: null,
            z: null,
            flip: 'none',
            shape: 'none',
            shadow: null,
            blink: null,
            reveal: 1,
            hide: false,
            weight: 1,
            width: 1,
            outline: null,
            leading: null,
            font: null,
            dot: false,
            grad: null,
            wave: false,
            double: false,
            underline: false,
            glow: null,
            skew: 0,
            align: null,
            vertical: false,
            frame: null,
            indent: null,
        };
        const decoration = { ...decorationDefaults };

        // align と indent は段落へ効かせるため、ブロック側へ渡す。
        const blockHints = { align: null, indent: null };
        const consumeBlockHints = () => {
            const hints = { align: blockHints.align, indent: blockHints.indent };
            blockHints.align = null;
            blockHints.indent = null;
            return hints;
        };

        const renderPlainText = (standardText) => {
            const urls = [];
            let processed = unescapeDecorationEscapes(standardText).replace(
                URL_REGEX,
                (url) => {
                    const placeholder = `%%URL_${urls.length}%%`;
                    urls.push(url);
                    return placeholder;
                },
            );
            processed = escapeHtml(processed);
            processed = replaceCustomEmoji(processed);
            processed = getEmoji(processed);

            processed = processed.replace(HASHTAG_REGEX, (_, tagName) => {
                if (/^\d+$/.test(tagName)) {
                    const numericId = parseInt(tagName, 10);
                    const user = resolveUserById ? resolveUserById(numericId, userCache) : null;
                    if (user) {
                        const userName = user.name || `user${numericId}`;
                        return `<a href="#profile/${numericId}" class="hashtag-mention">#${getEmoji(escapeHtml(userName))}</a>`;
                    }
                }
                return `<a href="#search/${encodeURIComponent(tagName)}">#${getEmoji(tagName)}</a>`;
            });
            processed = processed.replace(MENTION_REGEX, (match, token) => {
                if (/^\d+$/.test(token)) {
                    const numericId = parseInt(token, 10);
                    const user = resolveUserById ? resolveUserById(numericId, userCache) : null;
                    if (user) {
                        const userName = user.name || `user${numericId}`;
                        return `<a href="#profile/${numericId}">@${getEmoji(escapeHtml(userName))}</a>`;
                    }
                    return match;
                }
                const handleUser = resolveUserByHandleId ? resolveUserByHandleId(token, userCache) : null;
                if (handleUser) {
                    const userName = handleUser.name || `user${handleUser.id}`;
                    return `<a href="#profile/${Number(handleUser.id)}">@${getEmoji(escapeHtml(userName))}</a>`;
                }
                return match;
            });

            processed = processed.replace(
                /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/gi,
                (match, openName, rt, base, closeName) => (resolveBracketTagName(openName) === 'ruby' && isBracketCloseTagFor(closeName, 'ruby')
                    ? `<ruby class="nyarkdown-ruby">${base}<rp contenteditable="false">(</rp><rt class="nyarkdown-rt" contenteditable="false">${rt}</rt><rp contenteditable="false">)</rp></ruby>`
                    : match),
            );

            processed = processed.replace(
                /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/gi,
                (match, openName, tipText, base, closeName) => (resolveBracketTagName(openName) === 'tip' && isBracketCloseTagFor(closeName, 'tip')
                    ? `<span class="nyarkdown-tip" tabindex="0">${base}<span class="nyarkdown-tip-bubble">${tipText}</span></span>`
                    : match),
            );

            urls.forEach((url, index) => {
                const placeholder = `%%URL_${index}%%`;
                const safeUrl = getSafeHttpUrl(url);
                const displayUrl = decodeHtmlEntities(url);
                const link = safeUrl
                    ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(displayUrl)}</a>`
                    : escapeHtml(displayUrl);
                processed = processed.replace(placeholder, link);
            });
            return processed.replace(/\n/g, '<br>');
        };

        const getDecorationStyle = (segment) => {
            const styles = [];
            const d = decoration;
            if (d.color) styles.push(`color:${d.color}`);
            if (d.size !== 1) styles.push(`font-size:${d.size}em`);
            if (d.weight !== 1) styles.push(`font-weight:${Math.round(d.weight * 400)}`);
            if (d.font) styles.push(`font-family:${FONT_STACKS[d.font]}`);
            if (d.leading !== null) styles.push(`line-height:${d.leading}`);
            if (d.spacing) styles.push(`letter-spacing:${d.spacing}em`);
            if (d.opacity !== 1) styles.push(`opacity:${d.opacity}`);
            if (d.bg) styles.push(`background-color:${d.bg}`);
            if (d.highlight) styles.push(`background-color:${d.highlight}`);
            if (d.grad) {
                styles.push(`background-image:linear-gradient(90deg,${d.grad.from},${d.grad.to})`);
                styles.push('-webkit-background-clip:text');
                styles.push('background-clip:text');
                styles.push('color:transparent');
            }
            if (d.blur) styles.push(`filter:blur(${d.blur}px)`);
            const shadows = [];
            if (d.shadow) shadows.push(`0.08em 0.08em 0.15em ${d.shadow}`);
            if (d.glow) shadows.push(`0 0 0.35em ${d.glow}`, `0 0 0.7em ${d.glow}`);
            if (shadows.length) styles.push(`text-shadow:${shadows.join(',')}`);
            if (d.outline) styles.push(`-webkit-text-stroke:${d.outline.width}px ${d.outline.color}`);
            if (d.dot) styles.push('text-emphasis:filled dot');
            if (d.wave) styles.push('text-decoration-line:underline', 'text-decoration-style:wavy');
            else if (d.double) styles.push('text-decoration-line:underline', 'text-decoration-style:double');
            else if (d.underline) styles.push('text-decoration-line:underline');
            if (d.frame) {
                styles.push(`border:2px solid ${d.frame}`);
                styles.push('border-radius:6px');
                styles.push('padding:0.05em 0.3em');
            }
            if (d.shape === 'circle') styles.push('clip-path:circle(50%)');
            else if (d.shape === 'round') styles.push('border-radius:6px');
            if (d.z !== null) {
                styles.push('position:relative');
                styles.push(`z-index:${d.z}`);
            }
            if (d.blink !== null && !editorSyntax) {
                styles.push(`animation:nyarkdown-blink ${d.blink}s linear infinite`);
            }
            const flipX = d.flip === 'x' || d.flip === 'xy';
            const flipY = d.flip === 'y' || d.flip === 'xy';
            const scaleX = d.scale * d.width * (flipX ? -1 : 1);
            const scaleY = d.scale * (flipY ? -1 : 1);
            const hasBaseTransform = Boolean(d.rotate || d.x || d.y);
            const hasTransform = hasBaseTransform || Boolean(d.skew) || scaleX !== 1 || scaleY !== 1;
            let inlineBlock = false;
            if (d.vertical) {
                styles.push('display:inline-block');
                styles.push('writing-mode:vertical-rl');
                inlineBlock = true;
            }
            if (hasTransform) {
                if (!inlineBlock) styles.push('display:inline-block');
                const parts = [];
                if (hasBaseTransform) {
                    const xUnit = containsWideCharacter(segment) ? 'em' : 'ch';
                    parts.push(
                        `translate(${d.x}${xUnit},${-d.y}em)`,
                        `rotate(${d.rotate}deg)`,
                    );
                }
                if (d.skew) parts.push(`skewX(${d.skew}deg)`);
                if (scaleX !== 1 || scaleY !== 1) parts.push(`scale(${scaleX},${scaleY})`);
                styles.push(`transform:${parts.join(' ')}`);
                styles.push(`transform-origin:${d.origin ? d.origin.replace('-', ' ') : 'center'}`);
            }
            return styles.join(';');
        };

        const isValidDecorationDirective = (match) => {
            const isReset = match[0].startsWith('[/');
            if (isReset) {
                const resetName = match[1] ? resolveDecorationName(match[1]) : 'all';
                return Boolean(resetName);
            }
            const name = match[2] ? resolveDirectiveName(match[2], match[3] !== undefined) : null;
            return Boolean(name && parseDecorationValue(name, match[3]) !== null);
        };

        const renderDecorationSyntax = (standardText) => {
            let output = '';
            let previousIndex = 0;
            let match;
            DECORATION_DIRECTIVE_PATTERN.lastIndex = 0;
            while ((match = DECORATION_DIRECTIVE_PATTERN.exec(standardText)) !== null) {
                if (isEscapedDecorationStart(standardText, match.index)) continue;
                output += renderPlainText(standardText.slice(previousIndex, match.index));
                output += isValidDecorationDirective(match)
                    ? renderSyntax(match[0])
                    : renderPlainText(match[0]);
                previousIndex = DECORATION_DIRECTIVE_PATTERN.lastIndex;
            }
            return output + renderPlainText(standardText.slice(previousIndex));
        };

        const renderSegmentWithStyle = (rendered, segment) => {
            const style = getDecorationStyle(segment);
            return style
                ? `<span class="nyarkdown-decoration" style="${escapeHtml(style)}">${rendered}</span>`
                : rendered;
        };

        const renderMathSpan = (span) => {
            const mathHtml = convertMathToMathML(span.innerSource);
            if (!mathHtml) return null;
            if (editorSyntax) {
                const source = span.openText + span.innerSource + span.closeText;
                return `<span class="nd-math-block" contenteditable="false" data-math-source="${escapeHtml(source)}">${mathHtml}</span>`;
            }
            const body = renderSegmentWithStyle(mathHtml, span.innerSource);
            return `${renderSyntax(span.openText)}${body}${renderSyntax(span.closeText)}`;
        };

        const renderDrawSpan = (span) => {
            const svg = renderDrawSvg(span.innerSource);
            if (!svg) return null;
            if (editorSyntax) {
                const source = span.openText + span.innerSource + span.closeText;
                return `<span class="nd-draw-block" contenteditable="false" data-draw-source="${escapeHtml(source)}">${svg}</span>`;
            }
            const body = renderSegmentWithStyle(svg, span.innerSource);
            return `${renderSyntax(span.openText)}${body}${renderSyntax(span.closeText)}`;
        };

        const renderDecoratedText = (standardText) => {
            if (!allowContentDecorations) {
                return editorSyntax
                    ? renderDecorationSyntax(standardText)
                    : renderPlainText(standardText);
            }
            DECORATION_DIRECTIVE_PATTERN.lastIndex = 0;
            let output = '';
            let previousIndex = 0;
            let directiveCount = 0;
            let match;

            const renderSegment = (segment) => {
                if (!segment) return '';
                if (decoration.hide && !editorSyntax) return '';
                let rendered = renderPlainText(segment);
                if (decoration.reveal < 1 && !editorSyntax) {
                    rendered = applyRevealToHtml(rendered, decoration.reveal);
                }
                return renderSegmentWithStyle(rendered, segment);
            };

            while ((match = DECORATION_DIRECTIVE_PATTERN.exec(standardText)) !== null) {
                if (isEscapedDecorationStart(standardText, match.index)) continue;
                output += renderSegment(standardText.slice(previousIndex, match.index));

                // [math] は装飾の状態を持たず、中身をそのまま数式へ変換する。
                if (!match[0].startsWith('[/') && match[3] === undefined
                    && match[2] && resolveBracketTagName(match[2]) === 'math') {
                    const span = matchMathSpanAt(standardText, match.index);
                    const rendered = span ? renderMathSpan(span) : null;
                    if (rendered !== null) {
                        output += rendered;
                        previousIndex = span.end;
                        DECORATION_DIRECTIVE_PATTERN.lastIndex = span.end;
                        continue;
                    }
                }

                // [draw] も装飾の状態を持たず、中身をそのまま図形へ変換する。
                if (!match[0].startsWith('[/') && match[3] === undefined
                    && match[2] && resolveBracketTagName(match[2]) === 'draw') {
                    const span = matchDrawSpanAt(standardText, match.index);
                    const rendered = span ? renderDrawSpan(span) : null;
                    if (rendered !== null) {
                        output += rendered;
                        previousIndex = span.end;
                        DECORATION_DIRECTIVE_PATTERN.lastIndex = span.end;
                        continue;
                    }
                }

                const isReset = match[0].startsWith('[/');
                const resetName = isReset ? (match[1] ? resolveDecorationName(match[1]) : 'all') : null;
                if (isReset && resetName) {
                    if (resetName === 'all') {
                        Object.assign(decoration, decorationDefaults);
                    } else {
                        decoration[resetName] = decorationDefaults[resetName];
                    }
                    output += renderSyntax(match[0]);
                    previousIndex = DECORATION_DIRECTIVE_PATTERN.lastIndex;
                    continue;
                }

                const name = match[2] ? resolveDirectiveName(match[2], match[3] !== undefined) : null;
                const parsedValue = name ? parseDecorationValue(name, match[3]) : null;
                if (name && parsedValue !== null && directiveCount < 24) {
                    directiveCount += 1;
                    decoration[name] = parsedValue;
                    if (!editorSyntax && (name === 'align' || name === 'indent')) {
                        if (blockHints[name] === null) blockHints[name] = parsedValue;
                    }
                    output += renderSyntax(match[0]);
                    previousIndex = DECORATION_DIRECTIVE_PATTERN.lastIndex;
                    continue;
                }

                output += renderSegment(match[0]);
                previousIndex = DECORATION_DIRECTIVE_PATTERN.lastIndex;
            }

            return output + renderSegment(standardText.slice(previousIndex));
        };

        const inlineOptionsForContent = () => ({
            renderText: (chunk) => renderDecoratedText(chunk),
            renderLinkLabel: (label) => renderPlainText(label),
            sanitizeUrl: getSafeHttpUrl,
            renderSyntax,
            renderAttachment,
            renderMathSpan,
            renderDrawSpan,
            renderFootnoteRef: null,
            spoilerLabel: resolveConfigText(config.spoilerLabel, 'ネタバレを表示'),
        });

        // object の中身全体が hide で囲まれている場合は、初期状態として取り出す。
        const extractWholeHide = (contentSource) => {
            const pattern = new RegExp(DECORATION_DIRECTIVE_PATTERN.source, 'gi');
            let match;
            let first = null;
            while ((match = pattern.exec(contentSource)) !== null) {
                if (isEscapedDecorationStart(contentSource, match.index)) continue;
                first = match;
                break;
            }
            if (!first) return { hide: false, source: contentSource };
            if (contentSource.slice(0, first.index).trim() !== '') return { hide: false, source: contentSource };
            if (first[0].startsWith('[/')) return { hide: false, source: contentSource };
            const openName = first[2] ? resolveDirectiveName(first[2], first[3] !== undefined) : null;
            if (openName !== 'hide') return { hide: false, source: contentSource };
            let candidate;
            while ((candidate = pattern.exec(contentSource)) !== null) {
                if (isEscapedDecorationStart(contentSource, candidate.index)) continue;
                if (!candidate[0].startsWith('[/')) continue;
                const closeName = candidate[1] ? resolveDecorationName(candidate[1]) : 'all';
                if (closeName !== 'hide' && closeName !== 'all') continue;
                if (contentSource.slice(candidate.index + candidate[0].length).trim() !== '') {
                    return { hide: false, source: contentSource };
                }
                return {
                    hide: true,
                    source: contentSource.slice(first.index + first[0].length, candidate.index),
                };
            }
            return { hide: false, source: contentSource };
        };

        const renderObjectContent = (contentSource) => {
            const savedDecoration = { ...decoration };
            const savedHints = { ...blockHints };
            Object.assign(decoration, decorationDefaults);
            blockHints.align = null;
            blockHints.indent = null;
            try {
                return allowMarkdown
                    ? renderInlineMarkdown(contentSource, inlineOptionsForContent())
                    : renderDecoratedText(contentSource);
            } finally {
                Object.assign(decoration, savedDecoration);
                blockHints.align = savedHints.align;
                blockHints.indent = savedHints.indent;
            }
        };

        const OBJ_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
        const ANIMATION_LIMITS = { definitions: 50, placements: 200, animates: 100, codesPerAnimate: 24 };
        const EASE_VALUES = new Set(['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'step']);

        const parseAnimateHeader = (rawValue) => {
            const tokens = String(rawValue || '').trim().split(/\s+/).filter(Boolean);
            if (tokens.length === 0 || !OBJ_ID_PATTERN.test(tokens[0])) return null;
            const opts = { duration: 0, delay: 0, ease: 'ease', loop: 1, alternate: 0 };
            for (const token of tokens.slice(1)) {
                const eq = token.indexOf('=');
                if (eq === -1) continue;
                const key = token.slice(0, eq).toLowerCase();
                const value = token.slice(eq + 1).toLowerCase();
                if (key === 'duration' || key === 'delay') {
                    const number = Number(value);
                    if (Number.isFinite(number) && number >= 0) {
                        opts[key] = Math.min(60000, Math.round(number));
                    }
                } else if (key === 'ease') {
                    if (EASE_VALUES.has(value)) opts.ease = value;
                } else if (key === 'loop') {
                    if (value === 'inf') opts.loop = 'inf';
                    else {
                        const number = Number(value);
                        if (Number.isInteger(number) && number >= 1) opts.loop = Math.min(1000, number);
                    }
                } else if (key === 'alternate') {
                    opts.alternate = value === '1' ? 1 : 0;
                }
            }
            return { objId: tokens[0], opts };
        };

        const parseAnimateContent = (contentSource) => {
            const props = {};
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
                    if (resetName === 'all') {
                        for (const key of Object.keys(decorationDefaults)) props[key] = null;
                    } else {
                        props[resetName] = null;
                    }
                    continue;
                }
                const name = match[2] ? resolveDirectiveName(match[2], match[3] !== undefined) : null;
                if (!name) continue;
                const value = parseDecorationValue(name, match[3]);
                if (value === null) continue;
                count += 1;
                props[name] = value;
            }
            return props;
        };

        // object の定義と参照、ルートの animate を先に集め、本文中の位置には
        // プレースホルダを残す二相処理の前段。
        const scanAnimationConstructs = (source) => {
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
                    constructs.push({ type: 'ref', id: standalone[2], start: index, end: index + standalone[0].length });
                    index += standalone[0].length;
                    continue;
                }
                const open = /^\[([a-z]{1,8})=([^\]\r\n]{1,200})\]/.exec(rest);
                if (open && resolveBracketTagName(open[1]) === 'object' && OBJ_ID_PATTERN.test(open[2])) {
                    const close = findObjectClose(index + open[0].length);
                    if (!close) { index += 1; continue; }
                    const contentSource = source.slice(index + open[0].length, close.index);
                    const id = open[2];
                    if (definitions.has(id)) {
                        constructs.push({ type: 'ref', id, start: index, end: close.end });
                    } else if (definitions.size < ANIMATION_LIMITS.definitions) {
                        definitions.set(id, contentSource);
                        constructs.push({ type: 'def', id, start: index, end: close.end });
                    } else {
                        constructs.push({ type: 'stripdef', contentSource, start: index, end: close.end });
                    }
                    index = close.end;
                    continue;
                }
                if (open && resolveBracketTagName(open[1]) === 'animate') {
                    const header = parseAnimateHeader(open[2]);
                    if (!header) { index += 1; continue; }
                    const close = findAnimateClose(index + open[0].length);
                    if (!close) { index += 1; continue; }
                    animateCount += 1;
                    const contentSource = source.slice(index + open[0].length, close.index);
                    constructs.push({
                        type: 'animate',
                        objId: header.objId,
                        opts: header.opts,
                        props: animateCount <= ANIMATION_LIMITS.animates ? parseAnimateContent(contentSource) : null,
                        start: index,
                        end: close.end,
                    });
                    index = close.end;
                    continue;
                }
                index += 1;
            }

            // 定義の中身を描画する。初期状態の hide はここで取り出す。
            const objectsData = {};
            const contentHtmlById = new Map();
            for (const [id, contentSource] of definitions) {
                const extracted = extractWholeHide(contentSource);
                objectsData[id] = { hide: extracted.hide ? 1 : 0 };
                contentHtmlById.set(id, renderObjectContent(extracted.source));
            }

            let phPrefix = '\uE002';
            while (source.includes(phPrefix)) phPrefix += '\uE002';
            const placements = [];
            const pushPlaceholder = (html) => {
                const token = `${phPrefix}${placements.length}\uE003`;
                placements.push(html);
                return token;
            };

            let output = '';
            let cursor = 0;
            let placementCount = 0;
            const steps = [];
            for (const construct of constructs) {
                output += source.slice(cursor, construct.start);
                cursor = construct.end;
                if (construct.type === 'def' || construct.type === 'ref') {
                    if (placementCount >= ANIMATION_LIMITS.placements) continue;
                    placementCount += 1;
                    const contentHtml = contentHtmlById.get(construct.id);
                    output += contentHtml !== undefined
                        ? pushPlaceholder(`<span class="nd-object" data-obj="${escapeHtml(construct.id)}">${contentHtml}</span>`)
                        : pushPlaceholder('');
                    continue;
                }
                if (construct.type === 'stripdef') {
                    output += construct.contentSource;
                    continue;
                }
                if (construct.type === 'animate') {
                    if (construct.props && definitions.has(construct.objId)) {
                        steps.push({
                            obj: construct.objId,
                            duration: construct.opts.duration,
                            delay: construct.opts.delay,
                            ease: construct.opts.ease,
                            loop: construct.opts.loop,
                            alternate: construct.opts.alternate,
                            props: construct.props,
                        });
                    }
                    output += '\uE004';
                    continue;
                }
            }
            output += source.slice(cursor);
            // animate だけの行は行ごと取り除く。
            output = output
                .replace(/\n[ \t]*\uE004[ \t]*\n/g, '\n')
                .replace(/\n[ \t]*\uE004[ \t]*$/, '')
                .replace(/^[ \t]*\uE004[ \t]*\n/, '')
                .replace(/^[ \t]*\uE004[ \t]*$/, '')
                .replaceAll('\uE004', '');

            return { source: output, objectsData, steps, placements, phPrefix };
        };

        const collectFootnoteState = (source) => {
            const state = {
                seq: ++footnoteRenderSeq,
                defs: new Map(),
                defIndexes: new Set(),
                order: [],
                numbers: new Map(),
                refCounts: new Map(),
                renderRef: null,
            };
            const lines = source.replace(/\r\n?/g, '\n').split('\n');
            let inFence = false;
            lines.forEach((line, i) => {
                if (/^```/.test(line)) { inFence = !inFence; return; }
                if (inFence) return;
                const match = /^\[\^([A-Za-z0-9_-]{1,32})\]:[ \t]*(.*)$/.exec(line);
                if (match && FOOTNOTE_LABEL_PATTERN.test(match[1])) {
                    if (!state.defs.has(match[1])) state.defs.set(match[1], match[2]);
                    state.defIndexes.add(i);
                }
            });
            state.renderRef = (label) => {
                if (!state.defs.has(label)) return null;
                if (!state.numbers.has(label)) {
                    state.numbers.set(label, state.order.length + 1);
                    state.order.push(label);
                }
                const number = state.numbers.get(label);
                const count = (state.refCounts.get(label) || 0) + 1;
                state.refCounts.set(label, count);
                const refId = count === 1
                    ? `ndfnref-${state.seq}-${number}`
                    : `ndfnref-${state.seq}-${number}-${count}`;
                return `<sup class="markdown-footnote-ref" id="${refId}"><a href="#ndfn-${state.seq}-${number}">[${number}]</a></sup>`;
            };
            return state;
        };

        // 保存済みテキストは HTML エンティティを含むことがあるため一度デコードし、
        // 各セグメントをエスケープして二重エスケープを防ぐ。
        const normalizedText = decodeHtmlEntities(String(text || ''));

        let workingText = normalizedText;
        let animationResult = null;
        if (animationsEnabled) {
            animationResult = scanAnimationConstructs(workingText);
            workingText = animationResult.source;
        }

        const footnoteState = allowMarkdown && !editorSyntax
            ? collectFootnoteState(workingText)
            : null;

        let html;
        if (!allowMarkdown) {
            // アタッチメントは投稿でのみ解決する。それ以外の表示では要素ごと取り除く。
            const strippedText = workingText.replace(
                new RegExp(`\\[([a-z]{1,6})=([^\\]\\s]{1,${ATTACH_ID_MAX_LENGTH}}?)(?:\\s*\\/)?\\]`, 'g'),
                (match, name, _id, offset, whole) => (
                    resolveStandaloneTagName(name) === 'attach' && !isEscapedDecorationStart(whole, offset)
                        ? ''
                        : match
                ),
            );
            html = renderDecoratedText(strippedText);
        } else {
            html = renderLimitedMarkdown(workingText, {
                renderText: (chunk) => renderDecoratedText(chunk),
                renderLinkLabel: (label) => renderPlainText(label),
                sanitizeUrl: getSafeHttpUrl,
                renderSyntax,
                codeBlockChrome,
                editorSyntax,
                renderAttachment,
                renderMathSpan,
                renderDrawSpan,
                footnoteState,
                alertLabels: editorSyntax ? null : resolveAlertLabels(),
                consumeBlockHints: editorSyntax ? null : consumeBlockHints,
                spoilerLabel: resolveConfigText(config.spoilerLabel, 'ネタバレを表示'),
                copyLabel: resolveConfigText(config.copyLabel, 'コピー'),
                copyIcon: typeof config.copyIcon === 'string' ? config.copyIcon : '',
            });
        }

        if (animationResult && Object.keys(animationResult.objectsData).length > 0) {
            animationResult.placements.forEach((placementHtml, i) => {
                html = html.replaceAll(`${animationResult.phPrefix}${i}\uE003`, placementHtml);
            });
            const data = {
                objects: animationResult.objectsData,
                steps: animationResult.steps,
            };
            html += `<span class="nd-animation-data" hidden data-animation="${escapeHtml(JSON.stringify(data))}"></span>`;
        }

        return html;
    };

    const validateNyarkDown = (source) => validateNyarkDownSource(source);

    return { renderNyarkDown, validateNyarkDown, getEmoji };
}
