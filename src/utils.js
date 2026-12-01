import { decodeHtmlEntities } from './entities.js';

export function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

// 本文中の URL 用。http と https を許可する。
export function getSafeHttpUrl(value) {
    const raw = decodeHtmlEntities(value);
    if (
        /[\u0000-\u001F\u007F]/.test(raw) ||
        /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw)
    )
        return '';
    try {
        const parsed = new URL(raw);
        if (
            !['http:', 'https:'].includes(parsed.protocol) ||
            parsed.username ||
            parsed.password
        )
            return '';
        return parsed.href;
    } catch (_) {
        return '';
    }
}

/**
 * リンク用のURLはHTTPSだけを許可する。
 * プロトコル相対URL・data:・javascript:・file:・認証情報付きURLも拒否する。
 */
export function getSafeLinkUrl(value) {
    const raw = decodeHtmlEntities(value);
    // 制御文字とそのパーセントエンコードは、ブラウザ・中継層ごとの解釈差を避けるため拒否する。
    if (
        /[\u0000-\u001F\u007F]/.test(raw) ||
        /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw)
    )
        return '';
    try {
        const url = new URL(raw);
        if (url.protocol !== 'https:' || url.username || url.password) return '';
        return url.href;
    } catch (_) {
        return '';
    }
}
