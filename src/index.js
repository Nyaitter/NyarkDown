export { createNyarkDownRenderer } from './renderer.js';
export { countEffectiveCharacters } from './counter.js';
export { expandAbbreviatedTags } from './expand.js';
export { attachNyarkDownAnimation, observeNyarkDownVisibility } from './animation.js';
export { renderDrawSvg, matchDrawSpanAt } from './draw.js';
export {
    BRACKET_TAG_NAMES,
    STANDALONE_TAG_NAMES,
    ATTACH_ID_MAX_LENGTH,
    resolveBracketTagName,
    isBracketCloseTagFor,
    resolveStandaloneTagName,
    createAttachElementRegex,
    findAttachReferences,
} from './tags.js';
export { getSafeLinkUrl } from './utils.js';

import { createNyarkDownRenderer } from './renderer.js';

const defaultRenderer = createNyarkDownRenderer();

// 依存を渡さない変換。メンション解決やカスタム絵文字は働かない。
export function renderNyarkDown(source, options) {
    return defaultRenderer.renderNyarkDown(source, options);
}

export function validateNyarkDown(source) {
    return defaultRenderer.validateNyarkDown(source);
}
