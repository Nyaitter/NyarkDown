// NyarkDown アニメーションの制御。HTML を配置した要素へ接続して使う。
// 接続した範囲の中の object だけが対象になる。

const FONT_STACKS = {
    serif: '"Hiragino Mincho ProN","Yu Mincho","MS PMincho",serif',
    sans: '"Hiragino Kaku Gothic ProN","Yu Gothic","MS PGothic",sans-serif',
    mono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
};

export const ANIMATION_DEFAULTS = {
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

const NUMERIC_PROPS = [
    'size', 'rotate', 'x', 'y', 'opacity', 'scale', 'blur', 'spacing',
    'weight', 'width', 'leading', 'skew', 'indent', 'reveal',
];
const COLOR_PROPS = ['color', 'bg', 'highlight', 'shadow', 'glow', 'frame'];

const NAMED_RGB = {
    black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0],
    green: [0, 128, 0], blue: [0, 0, 255], yellow: [255, 255, 0],
    orange: [255, 165, 0], purple: [128, 0, 128], pink: [255, 192, 203],
    gray: [128, 128, 128], grey: [128, 128, 128], brown: [165, 42, 42],
    cyan: [0, 255, 255], magenta: [255, 0, 255], lime: [0, 255, 0],
    navy: [0, 0, 128], teal: [0, 128, 128], silver: [192, 192, 192],
    maroon: [128, 0, 0], olive: [128, 128, 0], aqua: [0, 255, 255],
    fuchsia: [255, 0, 255],
};

function parseColor(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim().toLowerCase();
    if (NAMED_RGB[text]) return [...NAMED_RGB[text]];
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
    if (!hex) return null;
    const body = hex[1].length === 3
        ? hex[1].split('').map((c) => c + c).join('')
        : hex[1];
    return [
        parseInt(body.slice(0, 2), 16),
        parseInt(body.slice(2, 4), 16),
        parseInt(body.slice(4, 6), 16),
    ];
}

