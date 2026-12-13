import { escapeHtml } from './utils.js';
import { resolveBracketTagName, isBracketCloseTagFor } from './tags.js';
import { isEscapedDecorationStart } from './decorations.js';

// [math] の開始位置にある数式の範囲を返す。数式として扱えない場合は null。
export function matchMathSpanAt(source, index) {
    if (source[index] !== '[' || isEscapedDecorationStart(source, index)) return null;
    const open = /^\[([a-z]{1,8})\]/.exec(source.slice(index, index + 12));
    if (!open || resolveBracketTagName(open[1]) !== 'math') return null;
    const innerStart = index + open[0].length;
    const closePattern = /\[\/([a-z]{0,8})\]/g;
    closePattern.lastIndex = innerStart;
    let candidate;
    while ((candidate = closePattern.exec(source)) !== null) {
        if (candidate.index - innerStart > 1000) return null;
        if (isBracketCloseTagFor(candidate[1], 'math')) {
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

const GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ',
    eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ',
    nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
    upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
    Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

const SYMBOLS = {
    infty: '∞', infinity: '∞', empty: '∅', forall: '∀', exists: '∃',
    in: '∈', notin: '∉', subset: '⊂', supset: '⊃', cup: '∪', cap: '∩',
    times: '×', div: '÷', pm: '±', mp: '∓', cdot: '⋅', le: '≤', ge: '≥',
    ne: '≠', approx: '≈', equiv: '≡', prop: '∝', to: '→',
    rightarrow: '→', leftarrow: '←', mapsto: '↦', angle: '∠', perp: '⊥',
    parallel: '∥', therefore: '∴', because: '∵', degree: '°',
    prime: '′', nabla: '∇', partial: '∂',
};

const BIG_OPERATORS = { sum: '∑', prod: '∏', int: '∫' };

const FUNCTION_NAMES = new Set([
    'sin', 'cos', 'tan', 'log', 'ln', 'lim', 'exp', 'min', 'max',
    'sup', 'inf', 'det', 'gcd', 'deg', 'arg',
]);

const RELATION_CHARS = new Set(['+', '-', '=', '<', '>', '≤', '≥', '≠', '≈', '≡', '∈', '∉', '⊂', '⊃', '∪', '∩', '∝', '→', '←', '↦']);

function tokenizeMath(source) {
    const tokens = [];
    let index = 0;
    const push = (type, value) => tokens.push({ type, value });
    while (index < source.length) {
        const char = source[index];
        if (/\s/.test(char)) { index += 1; continue; }
        if (/[0-9]/.test(char)) {
            let end = index;
            while (end < source.length && /[0-9.]/.test(source[end])) end += 1;
            const text = source.slice(index, end);
            if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
            push('num', text);
            index = end;
            continue;
        }
        if (/[a-zA-Z]/.test(char)) {
            let end = index;
            while (end < source.length && /[a-zA-Z]/.test(source[end])) end += 1;
            const word = source.slice(index, end);
            if (GREEK[word]) push('mi', GREEK[word]);
            else if (BIG_OPERATORS[word]) push('bigop', BIG_OPERATORS[word]);
            else if (word === 'sqrt') push('sqrt', word);
            else if (FUNCTION_NAMES.has(word)) push('func', word);
            else if (SYMBOLS[word]) push(RELATION_CHARS.has(SYMBOLS[word]) ? 'rel' : 'mi', SYMBOLS[word]);
            else for (const letter of word) push('mi', letter);
            index = end;
            continue;
        }
        const pair = source.slice(index, index + 2);
        if (pair === '<=' || pair === '>=' || pair === '!=' || pair === '->' || pair === '<-') {
            push('rel', { '<=': '≤', '>=': '≥', '!=': '≠', '->': '→', '<-': '←' }[pair]);
            index += 2;
            continue;
        }
        if ('+-=<>'.includes(char)) { push('rel', char === '-' ? '−' : char); index += 1; continue; }
        if (char === '*') { push('mul', '⋅'); index += 1; continue; }
        if (char === '/') { push('div', char); index += 1; continue; }
        if (char === '^' || char === '_') { push('script', char); index += 1; continue; }
        if (char === '(' || char === ')' || char === '{' || char === '}' || char === '|') {
            push(char, char);
            index += 1;
            continue;
        }
        if (char === '!') { push('fact', char); index += 1; continue; }
        if (char === ',') { push('mo', ','); index += 1; continue; }
        if (/[\u0080-\uffff]/.test(char)) {
            // 数式の外字は文章としてそのまま置く。
            let end = index;
            while (end < source.length && /[\u0080-\uffff]/.test(source[end]) && !'（）'.includes(source[end])) end += 1;
            if (end === index) { push('mo', char); index += 1; continue; }
            push('mtext', source.slice(index, end));
            index = end;
            continue;
        }
        push('mo', char);
        index += 1;
    }
    return tokens;
}

class MathParser {
    constructor(tokens) {
        this.tokens = tokens;
        this.pos = 0;
        this.absDepth = 0;
    }

    peek() {
        return this.tokens[this.pos] || null;
    }

    next() {
        const token = this.tokens[this.pos];
        this.pos += 1;
        return token || null;
    }

    fail() {
        throw new Error('invalid math');
    }

    // ノードは { html, group } の形。group は括弧グループの中身で、
    // 分数や指数の位置では括弧を外して使う。
    wrap(node) {
        return node.group !== undefined ? node.group : node.html;
    }

    parseExpression() {
        let left = this.parseProduct();
        for (;;) {
            const token = this.peek();
            if (!token || token.type !== 'rel') break;
            this.next();
            const right = this.parseProduct();
            left = { html: `<mrow>${left.html}<mo>${token.value}</mo>${right.html}</mrow>` };
        }
        return left;
    }

    startsFactor(token, allowUnaryMinus = true) {
        if (!token) return false;
        if (token.type === 'rel') return allowUnaryMinus && token.value === '−';
        return ['num', 'mi', 'bigop', 'func', 'sqrt', 'mtext', 'mo', '(', '{', '|'].includes(token.type);
    }

    parseProduct() {
        let left = this.parsePower();
        for (;;) {
            const token = this.peek();
            if (!token) break;
            if (token.type === 'div') {
                this.next();
                const right = this.parsePower();
                left = { html: `<mfrac>${this.wrap(left)}${this.wrap(right)}</mfrac>` };
                continue;
            }
            if (token.type === 'mul') {
                this.next();
                const right = this.parsePower();
                left = { html: `<mrow>${left.html}<mo>${token.value}</mo>${right.html}</mrow>` };
                continue;
            }
            if (token.type === '|' && this.absDepth > 0) break;
            if (this.startsFactor(token, false)) {
                const right = this.parsePower();
                left = { html: `<mrow>${left.html}${right.html}</mrow>` };
                continue;
            }
            break;
        }
        return left;
    }

    parsePower() {
        let base = this.parseFactor();
        let sub = null;
        let sup = null;
        const collapse = () => {
            if (!sub && !sup) return;
            const baseHtml = this.wrap(base);
            if (base.bigop) {
                if (sub && sup) base = { html: `<munderover>${baseHtml}${this.wrap(sub)}${this.wrap(sup)}</munderover>` };
                else if (sub) base = { html: `<munder>${baseHtml}${this.wrap(sub)}</munder>` };
                else base = { html: `<mover>${baseHtml}${this.wrap(sup)}</mover>` };
            } else if (sub && sup) {
                base = { html: `<msubsup>${baseHtml}${this.wrap(sub)}${this.wrap(sup)}</msubsup>` };
            } else if (sub) {
                base = { html: `<msub>${baseHtml}${this.wrap(sub)}</msub>` };
            } else {
                base = { html: `<msup>${baseHtml}${this.wrap(sup)}</msup>` };
            }
            sub = null;
            sup = null;
        };
        for (;;) {
            const token = this.peek();
            if (!token) break;
            if (token.type === 'fact') {
                this.next();
                collapse();
                base = { html: `<mrow>${base.html}<mo>!</mo></mrow>` };
                continue;
            }
            if (token.type !== 'script') break;
            this.next();
            if (token.value === '^' && sup) collapse();
            if (token.value === '_' && sub) collapse();
            const script = this.parseFactor();
            if (token.value === '^') sup = script;
            else sub = script;
        }
        collapse();
        return base;
    }

    parseFactor() {
        const token = this.next();
        if (!token) this.fail();
        switch (token.type) {
            case 'num':
                return { html: `<mn>${token.value}</mn>` };
            case 'mi':
                return { html: `<mi>${escapeHtml(token.value)}</mi>` };
            case 'mtext':
                return { html: `<mtext>${escapeHtml(token.value)}</mtext>` };
            case 'bigop':
                return { html: `<mo>${token.value}</mo>`, bigop: true };
            case 'func': {
                const head = `<mi mathvariant="normal">${token.value}</mi>`;
                if (this.startsFactor(this.peek())) {
                    const arg = this.parseFactor();
                    return { html: `<mrow>${head}${arg.html}</mrow>` };
                }
                return { html: head };
            }
            case 'sqrt': {
                const arg = this.parseFactor();
                return { html: `<msqrt>${this.wrap(arg)}</msqrt>` };
            }
            case 'rel': {
                if (token.value !== '−') this.fail();
                const arg = this.parseFactor();
                return { html: `<mrow><mo>−</mo>${arg.html}</mrow>` };
            }
            case 'mo':
                return { html: `<mo>${escapeHtml(token.value)}</mo>` };
            case '(': {
                const inner = this.parseExpression();
                const close = this.next();
                if (!close || close.type !== ')') this.fail();
                return {
                    html: `<mrow><mo>(</mo>${inner.html}<mo>)</mo></mrow>`,
                    group: inner.html,
                };
            }
            case '{': {
                const inner = this.parseExpression();
                const close = this.next();
                if (!close || close.type !== '}') this.fail();
                return { html: inner.html, group: inner.html };
            }
            case '|': {
                this.absDepth += 1;
                const inner = this.parseExpression();
                this.absDepth -= 1;
                const close = this.next();
                if (!close || close.type !== '|') this.fail();
                return {
                    html: `<mrow><mo>|</mo>${inner.html}<mo>|</mo></mrow>`,
                    group: `<mrow><mo>|</mo>${inner.html}<mo>|</mo></mrow>`,
                };
            }
            default:
                return this.fail();
        }
    }
}

// [math] の中身を MathML へ変換する。変換できない場合は null を返す。
export function convertMathToMathML(source) {
    const text = String(source || '').trim();
    if (!text || text.length > 1000) return null;
    const tokens = tokenizeMath(text);
    if (!tokens || tokens.length === 0) return null;
    try {
        const parser = new MathParser(tokens);
        const result = parser.parseExpression();
        if (parser.pos !== tokens.length) return null;
        return `<math>${result.html}</math>`;
    } catch {
        return null;
    }
}
