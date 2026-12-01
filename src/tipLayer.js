// Tip は本文の Box の外のレイヤーに出す。本文の幅や高さで切らず、全文を表示する。
// バブル要素は文面の保持だけに使い、表示はこのレイヤーが担う。
let tipLayerElement = null;
let tipLayerAnchor = null;
let tipLayerSticky = false;
let tipLayerListenersReady = false;

function tipPageZoom() {
    const root = document.documentElement;
    const width = root?.offsetWidth || 0;
    return width > 0 ? root.getBoundingClientRect().width / width : 1;
}

function hideTipLayer() {
    tipLayerAnchor = null;
    tipLayerSticky = false;
    if (tipLayerElement) tipLayerElement.classList.remove('is-visible');
}

// sticky はタップで出した表示。ホバーの出入りでは消さない。
function showTipLayer(anchor, sticky = false) {
    const bubble = anchor.querySelector('.markdown-tip-bubble, .nyarkdown-tip-bubble');
    const text = bubble?.textContent || '';
    if (!text) return;
    ensureTipLayer();
    if (!tipLayerElement) return;
    tipLayerAnchor = anchor;
    tipLayerSticky = sticky;
    tipLayerElement.textContent = text;
    tipLayerElement.classList.add('is-visible');
    const zoom = tipPageZoom();
    const rect = anchor.getBoundingClientRect();
    // レイヤーの寸法はレイアウト上の値で返るため、画面上の実寸へ直してから
    // アンカーの矩形（画面上の座標）と突き合わせる。
    const layerWidth = tipLayerElement.offsetWidth * zoom;
    const layerHeight = tipLayerElement.offsetHeight * zoom;
    let left = rect.left + rect.width / 2 - layerWidth / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - layerWidth - 8));
    let top = rect.top - layerHeight - 6;
    if (top < 8) top = rect.bottom + 6;
    tipLayerElement.style.left = `${left / zoom}px`;
    tipLayerElement.style.top = `${top / zoom}px`;
}

function findTipAnchor(target) {
    return target instanceof Element ? target.closest('.markdown-tip, .nyarkdown-tip') : null;
}

function ensureTipLayer() {
    if (typeof document === 'undefined') return;
    if (!tipLayerElement) {
        tipLayerElement = document.createElement('div');
        tipLayerElement.className = 'markdown-tip-layer';
        document.body.appendChild(tipLayerElement);
    }
    if (tipLayerListenersReady) return;
    tipLayerListenersReady = true;
    document.addEventListener('mouseover', (event) => {
        const anchor = findTipAnchor(event.target);
        if (anchor) {
            if (anchor !== tipLayerAnchor) showTipLayer(anchor);
        } else if (!tipLayerSticky && tipLayerAnchor && !tipLayerAnchor.contains(event.relatedTarget)) {
            hideTipLayer();
        }
    });
    document.addEventListener('mouseout', (event) => {
        if (tipLayerSticky) return;
        if (tipLayerAnchor && tipLayerAnchor.contains(event.target) && !tipLayerAnchor.contains(event.relatedTarget)) {
            hideTipLayer();
        }
    });
    document.addEventListener('focusin', (event) => {
        const anchor = findTipAnchor(event.target);
        if (anchor) showTipLayer(anchor);
    });
    document.addEventListener('focusout', (event) => {
        if (tipLayerAnchor && !tipLayerAnchor.contains(event.relatedTarget)) hideTipLayer();
    });
    // タップで Tip を出し、そのタップはポスト側の処理へ伝えない。
    document.addEventListener('click', (event) => {
        const anchor = findTipAnchor(event.target);
        if (!anchor) return;
        if (anchor.closest('.markdown-content-editor')) return;
        if (event.target.closest('a, button')) return;
        event.stopPropagation();
        showTipLayer(anchor, true);
    }, true);
    document.addEventListener('pointerdown', (event) => {
        if (tipLayerAnchor && !findTipAnchor(event.target)) hideTipLayer();
    }, true);
    window.addEventListener('scroll', hideTipLayer, { capture: true, passive: true });
    window.addEventListener('resize', hideTipLayer);
    window.addEventListener('hashchange', hideTipLayer);
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => ensureTipLayer(), { once: true });
    } else {
        ensureTipLayer();
    }
}
