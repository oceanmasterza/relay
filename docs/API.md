# Relay HTTP API v1

Default base URL: `http://127.0.0.1:8788/api/v1`. Every API endpoint requires `Authorization: Bearer <key>` from `%LOCALAPPDATA%\RelayXDCC\data\api-key.txt`. HTTP binds only to localhost; optional HTTPS binds to a selected private LAN address. Responses are JSON except the events stream, certificate and completed-file download. Errors are `{ "error": "message" }` with HTTP 400/401/403/404/409 as appropriate. Do not send credentials in URLs.

| Method | Path | Purpose |
|---|---|---|
| GET | `/status` | Version, paths, networks, jobs, recent activity |
| GET / POST | `/networks` | List or create IRC connections; passwords never returned |
| POST | `/networks/{id}/connect` | Connect, authenticate and join configured channels without downloading |
| PUT | `/networks/{id}` | Edit connection fields; omitted fields and blank passwords preserve saved values |
| GET | `/lan` | LAN settings, available addresses and public certificate fingerprint |
| PUT | `/lan/settings` | `{enabled,host,port}`; loopback callers only |
| GET | `/lan/certificate` | Public DER certificate for client trust |
| POST | `/lan/firewall` | Configure a Windows local-subnet firewall rule; loopback callers only, may prompt for administrator approval |
| GET / POST | `/jobs` | List or queue downloads |
| GET / PUT | `/dcc` | Read or edit DCC transport settings; no queued/active jobs during edits |
| POST | `/dcc/firewall` | Configure Windows TCP port range for this runtime; loopback only |
| GET | `/jobs/{id}` | Job state and progress |
| POST | `/jobs/{id}/pause` | Stop current transfer, retain partial |
| POST | `/jobs/{id}/resume` | Requeue paused/failed/cancelled job |
| POST | `/jobs/{id}/retry` | Alias of resume |
| POST | `/jobs/{id}/cancel` | Cancel without deleting partial |
| GET | `/jobs/{id}/file` | Download a completed file |
| GET | `/events` | SSE: initial `snapshot` (jobs array), then `job` events |
| POST | `/shutdown` | Graceful backend shutdown, active jobs recover on restart |

Network creation body:

```json
{"name":"My network","host":"irc.example.org","port":6697,"tls":true,"nick":"RelayReader","secondaryNick":"RelayReader2","autoConnect":true,"channels":["#files"],"username":"my-account","password":"optional-sasl-password"}
```

Job creation body (202 response contains the job):

```json
{"networkId":"network UUID","bot":"ArchiveBot","pack":42,"category":"magazines","priority":10,"filename":"optional-exact-name.pdf","maxBytes":1073741824}
```

Optional `sha256` is a 64-character hex digest to check after completion. Optional `verifyFilenameCrc: true` checks a recognized filename CRC32; it defaults to false because dates such as `[20261216]` also resemble CRC values. Omit `filename` for generic file downloads. `maxBytes` defaults to 20 GiB, with an absolute 1 TiB ceiling. A 128 MiB disk reserve is enforced. `priority` is 0–100 and applies to waiting jobs. Categories do not change transfer handling or create filesystem paths.

Supply `Idempotency-Key: your-request-id` on POST /jobs. Reusing a key with the same normalized request returns the existing job; changing the request returns 409. Persist the returned UUID to correlate progress.

States: `queued`, `connecting`, `requested`, `waiting` (remote bot queue), `resuming`, `downloading`, `verifying`, `completed`, `paused`, `cancelled`, `failed`. A queued retry includes `nextAttemptAt` (Unix milliseconds) and the last `error`. `bytes`, `size`, `speed` (bytes/second), and `eta` (seconds or null) describe progress. A completed job adds `path`, `sha256`, and `completedAt`. Treat only `completed` as ready for import. The original staged download is retained; no external application's library is modified.

SSE is a live view, not a durable message bus. On reconnect, use its snapshot or GET /jobs to reconcile state. Use fetch/HTTP streaming with the Authorization header, not browser EventSource URLs with credentials.

Resume audit fields: `resumeRequestedOffset` records the byte offset requested from the bot; `lastResumeOffset`, `resumeCount`, and `resumeAcceptedAt` are written only after a matching DCC ACCEPT. These persist across restarts. An offset alone is not a completed-file integrity check; use `completed` and `sha256`.

Connection failures include IRC channel refusal codes, authentication failures, missing bots and TLS certificate errors. Permanent refusals do not consume repeated automatic retries. A three-second gap between jobs for the same bot allows cancellation replies to drain. Negative queue replies never extend the remote-queue deadline. Only one backend may use a data directory at a time; its OS-backed lock is released on exit or process termination.

`secondaryNick` is optional and is tried once if the primary nick is already in use. SASL continues using `username`, the registered account name. `autoConnect` defaults to false; when enabled it also works after restarting Relay and retries transient connection failures with a one-minute delay. Permanent authentication failures require correction or an explicit connection attempt.

Connection editing accepts the creation fields plus `clearPassword: true` to remove a saved password. Pause outstanding downloads before changing connection fields; otherwise the API returns 409. Toggling `autoConnect` remains available during transfers. Passwords require IRC TLS for non-local hosts and are encrypted with Windows user DPAPI at rest; API responses expose only `hasPassword`.

HTTPS clients must trust the exported local certificate and use the configured IP and port in their URL. Relay enforces Host and browser Origin checks. LAN settings and firewall changes remain local-only even with a valid API key. HTTPS uses the same queue and authentication as the localhost API.

On-demand preparation notices use a bounded ten-minute deadline. A known late offer matching a recently failed, paused or cancelled request from the same bot is ignored without opening its data connection; the current exact-filename requirement remains in force. `ignoredLateOffers` records these occurrences.

DCC settings accept partial updates: `passiveEnabled` (default false), `bindAddress` (IPv4, default `0.0.0.0`), `publicAddress` (advertised public IPv4), `portStart` / `portEnd` (default 50000 / 50009, maximum 100 ports), `connectionTimeout` (5–300 seconds, default 60), `secureEnabled` (default true), and `tlsPolicy` (`strict` or `encrypted`, default strict). The encrypted policy accepts unverified DCC certificates; it never changes IRC/HTTPS verification. Passive ports must be forwarded unchanged to the host. Passive SEND/SSEND replies echo the token, and RESUME/ACCEPT must match filename, original port, token and exact offset. Completed-file handling is unchanged for every transport.

Jobs expose `dccMode`, `dccOffer`, `dccListenPort` for passive transfers, `dccPeerAddress`, and negotiated `dccTlsProtocol`, `dccPeerFingerprint` and `dccPeerVerified` when available. A passive TLS server does not require client certificates; `dccPeerVerified` is false in that case. `waiting` can also mean waiting for the bot's incoming connection, described by `remoteStatus`.
