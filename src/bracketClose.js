import { resolveBracketTagName, isBracketCloseTagFor } from './tags.js';

// 閉じタグの位置を1回の走査で集めた索引。未閉じのタグがあると
// 呼び出しごとに文書末尾まで走査し直す形になるため、参照に置き換える。
export function createBracketCloseIndex(source) {
    const objectCloses = [];
    const animateCloseByOpenEnd = new Map();
    const openStack = [];
    const pattern = /\[(?:\/([a-z]{0,8})|([a-z]{1,8})(?:=[^\]\r\n]{1,200})?)\]/g;
    let candidate;
    while ((candidate = pattern.exec(source)) !== null) {
        if (candidate[0].startsWith('[/')) {
            if (isBracketCloseTagFor(candidate[1], 'object')) {
                objectCloses.push({ index: candidate.index, end: candidate.index + candidate[0].length });
            }
            if (candidate[1] && resolveBracketTagName(candidate[1]) === 'animate' && openStack.length > 0) {
                const openEnd = openStack.pop();
                animateCloseByOpenEnd.set(openEnd, { index: candidate.index, end: candidate.index + candidate[0].length });
            }
            continue;
        }
        if (candidate[2] && resolveBracketTagName(candidate[2]) === 'animate') {
            openStack.push(candidate.index + candidate[0].length);
        }
    }
    return {
        findObjectClose(from) {
            let low = 0;
            let high = objectCloses.length;
            while (low < high) {
                const middle = (low + high) >> 1;
                if (objectCloses[middle].index < from) low = middle + 1;
                else high = middle;
            }
            return low < objectCloses.length ? objectCloses[low] : null;
        },
        findAnimateClose(from) {
            return animateCloseByOpenEnd.get(from) ?? null;
        },
    };
}
