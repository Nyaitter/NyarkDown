import { escapeHtml } from './utils.js';
import { resolveBracketTagName, isBracketCloseTagFor } from './tags.js';
import { isEscapedDecorationStart, parseColorValue, containsWideCharacter } from './decorations.js';

// [draw] の開始位置にある描画の範囲を返す。描画として扱えない場合は null。
export function matchDrawSpanAt(source, index) {
    if (source[index] !== '[' || isEscapedDecorationStart(source, index)) return null;
    const open = /^\[([a-z]{1,8})\]/.exec(source.slice(index, index + 12));
    if (!open || resolveBracketTagName(open[1]) !== 'draw') return null;
    const innerStart = index + open[0].length;
    const closePattern = /\[\/([a-z]{0,8})\]/g;
    closePattern.lastIndex = innerStart;
    let candidate;
    while ((candidate = closePattern.exec(source)) !== null) {
        if (candidate.index - innerStart > 8000) return null;
        if (isBracketCloseTagFor(candidate[1], 'draw')) {
            return {
                openText: open[0],
                innerSource: source.slice(innerStart, candidate.index),
                closeText: candidate[0],
                end: candidate.index + candidate[0].length,
            };
        }
    }
    return null;
}

const NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;

function parseNumber(token) {
    if (!NUMBER_PATTERN.test(token)) return null;
    const value = Number(token);
    return Number.isFinite(value) ? value : null;
}

function formatNumber(value) {
    return String(Math.round(value * 1000) / 1000);
}

const ATTRIBUTE_KEYS = new Set(['fill', 'stroke', 'w', 'dash', 'opacity', 'rotate', 'scale', 'size']);

// text コマンドで属性として読み取るトークン。本文中の = と区別するため、
// 属性名が既知のものだけを属性とみなす。
function isAttributeToken(token) {
    const eq = token.indexOf('=');
    return eq > 0 && ATTRIBUTE_KEYS.has(token.slice(0, eq));
}

let drawInstanceCounter = 0;

class DrawBuilder {
    constructor() {
        drawInstanceCounter += 1;
        this.prefix = `nd-draw-${drawInstanceCounter}`;
        this.defs = [];
        this.gradientCount = 0;
        this.markerCount = 0;
        this.shapes = [];
        this.minX = Infinity;
        this.minY = Infinity;
        this.maxX = -Infinity;
        this.maxY = -Infinity;
    }

    extendBox(minX, minY, maxX, maxY, pad = 0) {
        this.minX = Math.min(this.minX, minX - pad);
        this.minY = Math.min(this.minY, minY - pad);
        this.maxX = Math.max(this.maxX, maxX + pad);
        this.maxY = Math.max(this.maxY, maxY + pad);
    }

