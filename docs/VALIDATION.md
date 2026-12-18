# Validation — Relay XDCC 0.1.1

## Current publication: 0.1.5 — 18 December 2026

All 67 automated tests passed on Windows before publication. This includes active, passive and secure transfers, resume, queue serialization, credentials, LAN HTTPS and API checks. Version 0.1.5 adds the Relay icon and per-job download-root preservation for shared folders. The historical live-transfer observations below remain separate from this regression run. Private local evidence and downloaded files are not published in the repository. Clean-machine installer acceptance and code signing remain outstanding.

Windows host, 16 December 2026. Source regression suite: **41 passed, 0 failed** (`output/tests-hardening-final.log`).

## Public bot evidence

The installed Windows app downloaded `Sintel_(2010).mkv` from `[EWG]Solos`, pack 3551, on `irc.rizon.net:6697` with verified IRC TLS and channel `#ELITEWAREZ`.

- Actual completed size: **576,700,012 bytes**.
- SHA-256: `1c91a1bfc94054108a979bc043f133b2f3fec81a4ecb5e0c853c69c1c5de4329`.
- Intermediate byte counts, speed and ETA were sampled through the authenticated HTTP API.
- Evidence: `output/live/baseline-1797443796180.json`.
- Public listing: https://www.xdcc.eu/search.php?searchkey=sintel ; actual filename and size confirmed with the bot's XDCC INFO response.

Live pause retained **6,690,840 bytes**, survived the installed-app upgrade/restart, and resumed after the real bot accepted that exact offset. Both the resumed file and the next queued file completed with the baseline hash (`output/live/recover-1797444421446.json`).

A fresh, fully automatic run on installed 0.1.1 then queued two more downloads, paused the first, ran the second, and resumed the first at **6,253,788 bytes**. Both completed without manual recovery. The API recorded the matching ACCEPT time and offset (`output/live/resume-queue-1797444501973.json`). Queue samples showed no simultaneous same-bot transfers, and the paused job waited behind the active job.

**Five completed files, each 576,700,012 bytes, all independently rehashed from disk to the same SHA-256.** `scripts/verify-live-evidence.mjs` asserts completion, intermediate progress, serialization and resume evidence; receipt: `output/live/verified-summary.json`. Matching repeat hashes establish consistent downloaded bytes, not independent publisher authenticity.

The installed 0.1.1 interface was checked in Chrome: live progress showed 460.4/550.0 MiB, 29.2 MiB/s and 4 seconds remaining. Installed source/runtime/UI hashes matched the build; installed launcher smoke exited 0. Installer receipt: `output/installed-validation.json`. Initial failed tests remain in the queue and evidence directory for diagnosis.

## Fixes found through validation

Explicit channel refusal and SASL errors replace generic timeouts; certificate errors survive transport closure; failed offers send bot cancellation commands; negative queue replies do not create twelve-hour waits; resume ACCEPT offsets and times are persisted; RFC IRC nickname matching serializes equivalent bot names; a separate SQLite process lock prevents two backends from changing one data directory; input types are checked strictly. Original failed-run evidence is retained.

## Regression matrix

| Area | Evidence covered |
|---|---|
| Transfers | Actual local TCP DCC, exact contents, SHA-256, short-close automatic retry, progress and completed-file API |
| Resume | Matched RESUME/ACCEPT, wrong offset rejection, pause, graceful shutdown, forced process termination, SQLite/WAL recovery |
| Queue | Per-bot serialization, priority ordering, remote queue delay, negative queue notices, duplicate backend prevention |
| IRC | SASL success/failure; missing bot; invalid pack; channel refusal codes 403/405/471/473/474/475/476/477/489 |
| TLS | Verified public TLS connection and transfer; untrusted test certificate rejected |
| Settings | Priority 0/100, explicit/omitted filename, category, maximum size, SHA-256 case normalization, CRC opt-in, invalid types/ranges |
| File integrity | Hash mismatch and partial preservation, date-like filename without implicit CRC, Windows filename normalization |
| API | Bearer authentication, origin rejection, idempotency/conflicts, SSE snapshot/completion |
| Unsupported modes | Passive and secure DCC rejected explicitly before data connection |

Tests use isolated local synthetic servers. The certificate in `test/certs` is public test-only material. Public network scripts are separate and are not run by `npm test`.

This historical matrix describes 0.1.1. Passive/reverse and secure DCC were added in 0.1.4, documented below. Files over 4 GiB on a live bot, full-disk behavior, reboot/clean-VM acceptance and installer signing remain unverified or unsupported.

## 0.1.2 validation — 2026-12-17

All 51 regression tests passed (`output/relay-0.1.2-final-tests.log`), including real local TCP transfers, queue/restart recovery, matching DCC resume, editable credentials, Windows DPAPI storage, local HTTPS certificate generation and validation, API authentication, Host/Origin rejection, remote LAN-setting denial, persisted LAN restart and independent localhost operation.

A separate local Magarr adapter exercised live magazine transfers, progress, completed-file retrieval and copy imports. Its live resume evidence records a matching DCC ACCEPT at 8,091,996 bytes and a completed 59,904,000-byte archive (`output/live/live-resume-proof.json`). The trial produced 102 magazine import records; an audit found 93 distinct document hashes and mislabeled archive contents. Those are content-quality findings for Magarr, not Relay transfer failures. They are not proof of 102 distinct correctly identified issues. Relay remains content-neutral and preserves downloaded originals.

