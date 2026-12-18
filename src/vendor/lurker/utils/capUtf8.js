// Copyright (c) 2026 Brad Root
// SPDX-License-Identifier: MPL-2.0
// Adapted for Relay XDCC from Lurker 49a74dace1910329876a80e9330b651f5d711fc1.
const graphemes = new Intl.Segmenter(undefined, {
    granularity: 'grapheme'
});
export function utf8Bytes(text) {
    return Buffer.byteLength(text, 'utf8');
}
export function capUtf8(text, maxBytes) {
    if (utf8Bytes(text) <= maxBytes) return text;
    if (maxBytes <= 0) return '';
    let end = 0;
    let bytes = 0;
    for (const { segment } of graphemes.segment(text.slice(0, maxBytes + 2))){
        bytes += utf8Bytes(segment);
        if (bytes > maxBytes) break;
        end += segment.length;
    }
    if (end > 0) return text.slice(0, end);
    bytes = 0;
    for (const cp of text){
        bytes += utf8Bytes(cp);
        if (bytes > maxBytes) break;
        end += cp.length;
    }
    return text.slice(0, end);
}

