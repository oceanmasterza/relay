// Copyright (c) 2026 Brad Root
// SPDX-License-Identifier: MPL-2.0
// Adapted for Relay XDCC from Lurker 49a74dace1910329876a80e9330b651f5d711fc1.
import fs from 'fs';
export const FREE_DISK_FLOOR_BYTES = 1024 * 1024 * 1024;
export function hasFreeSpaceFor(dir, bytes, marginBytes = FREE_DISK_FLOOR_BYTES) {
    try {
        const st = fs.statfsSync(dir);
        return st.bavail * st.bsize >= bytes + marginBytes;
    } catch  {
        return true;
    }
}

