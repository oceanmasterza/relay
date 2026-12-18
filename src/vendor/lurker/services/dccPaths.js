// Copyright (c) 2026 Brad Root
// SPDX-License-Identifier: MPL-2.0
// Adapted for Relay XDCC from Lurker 49a74dace1910329876a80e9330b651f5d711fc1.
import fs from 'fs';
import path from 'path';
import { capUtf8, utf8Bytes } from '../utils/capUtf8.js';
import { FREE_DISK_FLOOR_BYTES } from '../utils/diskSpace.js';
const MAX_FILENAME_BYTES = 255;
const MAX_EXT_BYTES = 16;
const FALLBACK_NAME = 'dcc-download';
export function dccRoot() {
    const raw = (process.env.LURKER_DCC_DIR ?? '').trim();
    return raw === '' ? null : raw;
}
export function dccUserDir(username) {
    const root = dccRoot();
    return root ? path.join(root, sanitizeDccFilename(username)) : null;
}
function splitExt(name) {
    const ext = path.extname(name);
    if (ext === '' || utf8Bytes(ext) > MAX_EXT_BYTES) return {
        base: name,
        ext: ''
    };
    return {
        base: name.slice(0, -ext.length),
        ext
    };
}
function fitName(base, ext, suffix = '') {
    const room = MAX_FILENAME_BYTES - utf8Bytes(suffix) - utf8Bytes(ext);
    const cut = capUtf8(base, room);
    return (cut === base ? base : cut.trimEnd()) + suffix + ext;
}
function withSuffix(name, suffix) {
    const ext = path.extname(name);
    const whole = name.slice(0, name.length - ext.length) + suffix + ext;
    if (utf8Bytes(whole) <= MAX_FILENAME_BYTES) return whole;
    const split = splitExt(name);
    return fitName(split.base, split.ext, suffix);
}
export function sanitizeDccFilename(raw) {
    let name = raw.replace(/\\/g, '/');
    name = name.slice(name.lastIndexOf('/') + 1);
    name = [
        ...name
    ].filter((ch)=>{
        const c = ch.charCodeAt(0);
        return c >= 0x20 && c !== 0x7f;
    }).join('');
    name = name.trim();
    if (utf8Bytes(name) > MAX_FILENAME_BYTES) {
        const { base, ext } = splitExt(name);
        name = fitName(base, ext);
    }
    if (name === '' || name === '.' || name === '..') return FALLBACK_NAME;
    return name;
}
export function resolveDccDestination(username, rawFilename, claimed = ()=>false) {
    const userDir = dccUserDir(username);
    if (!userDir) throw new Error('DCC download directory is not configured (set LURKER_DCC_DIR)');
    fs.mkdirSync(userDir, {
        recursive: true
    });
    const taken = (p)=>fs.existsSync(p) || claimed(p);
    const safeName = sanitizeDccFilename(rawFilename);
    let candidate = path.join(userDir, safeName);
    if (taken(candidate)) {
        let n = 1;
        do {
            candidate = path.join(userDir, withSuffix(safeName, ` (${n})`));
            n += 1;
        }while (taken(candidate))
    }
    const rel = path.relative(userDir, candidate);
    if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
        throw new Error('refusing unsafe DCC destination path');
    }
    return candidate;
}
export function removeDccFilesOf(username, paths) {
    const userDir = dccUserDir(username);
    if (!userDir) return 0;
    const inside = (p)=>{
        const rel = path.relative(userDir, p);
        return rel !== '' && !rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel);
    };
    let removed = 0;
    for (const p of paths){
        if (!inside(p) || !fs.existsSync(p)) continue;
        try {
            fs.rmSync(p, {
                force: true
            });
            removed++;
        } catch (err) {
            console.warn(`[dcc] couldn't remove ${p}:`, err);
        }
    }
    try {
        fs.rmdirSync(userDir);
    } catch  {}
    return removed;
}
export const DCC_FREE_DISK_FLOOR_BYTES = FREE_DISK_FLOOR_BYTES;
export function dccFileBytes(p) {
    if (!p) return null;
    try {
        return fs.lstatSync(p).size;
    } catch  {
        return null;
    }
}

