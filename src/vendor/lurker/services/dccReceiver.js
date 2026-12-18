// Copyright (c) 2026 Brad Root
// SPDX-License-Identifier: MPL-2.0
// Adapted for Relay XDCC from Lurker 49a74dace1910329876a80e9330b651f5d711fc1.
import fs from 'fs';
import net from 'net';
import { crc32Update } from './dcc.js';
import { dialDccPeer } from './dccTls.js';
export class DccReceiver {
    opts;
    socket = null;
    out = null;
    received;
    crc;
    settled = false;
    constructor(opts){
        this.opts = opts;
        this.received = opts.startOffset ?? 0;
        this.crc = 0;
    }
    get bytesReceived() {
        return this.received;
    }
    start() {
        const { host, port, idleTimeoutMs = 60_000 } = this.opts;
        const provided = this.opts.socket ?? null;
        const dial = provided ? null : dialDccPeer(host, port, this.opts.secure === true, this.opts.tlsPolicy);
        const sock = provided ?? dial.socket;
        this.socket = sock;
        sock.setTimeout(idleTimeoutMs);
        const onConnected = ()=>{
            sock.pause();
            this.opts.onConnected?.(sock);
            const startOffset = this.opts.startOffset ?? 0;
            this.out = startOffset > 0 ? fs.createWriteStream(this.opts.destPath, {
                flags: 'r+',
                start: startOffset
            }) : fs.createWriteStream(this.opts.destPath, {
                flags: 'wx'
            });
            this.out.on('error', (e)=>{ this.writeError = e; this.settle(e); });
            this.out.on('open', ()=>{
                if (!this.settled) sock.resume();
            });
        };
        if (provided) onConnected();
        else sock.on(dial.ready, onConnected);
        sock.on('data', (chunk)=>this.onData(typeof chunk === 'string' ? Buffer.from(chunk) : chunk));
        sock.on('timeout', ()=>this.settle(new Error('DCC transfer timed out')));
        sock.on('error', (e)=>this.settle(e));
        sock.on('close', ()=>{
            if (this.settled) return;
            const complete = this.opts.size > 0 ? this.received >= this.opts.size : this.received > 0;
            this.settle(complete ? null : new Error('connection closed before the transfer completed'));
        });
    }
    cancel() {
        this.settle(new Error('cancelled'));
    }
    onData(chunk) {
        if (this.settled || !this.out || !this.socket) return;
        let data = chunk;
        if (this.opts.size > 0) {
            const remaining = this.opts.size - this.received;
            if (remaining <= 0) return;
            if (data.length > remaining) data = data.subarray(0, remaining);
        }
        this.received += data.length;
        this.crc = crc32Update(this.crc, data);
        if (!this.out.write(data)) {
            this.socket.setTimeout(0);
            this.socket.pause();
            this.out.once('drain', ()=>{
                if (this.settled || !this.socket) return;
                this.socket.setTimeout(this.opts.idleTimeoutMs ?? 60_000);
                this.socket.resume();
            });
        }
        const ack = Buffer.alloc(4);
        ack.writeUInt32BE(this.received % 0x1_0000_0000, 0);
        this.socket.write(ack);
        this.opts.onProgress?.(this.received);
        if (this.opts.size > 0 && this.received >= this.opts.size) this.settle(null);
    }
    settle(err) {
        if (this.settled) return;
        this.settled = true;
        try {
            if (err) this.socket?.destroy();
            else this.socket?.end();
        } catch  {}
        const finish = ()=>{
            err = err || this.writeError;
            if (err) this.opts.onError?.(err, this.received);
            else this.opts.onDone?.(this.received, this.crc);
        };
        if (this.out) {
            // Relay: Windows requires the handle closed before hashing/renaming
            // or starting a retry. Report late write errors before completion.
            if (this.out.closed) finish();
            else {
                this.out.once('close', finish);
                if (err) this.out.destroy();
                else this.out.end();
            }
        } else {
            finish();
        }
    }
}

