// Copyright (c) 2026 Brad Root
// SPDX-License-Identifier: MPL-2.0
// Adapted for Relay XDCC from Lurker 49a74dace1910329876a80e9330b651f5d711fc1.
import fs from 'fs';
import net from 'net';
import zlib from 'zlib';
import { isBlockedIpLiteral } from '../utils/ipGuard.js';
import { sanitizeDccFilename } from './dccPaths.js';
function parseUint(s) {
    if (!/^\d+$/.test(s)) return null;
    const n = Number(s);
    return Number.isSafeInteger(n) ? n : null;
}
export function decodeDccAddress(addr) {
    const s = addr.trim();
    if (s === '') return null;
    if (s.includes(':')) return net.isIPv6(s) ? s : null;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
        return s.split('.').every((o)=>Number(o) <= 255) ? s : null;
    }
    if (/^\d+$/.test(s)) {
        const n = Number(s);
        if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) return null;
        return `${n >>> 24 & 0xff}.${n >>> 16 & 0xff}.${n >>> 8 & 0xff}.${n & 0xff}`;
    }
    return null;
}
export function parseDcc(args) {
    const body = args.trim();
    if (body === '') return {
        kind: 'invalid',
        reason: 'empty DCC body'
    };
    const sp = body.indexOf(' ');
    const subtype = (sp === -1 ? body : body.slice(0, sp)).toUpperCase();
    const rest = sp === -1 ? '' : body.slice(sp + 1).trim();
    if (subtype === 'ACCEPT') return parseDccResumeLike('accept', rest);
    if (subtype === 'RESUME') return parseDccResumeLike('resume', rest);
    const m = /^([ST]{0,2})(SEND|CHAT)$/.exec(subtype);
    if (m && !m[1].includes('T')) {
        const secure = m[1].includes('S');
        return m[2] === 'SEND' ? parseDccSend(rest, secure) : parseDccChat(rest, secure);
    }
    return {
        kind: 'unsupported',
        subtype
    };
}
function parseDccChat(rest, secure) {
    if (rest === '') return {
        kind: 'invalid',
        reason: 'missing DCC CHAT parameters'
    };
    const fields = rest.split(/\s+/).filter(Boolean);
    if (fields.length < 3) {
        return {
            kind: 'invalid',
            reason: 'expected <protocol> <ip> <port> [token]'
        };
    }
    const [protocol, hostStr, portStr, tokenStr] = fields;
    const host = decodeDccAddress(hostStr);
    if (host === null) return {
        kind: 'invalid',
        reason: `bad address: ${hostStr}`
    };
    const port = parseUint(portStr);
    if (port === null || port > 65535) return {
        kind: 'invalid',
        reason: `bad port: ${portStr}`
    };
    let token = null;
    if (tokenStr !== undefined) {
        token = parseUint(tokenStr);
        if (token === null) return {
            kind: 'invalid',
            reason: `bad token: ${tokenStr}`
        };
    }
    if (port === 0 && token === null) {
        return {
            kind: 'invalid',
            reason: 'passive DCC CHAT offer carries no token'
        };
    }
    return {
        kind: 'chat',
        protocol,
        host,
        port,
        token,
        passive: port === 0,
        secure
    };
}
function parseDccResumeLike(kind, rest) {
    if (rest === '') {
        return {
            kind: 'invalid',
            reason: `missing DCC ${kind.toUpperCase()} parameters`
        };
    }
    return parseNamed(rest, 2, 3, (filename, fields)=>{
        const [portStr, posStr, tokenStr] = fields;
        const port = parseUint(portStr);
        if (port === null || port > 65535) return {
            kind: 'invalid',
            reason: `bad port: ${portStr}`
        };
        const position = parseUint(posStr);
        if (position === null) return {
            kind: 'invalid',
            reason: `bad position: ${posStr}`
        };
        let token = null;
        if (tokenStr !== undefined) {
            token = parseUint(tokenStr);
            if (token === null) return {
                kind: 'invalid',
                reason: `bad token: ${tokenStr}`
            };
        }
        return {
            kind,
            filename,
            port,
            position,
            token
        };
    });
}
function parseNamed(rest, min, max, read) {
    if (rest.startsWith('"')) {
        const end = rest.indexOf('"', 1);
        if (end === -1) return {
            kind: 'invalid',
            reason: 'unterminated quoted filename'
        };
        const filename = rest.slice(1, end);
        if (filename === '') return {
            kind: 'invalid',
            reason: 'empty filename'
        };
        const fields = rest.slice(end + 1).trim().split(/\s+/).filter(Boolean);
        if (fields.length < min || fields.length > max) {
            return {
                kind: 'invalid',
                reason: `expected ${min}-${max} fields after the filename`
            };
        }
        return read(filename, fields, false);
    }
    const words = rest.split(/ +/).filter(Boolean);
    if (words.length < 1 + min) {
        return {
            kind: 'invalid',
            reason: `expected ${min}-${max} fields after the filename`
        };
    }
    let first = null;
    if (words.length - 1 <= max) {
        first = read(words[0], words.slice(1), false);
        if (first.kind !== 'invalid') return first;
    }
    for(let n = max; n >= min; n--){
        if (words.length - n < 2) continue;
        const parsed = read(words.slice(0, -n).join(' '), words.slice(-n), true);
        if (parsed.kind !== 'invalid') return parsed;
    }
    return first ?? {
        kind: 'invalid',
        reason: `expected ${min}-${max} fields after the filename`
    };
}
function parseDccSend(rest, secure) {
    if (rest === '') return {
        kind: 'invalid',
        reason: 'missing DCC SEND parameters'
    };
    return parseNamed(rest, 3, 4, (filename, fields, fromRight)=>{
        const [hostStr, portStr, sizeStr, tokenStr] = fields;
        const host = decodeDccAddress(hostStr);
        if (host === null) return {
            kind: 'invalid',
            reason: `bad address: ${hostStr}`
        };
        if (fromRight && host.startsWith('0.')) {
            return {
                kind: 'invalid',
                reason: `bad address: ${hostStr}`
            };
        }
        const port = parseUint(portStr);
        if (port === null || port > 65535) return {
            kind: 'invalid',
            reason: `bad port: ${portStr}`
        };
        const size = parseUint(sizeStr);
        if (size === null) return {
            kind: 'invalid',
            reason: `bad size: ${sizeStr}`
        };
        let token = null;
        if (tokenStr !== undefined) {
            token = parseUint(tokenStr);
            if (token === null) return {
                kind: 'invalid',
                reason: `bad token: ${tokenStr}`
            };
        }
        if (port === 0 && token === null) {
            return {
                kind: 'invalid',
                reason: 'passive DCC SEND offer carries no token'
            };
        }
        return {
            kind: 'send',
            filename,
            host,
            port,
            size,
            token,
            passive: port === 0,
            secure
        };
    });
}
export function encodeDccAddress(host) {
    const h = host.trim();
    if (h.includes(':')) return net.isIPv6(h) ? h : null;
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (!m) return null;
    const o = m.slice(1).map((x)=>Number(x));
    if (o.some((x)=>x > 255)) return null;
    const n = (o[0] << 24 | o[1] << 16 | o[2] << 8 | o[3]) >>> 0;
    return String(n);
}
export function dccWireFilename(name) {
    return sanitizeDccFilename(name).replace(/"/g, "'").replace(/\s/g, '_');
}
function dccVerb(verb, secure) {
    return secure ? `S${verb}` : verb;
}
export function buildDccSend(file, host, port, size, secure = false) {
    const addr = encodeDccAddress(host);
    if (addr === null) return null;
    return `${dccVerb('SEND', secure)} ${file} ${addr} ${port} ${size}`;
}
export function buildDccSendPassive(file, size, token, secure = false) {
    return `${dccVerb('SEND', secure)} ${file} ${encodeDccAddress(PASSIVE_DCC_FAKE_HOST)} 0 ${size} ${token}`;
}
function echoDccFilename(name) {
    return name.includes(' ') ? `"${name}"` : name;
}
export function buildDccSendReply(file, host, port, size, token, secure = false) {
    const addr = encodeDccAddress(host);
    if (addr === null) return null;
    return `${dccVerb('SEND', secure)} ${echoDccFilename(file)} ${addr} ${port} ${size} ${token}`;
}
export function buildDccResume(file, port, position, token) {
    const head = `RESUME ${echoDccFilename(file)} ${port} ${position}`;
    return token === null ? head : `${head} ${token}`;
}
export function buildDccAccept(file, port, position, token) {
    return token === null ? `ACCEPT ${file} ${port} ${position}` : `ACCEPT ${file} ${port} ${position} ${token}`;
}
export function parseDccRejectSend(body) {
    const m = /^REJECT\s+SEND\s+(.+)$/i.exec(body.trim());
    if (!m) return null;
    const file = m[1].trim();
    return file.startsWith('"') && file.endsWith('"') && file.length > 1 ? file.slice(1, -1) : file;
}
export function buildDccChat(host, port, secure = false) {
    const addr = encodeDccAddress(host);
    if (addr === null) return null;
    return `${dccVerb('CHAT', secure)} chat ${addr} ${port}`;
}
export function buildDccChatPassive(host, token, secure = false) {
    const addr = encodeDccAddress(host);
    if (addr === null) return null;
    return `${dccVerb('CHAT', secure)} chat ${addr} 0 ${token}`;
}
export function buildDccChatReverse(host, port, token, secure = false) {
    const addr = encodeDccAddress(host);
    if (addr === null) return null;
    return `${dccVerb('CHAT', secure)} chat ${addr} ${port} ${token}`;
}
export const PASSIVE_DCC_FAKE_HOST = '1.1.1.1';
export function parseDccChatLine(line) {
    let body = line;
    for (const prefix of [
        'CTCP_MESSAGE ',
        'CTCP_REPLY '
    ]){
        if (body.startsWith(prefix)) {
            body = body.slice(prefix.length);
            break;
        }
    }
    if (body.length >= 2 && body.startsWith('\u0001') && body.endsWith('\u0001')) {
        const inner = body.slice(1, -1);
        if (/^ACTION(\s|$)/i.test(inner)) {
            return {
                text: inner.slice(6).replace(/^\s/, ''),
                action: true
            };
        }
        return {
            text: inner,
            action: false
        };
    }
    return {
        text: body,
        action: false
    };
}
export function formatBytes(n) {
    if (n < 1024) return `${n} B`;
    const units = [
        'KB',
        'MB',
        'GB',
        'TB',
        'PB'
    ];
    let v = n / 1024;
    let i = 0;
    while(v >= 1024 && i < units.length - 1){
        v /= 1024;
        i++;
    }
    return `${v.toFixed(1)} ${units[i]}`;
}
export function formatDccOfferLine(nick, offer) {
    const mode = offer.passive ? ' (passive)' : '';
    const verb = offer.secure ? 'DCC SSEND (secure)' : 'DCC SEND';
    return `${nick} offered "${offer.filename}" (${formatBytes(offer.size)}) via ${verb}${mode}`;
}
export function isBlockedDccHost(host) {
    return isBlockedIpLiteral(host);
}
export function crc32Update(crc, buf) {
    return zlib.crc32(buf, crc) >>> 0;
}
export async function crc32OfFile(filePath) {
    let crc = 0;
    for await (const chunk of fs.createReadStream(filePath))crc = crc32Update(crc, chunk);
    return crc;
}
export function crc32Hex(crc) {
    return (crc >>> 0).toString(16).toUpperCase().padStart(8, '0');
}
export function parseCrcFromFilename(name) {
    const m = /[[(]([0-9A-Fa-f]{8})[\])](?:\.[^\])]*)?$/.exec(name);
    return m ? m[1].toUpperCase() : null;
}

