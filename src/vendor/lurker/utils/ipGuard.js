// Copyright (c) 2026 Brad Root
// SPDX-License-Identifier: MPL-2.0
// Adapted for Relay XDCC from Lurker 49a74dace1910329876a80e9330b651f5d711fc1.
export function isBlockedIpv4(ip) {
    const parts = ip.split('.').map((p)=>Number(p));
    if (parts.length !== 4 || parts.some((p)=>!Number.isInteger(p) || p < 0 || p > 255)) {
        return true;
    }
    const [a, b] = parts;
    if (a === 0) return true;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
}
function parseIpv6(input) {
    let text = input;
    const dotted = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
    if (dotted) {
        const octets = dotted[2].split('.').map(Number);
        if (octets.some((o)=>!Number.isInteger(o) || o < 0 || o > 255)) return null;
        const pair = (a, b)=>((a << 8 | b) >>> 0).toString(16);
        text = `${dotted[1]}${pair(octets[0], octets[1])}:${pair(octets[2], octets[3])}`;
    }
    const groupsOf = (part)=>{
        if (part === '') return [];
        const out = [];
        for (const g of part.split(':')){
            if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
            out.push(Number.parseInt(g, 16));
        }
        return out;
    };
    const halves = text.split('::');
    if (halves.length > 2) return null;
    if (halves.length === 1) {
        const groups = groupsOf(text);
        return groups !== null && groups.length === 8 ? groups : null;
    }
    const left = groupsOf(halves[0]);
    const right = groupsOf(halves[1]);
    if (left === null || right === null) return null;
    if (left.length + right.length >= 8) return null;
    const elided = Array.from({
        length: 8 - left.length - right.length
    }).fill(0);
    return [
        ...left,
        ...elided,
        ...right
    ];
}
function embeddedIpv4(groups) {
    const isZero = (n)=>groups[n] === 0;
    const last32 = ()=>{
        const g6 = groups[6];
        const g7 = groups[7];
        return `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;
    };
    if ([
        0,
        1,
        2,
        3,
        4
    ].every(isZero) && groups[5] === 0xffff) return last32();
    if ([
        0,
        1,
        2,
        3,
        4,
        5
    ].every(isZero)) return last32();
    if (groups[0] === 0x64 && groups[1] === 0xff9b && [
        2,
        3,
        4,
        5
    ].every(isZero)) return last32();
    return null;
}
export function isBlockedIpLiteral(host) {
    const h = host.trim().toLowerCase();
    if (h === '') return true;
    const bare = h.replace(/^\[|\]$/g, '');
    if (bare === '') return true;
    if (!bare.includes(':')) return isBlockedIpv4(bare);
    const groups = parseIpv6(bare);
    if (groups === null) return true;
    const embedded = embeddedIpv4(groups);
    if (embedded !== null) return isBlockedIpv4(embedded);
    if (groups[0] === 0x2002) return true;
    if (groups[0] === 0x2001 && groups[1] === 0x0000) return true;
    return (groups[0] & 0xe000) !== 0x2000;
}