function formatColor(rgb) {
    return `rgb(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])})`;
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function lerpColor(a, b, t) {
    const ca = parseColor(a);
    const cb = parseColor(b);
    if (!ca || !cb) return t >= 1 ? b : a;
    return formatColor([
        lerp(ca[0], cb[0], t),
        lerp(ca[1], cb[1], t),
        lerp(ca[2], cb[2], t),
    ]);
}

// 状態から、そのまま要素へ付けられるスタイル文字列を作る。
export function buildAnimationStyleText(state) {
    if (state.hide) return 'display:none';
    const styles = [];
    if (state.color) styles.push(`color:${state.color}`);
    if (state.size !== 1) styles.push(`font-size:${state.size}em`);
    if (state.weight !== 1) styles.push(`font-weight:${Math.round(state.weight * 400)}`);
    if (state.font) styles.push(`font-family:${FONT_STACKS[state.font]}`);
    if (state.leading !== null && state.leading !== undefined) styles.push(`line-height:${state.leading}`);
    if (state.spacing) styles.push(`letter-spacing:${state.spacing}em`);
    if (state.opacity !== 1) styles.push(`opacity:${state.opacity}`);
    if (state.bg) styles.push(`background-color:${state.bg}`);
    if (state.highlight) styles.push(`background-color:${state.highlight}`);
    if (state.grad) {
        styles.push(`background-image:linear-gradient(90deg,${state.grad.from},${state.grad.to})`);
        styles.push('-webkit-background-clip:text');
        styles.push('background-clip:text');
        styles.push('color:transparent');
    }
    if (state.blur) styles.push(`filter:blur(${state.blur}px)`);
    const shadows = [];
    if (state.shadow) shadows.push(`0.08em 0.08em 0.15em ${state.shadow}`);
    if (state.glow) shadows.push(`0 0 0.35em ${state.glow}`, `0 0 0.7em ${state.glow}`);
    if (shadows.length) styles.push(`text-shadow:${shadows.join(',')}`);
    if (state.outline) styles.push(`-webkit-text-stroke:${state.outline.width}px ${state.outline.color}`);
    if (state.dot) styles.push('text-emphasis:filled dot');
    if (state.wave) styles.push('text-decoration-line:underline', 'text-decoration-style:wavy');
    else if (state.double) styles.push('text-decoration-line:underline', 'text-decoration-style:double');
    else if (state.underline) styles.push('text-decoration-line:underline');
    if (state.frame) {
        styles.push(`border:2px solid ${state.frame}`);
        styles.push('border-radius:6px');
        styles.push('padding:0.05em 0.3em');
    }
    if (state.shape === 'circle') styles.push('clip-path:circle(50%)');
    else if (state.shape === 'round') styles.push('border-radius:6px');
    if (state.z !== null && state.z !== undefined) {
        styles.push('position:relative');
        styles.push(`z-index:${state.z}`);
    }
    if (state.blink !== null && state.blink !== undefined) {
        styles.push(`animation:nyarkdown-blink ${state.blink}s linear infinite`);
    }
    if (state.align) styles.push(`text-align:${state.align}`);
    if (state.indent !== null && state.indent !== undefined) styles.push(`text-indent:${state.indent}em`);
    const flipX = state.flip === 'x' || state.flip === 'xy';
    const flipY = state.flip === 'y' || state.flip === 'xy';
    const scaleX = state.scale * state.width * (flipX ? -1 : 1);
    const scaleY = state.scale * (flipY ? -1 : 1);
    const hasBaseTransform = Boolean(state.rotate || state.x || state.y);
    const hasTransform = hasBaseTransform || Boolean(state.skew) || scaleX !== 1 || scaleY !== 1;
    let inlineBlock = false;
    if (state.vertical) {
        styles.push('display:inline-block');
        styles.push('writing-mode:vertical-rl');
        inlineBlock = true;
    }
    if (hasTransform) {
        if (!inlineBlock) styles.push('display:inline-block');
        const parts = [];
        if (hasBaseTransform) {
            parts.push(`translate(${state.x}em,${-state.y}em)`, `rotate(${state.rotate}deg)`);
        }
        if (state.skew) parts.push(`skewX(${state.skew}deg)`);
        if (scaleX !== 1 || scaleY !== 1) parts.push(`scale(${scaleX},${scaleY})`);
        styles.push(`transform:${parts.join(' ')}`);
        styles.push(`transform-origin:${state.origin ? state.origin.replace('-', ' ') : 'center'}`);
    } else if (state.origin) {
        styles.push(`transform-origin:${state.origin.replace('-', ' ')}`);
    }
    return styles.join(';');
}

function cubicBezier(p1x, p1y, p2x, p2y) {
    const sampleX = (t) => 3 * (1 - t) ** 2 * t * p1x + 3 * (1 - t) * t ** 2 * p2x + t ** 3;
    const sampleY = (t) => 3 * (1 - t) ** 2 * t * p1y + 3 * (1 - t) * t ** 2 * p2y + t ** 3;
    return (x) => {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        let lo = 0;
        let hi = 1;
        let t = x;
        for (let i = 0; i < 24; i += 1) {
            t = (lo + hi) / 2;
            if (sampleX(t) < x) lo = t;
            else hi = t;
        }
        return sampleY(t);
    };
}

const EASINGS = {
    linear: (t) => t,
    ease: cubicBezier(0.25, 0.1, 0.25, 1),
    'ease-in': cubicBezier(0.42, 0, 1, 1),
    'ease-out': cubicBezier(0, 0, 0.58, 1),
    'ease-in-out': cubicBezier(0.42, 0, 0.58, 1),
    step: (t) => (t < 1 ? 0 : 1),
};

// from から to へ、進み具合 t で補間した状態を作る。
// 補間しないプロパティは終了時に切り替わり、hide の解除だけは開始時に切り替わる。
function interpolateState(from, to, t, rawT) {
    const out = { ...from };
    for (const key of Object.keys(to)) {
        if (!(key in from)) continue;
        const a = from[key];
        const b = to[key];
        if (a === b) { out[key] = b; continue; }
        if (key === 'hide') {
            out[key] = b === false ? b : (rawT >= 1 ? b : a);
            continue;
        }
        if (NUMERIC_PROPS.includes(key) && typeof a === 'number' && typeof b === 'number') {
            out[key] = lerp(a, b, t);
            continue;
        }
        if (COLOR_PROPS.includes(key) && a && b) {
            out[key] = lerpColor(a, b, t);
            continue;
        }
        if (key === 'grad' && a && b) {
            out[key] = { from: lerpColor(a.from, b.from, t), to: lerpColor(a.to, b.to, t) };
            continue;
        }
        if (key === 'outline' && a && b) {
            out[key] = { width: lerp(a.width, b.width, t), color: lerpColor(a.color, b.color, t) };
            continue;
        }
        out[key] = rawT >= 1 ? b : a;
    }
    return out;
}

// 値が null のプロパティは、そのプロパティの既定の状態へ戻る。
function applyStepChanges(state, step) {
    const next = { ...state };
    for (const [key, value] of Object.entries(step.props || {})) {
        next[key] = value === null ? ANIMATION_DEFAULTS[key] : value;
    }
    return next;
}

function computeFinalState(steps, initial) {
    let state = { ...initial };
    for (const step of steps) {
        const target = applyStepChanges(state, step);
        const loops = step.loop === 'inf' ? 1 : (step.loop || 1);
        state = step.alternate && loops % 2 === 0 ? state : target;
    }
    return state;
}

const MAX_CONCURRENT = 20;
let activePlayers = 0;
const slotWaiters = [];

function acquireSlot(owner) {
    if (activePlayers < MAX_CONCURRENT) {
        activePlayers += 1;
        owner.slotHeld = true;
        return true;
    }
    if (!slotWaiters.includes(owner)) slotWaiters.push(owner);
    return false;
}

function releaseSlot(owner) {
    const waiterIndex = slotWaiters.indexOf(owner);
    if (waiterIndex !== -1) slotWaiters.splice(waiterIndex, 1);
    if (!owner.slotHeld) return;
    owner.slotHeld = false;
    activePlayers -= 1;
    while (activePlayers < MAX_CONCURRENT && slotWaiters.length > 0) {
        const next = slotWaiters.shift();
        if (next.onSlotAvailable()) break;
    }
}

function splitUnits(element) {
    if (element.__ndUnits) return element.__ndUnits;
    if (typeof document === 'undefined') return [];
    const units = [];
    const nodes = Array.from(element.childNodes || []);
    for (const node of nodes) {
        if (node.nodeType === 3) {
            const text = node.textContent || '';
            const fragment = document.createDocumentFragment();
            for (const char of Array.from(text)) {
                const span = document.createElement('span');
                span.className = 'nd-unit';
                span.textContent = char;
                fragment.appendChild(span);
                units.push(span);
            }
            node.replaceWith(fragment);
        } else if (node.nodeType === 1) {
            const wrapper = document.createElement('span');
            wrapper.className = 'nd-unit';
            node.replaceWith(wrapper);
            wrapper.appendChild(node);
            units.push(wrapper);
        }
    }
    element.__ndUnits = units;
    return units;
}

function applyReveal(element, fraction) {
    const units = splitUnits(element);
    if (units.length === 0) return;
    const visibleCount = Math.round(units.length * fraction);
    units.forEach((unit, i) => {
        unit.style.visibility = i < visibleCount ? '' : 'hidden';
    });
}

const raf = typeof requestAnimationFrame === 'function'
    ? (cb) => requestAnimationFrame(cb)
    : (cb) => setTimeout(() => cb(Date.now()), 16);
const cancelRaf = typeof cancelAnimationFrame === 'function'
    ? (id) => cancelAnimationFrame(id)
    : (id) => clearTimeout(id);

function createInertController() {
    return {
        start() {}, pause() {}, resume() {}, stop() {}, destroy() {},
        setReducedMotion() {},
    };
}

/**
 * HTML を配置した要素へアニメーション制御を接続する。
 * 接続は同期的に初期状態を適用してから返る。
 */
export function attachNyarkDownAnimation(root, options = {}) {
    if (!root || typeof root.querySelector !== 'function') return createInertController();
    const dataElement = root.querySelector('.nd-animation-data');
    if (!dataElement) return createInertController();
    let data;
    try {
        data = JSON.parse(dataElement.getAttribute('data-animation') || '');
    } catch {
        return createInertController();
    }
    if (!data || typeof data !== 'object') return createInertController();

    const steps = Array.isArray(data.steps) ? data.steps : [];
    const placements = new Map();
    root.querySelectorAll('.nd-object').forEach((element) => {
        const id = element.dataset ? element.dataset.obj : element.getAttribute('data-obj');
        if (!id) return;
        if (!placements.has(id)) placements.set(id, []);
        placements.get(id).push(element);
    });

    const initials = new Map();
    for (const [id, info] of Object.entries(data.objects || {})) {
        initials.set(id, { ...ANIMATION_DEFAULTS, hide: Boolean(info && info.hide) });
    }
    for (const id of placements.keys()) {
        if (!initials.has(id)) initials.set(id, { ...ANIMATION_DEFAULTS });
    }

    const owner = { slotHeld: false, onSlotAvailable: () => false };
    let status = 'idle';
    let rafId = null;
    let lastTimestamp = null;
    let currentStepIndex = 0;
    let phase = 'delay';
    let phaseElapsed = 0;
    let iteration = 0;
    let fromState = null;
    let toState = null;
    const currentStates = new Map();
    for (const [id, initial] of initials) currentStates.set(id, { ...initial });

    const reducedMotionOption = options ? options.reducedMotion : undefined;
    const isReducedMotion = () => (typeof reducedMotionOption === 'function'
        ? Boolean(reducedMotionOption())
        : Boolean(reducedMotionOption));

    const applyState = (id, state) => {
        const elements = placements.get(id);
        if (!elements) return;
        const styleText = buildAnimationStyleText(state);
        for (const element of elements) {
            element.style.cssText = styleText;
            if (state.reveal < 1) applyReveal(element, state.reveal);
            else if (element.__ndUnits) applyReveal(element, 1);
        }
    };

    const applyAllInitial = () => {
        for (const [id, initial] of initials) {
            currentStates.set(id, { ...initial });
            applyState(id, initial);
        }
    };

    const applyFinal = () => {
        const byObject = new Map();
        for (const step of steps) {
            if (!byObject.has(step.obj)) byObject.set(step.obj, []);
            byObject.get(step.obj).push(step);
        }
        for (const [id, initial] of initials) {
            const finalState = computeFinalState(byObject.get(id) || [], initial);
            currentStates.set(id, finalState);
            applyState(id, finalState);
        }
    };

    applyAllInitial();

    const cancelLoop = () => {
        if (rafId !== null) {
            cancelRaf(rafId);
            rafId = null;
        }
        lastTimestamp = null;
    };

    const finish = () => {
        status = 'finished';
        cancelLoop();
        releaseSlot(owner);
    };

    const beginStep = (stepIndex) => {
        currentStepIndex = stepIndex;
        const step = steps[stepIndex];
        iteration = 0;
        phase = 'delay';
        phaseElapsed = 0;
        const initial = initials.get(step.obj) || ANIMATION_DEFAULTS;
        fromState = { ...(currentStates.get(step.obj) || initial) };
        toState = applyStepChanges(fromState, step);
    };

    const commitIterationEnd = (step, reversed) => {
        const target = reversed ? fromState : toState;
        currentStates.set(step.obj, { ...target });
        applyState(step.obj, target);
    };

    const advance = (dt) => {
        let budget = dt;
        let guard = 0;
        while (budget >= 0 && status === 'playing' && guard < 1000) {
            guard += 1;
            const step = steps[currentStepIndex];
            if (!step) { finish(); return; }
            if (!placements.has(step.obj)) {
                // 対象が無いステップは何もせず次へ進む。
                if (currentStepIndex + 1 >= steps.length) { finish(); return; }
                beginStep(currentStepIndex + 1);
                continue;
            }
            if (phase === 'delay') {
                const remaining = (step.delay || 0) - phaseElapsed;
                if (budget < remaining) {
                    phaseElapsed += budget;
                    budget = 0;
                    break;
                }
                budget -= remaining;
                phase = 'run';
                phaseElapsed = 0;
                continue;
            }
            const duration = step.duration || 0;
            const loops = step.loop === 'inf' ? Infinity : (step.loop || 1);
            const reversed = Boolean(step.alternate) && iteration % 2 === 1;
            if (duration <= 0) {
                commitIterationEnd(step, reversed);
                iteration += 1;
                if (iteration >= loops) {
                    if (currentStepIndex + 1 >= steps.length) { finish(); return; }
                    beginStep(currentStepIndex + 1);
                } else {
                    phaseElapsed = 0;
                }
                continue;
            }
            const remaining = duration - phaseElapsed;
            if (budget < remaining) {
                phaseElapsed += budget;
                const rawT = phaseElapsed / duration;
                const eased = (EASINGS[step.ease] || EASINGS.ease)(rawT);
                // 復路では from と to を入れ替えて補間する。
                const state = reversed
                    ? interpolateState(toState, fromState, eased, rawT)
                    : interpolateState(fromState, toState, eased, rawT);
                applyState(step.obj, state);
                budget = 0;
                break;
            }
            budget -= remaining;
            commitIterationEnd(step, reversed);
            iteration += 1;
            phaseElapsed = 0;
            if (iteration >= loops) {
                if (currentStepIndex + 1 >= steps.length) { finish(); return; }
                beginStep(currentStepIndex + 1);
            }
        }
    };

    const tick = (timestamp) => {
        if (status !== 'playing') return;
        try {
            if (typeof root.isConnected === 'boolean' && !root.isConnected) {
                controller.destroy();
                return;
            }
            if (lastTimestamp === null) lastTimestamp = timestamp;
            const dt = Math.min(250, Math.max(0, timestamp - lastTimestamp));
            lastTimestamp = timestamp;
            advance(dt);
            if (status === 'playing') rafId = raf(tick);
        } catch {
            // そのポストのアニメーションだけを止め、本文の表示は保つ。
            finish();
        }
    };

    const startLoop = () => {
        cancelLoop();
        lastTimestamp = null;
        rafId = raf(tick);
    };

    owner.onSlotAvailable = () => {
        if (status !== 'waiting') return false;
        status = 'playing';
        owner.slotHeld = true;
        activePlayers += 1;
        startLoop();
        return true;
    };

    const controller = {
        start() {
            if (status === 'playing' || status === 'waiting' || status === 'destroyed') return;
            if (isReducedMotion()) {
                applyFinal();
                status = 'finished';
                return;
            }
            applyAllInitial();
            if (steps.length === 0) { status = 'finished'; return; }
            beginStep(0);
            if (acquireSlot(owner)) {
                status = 'playing';
                startLoop();
            } else {
                status = 'waiting';
            }
        },
        pause() {
            if (status !== 'playing' && status !== 'waiting') return;
            status = 'paused';
            cancelLoop();
            releaseSlot(owner);
        },
        resume() {
            if (status !== 'paused') return;
            if (isReducedMotion()) {
                applyFinal();
                status = 'finished';
                return;
            }
            if (acquireSlot(owner)) {
                status = 'playing';
                startLoop();
            } else {
                status = 'waiting';
            }
        },
        stop() {
            if (status === 'destroyed') return;
            cancelLoop();
            releaseSlot(owner);
            applyAllInitial();
            status = 'idle';
        },
        destroy() {
            if (status === 'destroyed') return;
            cancelLoop();
            releaseSlot(owner);
            status = 'destroyed';
        },
        setReducedMotion(value) {
            if (status === 'destroyed') return;
            if (value) {
                cancelLoop();
                releaseSlot(owner);
                applyFinal();
                status = 'finished';
            }
        },
    };

    if (isReducedMotion()) {
        applyFinal();
        status = 'finished';
    }

    return controller;
}

/**
 * PostBox が画面に入ったら再開し、画面から出たら一時停止する監視を付ける。
 * 戻り値の関数を呼ぶと監視を解除する。
 */
export function observeNyarkDownVisibility(root, controller) {
    if (!root || !controller || typeof IntersectionObserver !== 'function') {
        return () => {};
    }
    const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (entry.isIntersecting) controller.resume();
            else controller.pause();
        }
    });
    observer.observe(root);
    return () => observer.disconnect();
}
