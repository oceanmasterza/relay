// Copyright (c) 2026 Brad Root
// SPDX-License-Identifier: MPL-2.0
// Relay adaptation: certificate policy applies only to DCC, never IRC or HTTPS.
import net from 'node:net';
import tls from 'node:tls';
export function dialDccPeer(host, port, secure, tlsPolicy='strict') {
  if (secure) return {socket:tls.connect({host,port,minVersion:'TLSv1.2',rejectUnauthorized:tlsPolicy!=='encrypted'}),ready:'secureConnect'};
  return {socket:net.connect({host,port}), ready:'connect'};
}