Per-user credentials and LAN certificates are generated or supplied at runtime, never bundled in the installer. Rendered browser acceptance and a connection from a separate LAN device remain separate checks; local HTTPS tests alone do not establish those results.

## 0.1.3 GUI fixes and LAN acceptance — 2026-12-17

Desktop Computer Use was restored in a retained Chrome window in the user's existing profile. The unpaginated 145-job view repeatedly caused the desktop helper to fail accessibility capture after login. Limiting the rendered queue to 20 jobs per page restored capture and interaction; page navigation was exercised against the installed 145-job queue. Status filters and filename/bot/category search retain access to all jobs.

Progress updates previously recreated every job and network control. A Resume control disappeared between observation and click during testing. The GUI now retains rows and action buttons across progress updates, and refreshes network selectors only when connection data changes. The automated GUI regression verifies that a focused Pause button remains attached and focused through multiple real-transfer progress polls.

Using Chrome and the same trusted LAN certificate, an isolated test instance at port 18889 exercised GUI credential creation, authentication, blank-password preservation, encrypted persistence, explicit password removal and a visible SASL failure for a deliberately incorrect password. Two GUI-submitted 2 MiB transfers serialized through the same bot. Pause retained 950,272 bytes; GUI Resume negotiated that exact offset. Restart recovery resumed the other job at 311,296 bytes. Both completed files independently matched the fixture's SHA-256. No production credentials or download records were altered by the test instance.

All 51 backend regression tests passed (`output/relay-gui-final-tests.log`). The real-browser GUI regression passed pagination/filter/search/empty states, stable focused controls during progress, submission/pause/resume/exact transferred bytes, 390-pixel layout and no JavaScript exceptions (`output/gui-regression.json`). Controlled transfers use an isolated loopback fixture; the production private-address DCC guard remains enabled. The browser accessed the host's LAN IP on the hosting computer, so this is not a second-device connectivity test. Earlier real public-bot evidence remains separately recorded above.

## 0.1.4 passive and secure DCC — 2026-12-17

Implemented passive SEND/SSEND listeners, advertised IPv4 and bounded port range settings, TLS certificate policies and separate Windows-protected passive TLS server credentials. Tokens and offsets are checked for resume; listeners close on completion, cancellation and timeout. Active DCC private-address blocking and independent IRC/HTTPS certificate checks remain enabled.

Local TCP tests cover passive, active TLS and passive TLS completion, progress, pause/resume, interrupted transfer retry, restart recovery and same-bot serialization. Additional cases verify strict certificate rejection, wrong resume position/token, invalid settings, active-edit rejection, occupied ports, pending-listener cancellation and bounded timeout. The final aggregate suite passed **66 tests, zero failures** (`output/dcc-final-all-tests.log`).

The browser regression saves DCC settings, reloads them, queues an actual passive TLS transfer, pauses/resumes it and checks exact source bytes, focused controls, pagination and mobile layout (`output/dcc-gui-regression.log`). Visible Chrome on the LAN HTTPS origin displayed version 0.1.4, the configured settings, live progress and all four public transfers completed.

With the user's MikroTik forwarding TCP 50000–50009 to the Relay host and the runtime-specific Windows firewall rule enabled, an external TCP probe reached port 50009 (`output/live/dcc-inbound-check.json`). The installed application then completed all four previously unsupported SceneP2P requests:

| Bot / pack | Bytes | Matching DCC ACCEPT offset |
|---|---:|---:|
| TS-ARCHIVE\|BE\|P\|03698 / 288 | 61,081,600 | 149,792 |
| TS-ARCHIVE\|ID\|P\|65445 / 114 | 97,484,800 | 214,620 |
| TS-HD\|FR\|P\|66694 / 337 | 63,426,560 | 99,420 |
| TS-HD\|US\|P\|FIBER / 1622 | 61,081,600 | 214,620 |

Evidence: `output/live/dcc-modes-1797523293356.json`. Every completed file was independently rehashed and matched Relay's recorded hash and offered size. The two BBC archive copies matched SHA-256 `619715c92f18a4551344509d30fe0372021a3cb2937432f0f300ff3a084c110a` despite different peers and pause offsets. This establishes consistent transferred bytes, not publisher authenticity or magazine identity. Content checking and sorting remain in Magarr. Initial attempts timed out while forwarding was being configured; subsequent attempts completed.

All four public bots offered **passive plain** DCC. Secure DCC is proven with controlled real TLS peers, including combined passive TLS, not with these public bots. Anonymous legacy TLS ciphers are deliberately unsupported. The public IPv4 and LAN reservation must remain current for passive connections.

A separate installed-runtime test used actual Windows certificate generation and encrypted persistence (no injected test certificate for Relay). It completed a 524,288-byte passive TLS 1.3 transfer, paused at 122,880 bytes, restarted the backend, reused the generated certificate and resumed to exact fixture bytes. Evidence: `output/installed-dcc-validation.json`. Production credentials and queue were not used by that isolated test.
