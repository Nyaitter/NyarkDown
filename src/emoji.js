// Fast check for characters that might require twemoji/emojione parsing.
const MAYBE_EMOJI_REGEX = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/u;

// 絵文字設定に応じた変換。変換ライブラリはグローバルにあるものを使う。
export function convertEmoji(str, setting = 'twemoji') {
    if (!str || typeof str !== 'string') return '';
    switch (setting) {
        case 'twemoji': {
            if (typeof globalThis.twemoji === 'undefined') return str;
            if (!MAYBE_EMOJI_REGEX.test(str)) return str;
            try {
                return globalThis.twemoji.parse(str, {
                    callback: (icon) =>
                        `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/${icon}.svg`,
                });
            } catch (_) {
                return str;
            }
        }
        case 'emojione': {
            if (typeof globalThis.emojione === 'undefined') return str;
            if (!MAYBE_EMOJI_REGEX.test(str) && !/:[a-zA-Z0-9_+]+:/.test(str)) return str;
            try {
                return globalThis.emojione.toImage(str);
            } catch (_) {
                return str;
            }
        }
        default:
            return str;
    }
}

function normalizeEmojiFormat(format) {
    const value = typeof format === 'string' ? format.toLowerCase() : '';
    return /^[a-z0-9]{1,10}$/.test(value) ? value : 'svg';
}

export function createCustomEmojiMarkup(emojiId, { baseUrl = '', editorSyntax = false, format = 'svg' } = {}) {
    const image = `<img src="${baseUrl}${encodeURIComponent(emojiId)}.${normalizeEmojiFormat(format)}" alt="_${emojiId}_" data-emoji-id="${emojiId}" style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji">`;
    if (!editorSyntax) return image;
    return `<span class="markdown-editor-emoji" data-emoji-id="${emojiId}" contenteditable="false">${image}</span>`;
}

export function replaceCustomEmojis(value, { customEmojiSet, customEmojiFormats, baseUrl = '', editorSyntax = false } = {}) {
    if (!customEmojiSet || customEmojiSet.size === 0) return value;
    if (!value.includes('_')) return value;
    let output = '';
    let cursor = 0;

    while (cursor < value.length) {
        const open = value.indexOf('_', cursor);
        if (open === -1) {
            output += value.slice(cursor);
            break;
        }

        output += value.slice(cursor, open);
        let matchedId = null;
        let matchedEnd = -1;
        const maximumEnd = Math.min(value.length - 1, open + 81);

        // Prefer the longest valid registered ID, but never let an unrelated
        // trailing underscore invalidate an already-complete `_emoji_` token.
        for (let end = maximumEnd; end > open + 1; end -= 1) {
            if (value[end] !== '_') continue;
            const emojiId = value.slice(open + 1, end);
            if (!/^[A-Za-z0-9_-]{1,80}$/.test(emojiId)) continue;
            if (!customEmojiSet.has(emojiId)) continue;
            matchedId = emojiId;
            matchedEnd = end;
            break;
        }

        if (matchedId !== null) {
            const format = customEmojiFormats instanceof Map ? customEmojiFormats.get(matchedId) : undefined;
            output += createCustomEmojiMarkup(matchedId, { baseUrl, editorSyntax, format });
            cursor = matchedEnd + 1;
            continue;
        }

        output += '_';
        cursor = open + 1;
    }

    return output;
}