    paint(raw) {
        if (raw.startsWith('grad:')) {
            const parts = raw.slice(5).split(':');
            if (parts.length !== 2) return null;
            const from = parseColorValue(parts[0]);
            const to = parseColorValue(parts[1]);
            if (!from || !to) return null;
            this.gradientCount += 1;
            const id = `${this.prefix}-g${this.gradientCount}`;
            this.defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`);
            return `url(#${id})`;
        }
        return parseColorValue(raw);
    }

    marker(color) {
        this.markerCount += 1;
        const id = `${this.prefix}-m${this.markerCount}`;
        const fill = color && !color.startsWith('url(') && color !== 'none' ? color : 'currentColor';
        this.defs.push(`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${fill}"/></marker>`);
        return id;
    }

    // 属性トークンを読み取る。知らない属性は無視し、既知の属性の値が
    // 読めない行は無効として null を返す。
    readAttributes(tokens) {
        const attrs = {};
        const arrows = { start: false, end: false };
        for (const token of tokens) {
            if (token === '->') { arrows.end = true; continue; }
            if (token === '<-') { arrows.start = true; continue; }
            if (token === '<->') { arrows.start = true; arrows.end = true; continue; }
            const eq = token.indexOf('=');
            if (eq <= 0) continue;
            const key = token.slice(0, eq);
            const raw = token.slice(eq + 1);
            if (key === 'fill' || key === 'stroke') {
                const paint = this.paint(raw);
                if (!paint) return null;
                attrs[key] = paint;
            } else if (key === 'w') {
                const value = parseNumber(raw);
                if (value === null || value <= 0) return null;
                attrs.width = value;
            } else if (key === 'dash') {
                if (!/^\d+(?:\.\d+)?(?:,\d+(?:\.\d+)?)*$/.test(raw)) return null;
                attrs.dash = raw;
            } else if (key === 'opacity') {
                const value = parseNumber(raw);
                if (value === null || value < 0 || value > 1) return null;
                attrs.opacity = value;
            } else if (key === 'rotate') {
                const value = parseNumber(raw);
                if (value === null) return null;
                attrs.rotate = value;
            } else if (key === 'scale') {
                const value = parseNumber(raw);
                if (value === null || value <= 0) return null;
                attrs.scale = value;
            } else if (key === 'size') {
                const value = parseNumber(raw);
                if (value === null || value <= 0) return null;
                attrs.size = value;
            }
        }
        return { attrs, arrows };
    }

    styleAttributes(attrs, { closed }) {
        const fill = attrs.fill ?? 'none';
        let stroke = attrs.stroke;
        if (!stroke) stroke = fill === 'none' ? 'currentColor' : 'none';
        const parts = [`fill="${fill}"`];
        if (stroke !== 'none') {
            parts.push(`stroke="${stroke}"`);
            parts.push(`stroke-width="${formatNumber(attrs.width ?? 1.5)}"`);
            if (attrs.dash) parts.push(`stroke-dasharray="${attrs.dash}"`);
            if (closed) parts.push('stroke-linejoin="round"');
            else parts.push('stroke-linecap="round"');
        }
        if (attrs.opacity !== undefined) parts.push(`opacity="${formatNumber(attrs.opacity)}"`);
        return { text: parts.join(' '), stroke };
    }

    transformAttribute(attrs, cx, cy) {
        if (attrs.rotate === undefined && attrs.scale === undefined) return '';
        const x = formatNumber(cx);
        const y = formatNumber(cy);
        let inner = '';
        if (attrs.rotate !== undefined) inner += ` rotate(${formatNumber(attrs.rotate)})`;
        if (attrs.scale !== undefined) inner += ` scale(${formatNumber(attrs.scale)})`;
        return ` transform="translate(${x} ${y})${inner} translate(-${x} -${y})"`;
    }

    arrowAttributes(arrows, stroke) {
        const parts = [];
        if (arrows.start) parts.push(`marker-start="url(#${this.marker(stroke)})"`);
        if (arrows.end) parts.push(`marker-end="url(#${this.marker(stroke)})"`);
        return parts.length ? ` ${parts.join(' ')}` : '';
    }

    addShape(svg, minX, minY, maxX, maxY, attrs, cx = (minX + maxX) / 2, cy = (minY + maxY) / 2) {
        this.shapes.push(svg);
        // 回転・拡大は中心 (cx, cy) まわりの変換後の四隅で範囲を取り直す。
        if (attrs.rotate !== undefined || attrs.scale !== undefined) {
            const scale = attrs.scale ?? 1;
            const rad = (attrs.rotate ?? 0) * Math.PI / 180;
            const cos = Math.cos(rad) * scale;
            const sin = Math.sin(rad) * scale;
            const corners = [[minX, minY], [maxX, minY], [minX, maxY], [maxX, maxY]]
                .map(([px, py]) => {
                    const dx = px - cx;
                    const dy = py - cy;
                    return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
                });
            minX = Math.min(...corners.map(([px]) => px));
            maxX = Math.max(...corners.map(([px]) => px));
            minY = Math.min(...corners.map(([, py]) => py));
            maxY = Math.max(...corners.map(([, py]) => py));
        }
        this.extendBox(minX, minY, maxX, maxY, (attrs.width ?? 1.5) / 2 + 1);
    }

    numbersAndRest(tokens) {
        const numbers = [];
        let index = 0;
        while (index < tokens.length) {
            const value = parseNumber(tokens[index]);
            if (value === null) break;
            numbers.push(value);
            index += 1;
        }
        return { numbers, rest: tokens.slice(index) };
    }

    buildLine(line) {
        const tokens = line.split(/\s+/).filter(Boolean);
        if (!tokens.length) return;
        const command = tokens[0];
        const args = tokens.slice(1);
        if (command === 'rect' || command === 'circle' || command === 'ellipse' || command === 'line') {
            const needed = command === 'rect' || command === 'ellipse' || command === 'line' ? 4 : 3;
            const { numbers, rest } = this.numbersAndRest(args);
            if (numbers.length !== needed) return;
            const parsed = this.readAttributes(rest);
            if (!parsed) return;
            const { attrs, arrows } = parsed;
            const style = this.styleAttributes(attrs, { closed: command !== 'line' });
            if (command === 'rect') {
                const [x, y, w, h] = numbers;
                if (w <= 0 || h <= 0) return;
                const transform = this.transformAttribute(attrs, x + w / 2, y + h / 2);
                this.addShape(`<rect x="${formatNumber(x)}" y="${formatNumber(y)}" width="${formatNumber(w)}" height="${formatNumber(h)}" ${style.text}${transform}/>`, x, y, x + w, y + h, attrs);
            } else if (command === 'circle') {
                const [cx, cy, r] = numbers;
                if (r <= 0) return;
                const transform = this.transformAttribute(attrs, cx, cy);
                this.addShape(`<circle cx="${formatNumber(cx)}" cy="${formatNumber(cy)}" r="${formatNumber(r)}" ${style.text}${transform}/>`, cx - r, cy - r, cx + r, cy + r, attrs);
            } else if (command === 'ellipse') {
                const [cx, cy, rx, ry] = numbers;
                if (rx <= 0 || ry <= 0) return;
                const transform = this.transformAttribute(attrs, cx, cy);
                this.addShape(`<ellipse cx="${formatNumber(cx)}" cy="${formatNumber(cy)}" rx="${formatNumber(rx)}" ry="${formatNumber(ry)}" ${style.text}${transform}/>`, cx - rx, cy - ry, cx + rx, cy + ry, attrs);
            } else {
                const [x1, y1, x2, y2] = numbers;
                const transform = this.transformAttribute(attrs, (x1 + x2) / 2, (y1 + y2) / 2);
                const arrow = this.arrowAttributes(arrows, style.stroke);
                this.addShape(`<line x1="${formatNumber(x1)}" y1="${formatNumber(y1)}" x2="${formatNumber(x2)}" y2="${formatNumber(y2)}" ${style.text}${arrow}${transform}/>`, Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2), attrs);
            }
            return;
        }
        if (command === 'polyline' || command === 'polygon') {
            const { numbers, rest } = this.numbersAndRest(args);
            const minPoints = command === 'polygon' ? 3 : 2;
            if (numbers.length < minPoints * 2 || numbers.length % 2 !== 0) return;
            const parsed = this.readAttributes(rest);
            if (!parsed) return;
            const { attrs, arrows } = parsed;
            const closed = command === 'polygon';
            const style = this.styleAttributes(attrs, { closed });
            const points = [];
            let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
            for (let i = 0; i < numbers.length; i += 2) {
                points.push(`${formatNumber(numbers[i])},${formatNumber(numbers[i + 1])}`);
                minX = Math.min(minX, numbers[i]); maxX = Math.max(maxX, numbers[i]);
                minY = Math.min(minY, numbers[i + 1]); maxY = Math.max(maxY, numbers[i + 1]);
            }
            const transform = this.transformAttribute(attrs, (minX + maxX) / 2, (minY + maxY) / 2);
            const arrow = closed ? '' : this.arrowAttributes(arrows, style.stroke);
            this.addShape(`<${command} points="${points.join(' ')}" ${style.text}${arrow}${transform}/>`, minX, minY, maxX, maxY, attrs);
            return;
        }
        if (command === 'path') {
            const dataTokens = [];
            let index = 0;
            while (index < args.length && !args[index].includes('=') && args[index] !== '->' && args[index] !== '<-' && args[index] !== '<->') {
                dataTokens.push(args[index]);
                index += 1;
            }
            const data = dataTokens.join(' ');
            if (!isValidPathData(data)) return;
            const parsed = this.readAttributes(args.slice(index));
            if (!parsed) return;
            const { attrs, arrows } = parsed;
            const style = this.styleAttributes(attrs, { closed: false });
            const box = pathBoundingBox(data);
            if (!box) return;
            const transform = this.transformAttribute(attrs, (box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2);
            const arrow = this.arrowAttributes(arrows, style.stroke);
            this.addShape(`<path d="${data}" ${style.text}${arrow}${transform}/>`, box.minX, box.minY, box.maxX, box.maxY, attrs);
            return;
        }
        if (command === 'text') {
            const match = /^text\s+(\S+)\s+(\S+)\s*(.*)$/.exec(line);
            if (!match) return;
            const x = parseNumber(match[1]);
            const y = parseNumber(match[2]);
            if (x === null || y === null) return;
            // 先頭の属性トークンを読み取り、残りを本文とする。
            let rest = match[3];
            const attrTokens = [];
            for (;;) {
                const tokenMatch = /^(\S+)\s+(.+)$/.exec(rest);
                if (!tokenMatch || !isAttributeToken(tokenMatch[1])) break;
                attrTokens.push(tokenMatch[1]);
                rest = tokenMatch[2];
            }
            if (isAttributeToken(rest)) {
                attrTokens.push(rest);
                rest = '';
            }
            const text = rest.trim();
            if (!text) return;
            const parsedText = this.readAttributes(attrTokens);
            if (!parsedText) return;
            const { attrs } = parsedText;
            const size = attrs.size ?? 14;
            const fill = attrs.fill ?? 'currentColor';
            const parts = [`fill="${fill}"`, `font-size="${formatNumber(size)}"`];
            if (attrs.stroke) parts.push(`stroke="${attrs.stroke}"`, `stroke-width="${formatNumber(attrs.width ?? 1)}"`);
            if (attrs.opacity !== undefined) parts.push(`opacity="${formatNumber(attrs.opacity)}"`);
            const transform = this.transformAttribute(attrs, x, y);
            let width = 0;
            for (const ch of text) width += (containsWideCharacter(ch) ? 1 : 0.6) * size;
            this.addShape(`<text x="${formatNumber(x)}" y="${formatNumber(y)}" ${parts.join(' ')}${transform}>${escapeHtml(text)}</text>`, x, y - size, x + width, y + size * 0.3, attrs, x, y);
        }
    }

    build() {
        if (!this.shapes.length) return null;
        const pad = 8;
        const minX = Math.floor(this.minX - pad);
        const minY = Math.floor(this.minY - pad);
        const width = Math.max(1, Math.ceil(this.maxX + pad) - minX);
        const height = Math.max(1, Math.ceil(this.maxY + pad) - minY);
        const defs = this.defs.length ? `<defs>${this.defs.join('')}</defs>` : '';
        return `<svg class="nd-draw" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}" role="img">${defs}${this.shapes.join('')}</svg>`;
    }
}

const PATH_COMMANDS = new Set(['M', 'L', 'C', 'Q', 'A', 'Z', 'H', 'V', 'S', 'T', 'm', 'l', 'c', 'q', 'a', 'z', 'h', 'v', 's', 't']);

function tokenizePathData(data) {
    const tokens = [];
    const pattern = /\s*([A-Za-z])\s*|\s*(-?\d+(?:\.\d+)?)\s*|\s*(,)\s*/g;
    let consumed = 0;
    let match;
    while ((match = pattern.exec(data)) !== null) {
        if (match.index !== consumed && data.slice(consumed, match.index).trim() !== '') return null;
        consumed = pattern.lastIndex;
        if (match[1] !== undefined) tokens.push({ type: 'cmd', value: match[1] });
        else if (match[2] !== undefined) tokens.push({ type: 'num', value: Number(match[2]) });
    }
    if (data.slice(consumed).trim() !== '') return null;
    return tokens;
}

function isValidPathData(data) {
    if (!data || data.length > 2000) return false;
    const tokens = tokenizePathData(data);
    if (!tokens || !tokens.length) return false;
    if (tokens[0].type !== 'cmd' || (tokens[0].value !== 'M' && tokens[0].value !== 'm')) return false;
    return tokens.every((token) => token.type !== 'cmd' || PATH_COMMANDS.has(token.value));
}

// パスの座標範囲を、コマンドの意味どおりにたどって見積もる。制御点も含む概算でよい。
function pathBoundingBox(data) {
    const tokens = tokenizePathData(data);
    if (!tokens) return null;
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    let found = false;
    const extend = (x, y) => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        found = true;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    };
    let cx = 0; let cy = 0;
    let sx = 0; let sy = 0;
    let index = 0;
    let command = null;
    // 次の count 個がすべて数値なら取り出して返す。足りなければ null。
    const takeGroup = (count) => {
        const values = [];
        for (let k = 0; k < count; k += 1) {
            const token = tokens[index + k];
            if (!token || token.type !== 'num') return null;
            values.push(token.value);
        }
        index += count;
        return values;
    };
    while (index < tokens.length) {
        if (tokens[index].type === 'cmd') {
            command = tokens[index].value;
            index += 1;
            if (command === 'Z' || command === 'z') {
                cx = sx; cy = sy;
                command = null;
            }
            continue;
        }
        if (!command) break;
        const relative = command >= 'a' && command <= 'z';
        const kind = command.toUpperCase();
        if (kind === 'H' || kind === 'V') {
            const group = takeGroup(1);
            if (!group) break;
            if (kind === 'H') cx = relative ? cx + group[0] : group[0];
            else cy = relative ? cy + group[0] : group[0];
            extend(cx, cy);
            continue;
        }
        if (kind === 'A') {
            // 範囲に入れるのは終点だけ。
            const group = takeGroup(7);
            if (!group) break;
            cx = relative ? cx + group[5] : group[5];
            cy = relative ? cy + group[6] : group[6];
            extend(cx, cy);
            continue;
        }
        const groupSize = kind === 'C' ? 6 : kind === 'S' || kind === 'Q' ? 4 : 2;
        const group = takeGroup(groupSize);
        if (!group) break;
        const baseX = cx; const baseY = cy;
        for (let k = 0; k < groupSize; k += 2) {
            extend(
                relative ? baseX + group[k] : group[k],
                relative ? baseY + group[k + 1] : group[k + 1],
            );
        }
        cx = relative ? baseX + group[groupSize - 2] : group[groupSize - 2];
        cy = relative ? baseY + group[groupSize - 1] : group[groupSize - 1];
        if (kind === 'M') {
            sx = cx; sy = cy;
            command = relative ? 'l' : 'L';
        }
    }
    return found ? { minX, minY, maxX, maxY } : null;
}

// [draw] の中身を SVG へ変換する。有効な図形が無ければ null を返す。
export function renderDrawSvg(source) {
    const text = String(source || '');
    if (!text.trim() || text.length > 8000) return null;
    const builder = new DrawBuilder();
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line) builder.buildLine(line);
    }
    return builder.build();
}
