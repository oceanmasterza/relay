# Third-party notices

Relay XDCC includes adapted source from **Lurker**, copyright (c) 2026 Brad Root, under Mozilla Public License 2.0.

Upstream: https://github.com/amiantos/lurker

Pinned source: `49a74dace1910329876a80e9330b651f5d711fc1`.

Vendored modules under `src/vendor/lurker` correspond to `server/services/dccReceiver.ts`, `dcc.ts`, `dccPaths.ts`, and `server/utils/ipGuard.ts`, `capUtf8.ts`, `diskSpace.ts`. They were transformed from TypeScript to JavaScript. The receiver is modified to wait for the file handle to close on Windows before reporting completion/failure, propagate late write errors and report negotiated transport details. `dccTls.js` is a Relay adapter for plain/TLS connections with an explicit DCC-only certificate policy. Passive listener allocation, TLS certificate persistence, the application queue, API, interface, and Windows launcher are Relay code. Lurker's full chat backend is not bundled.

MPL-2.0 is included in LICENSE and licenses/Lurker-MPL-2.0.txt. Modified covered source is shipped with the application under src/vendor/lurker.

The application also includes irc-framework 4.14.0 and its dependencies. Their package license files are retained in node_modules. The Windows distribution includes Node.js; its complete license and bundled dependency notices are in licenses/Node-LICENSE.txt.
