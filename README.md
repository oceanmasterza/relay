# Relay XDCC — Windows preview 0.1.5

A standalone, content-neutral IRC download manager and API, using Lurker's DCC receiver and protocol parser. Magarr and other applications can queue files and track progress through the API. Content identification, archive inspection, duplicates and library sorting belong to the consuming application.

[Download the Windows installer](https://github.com/oceanmasterza/relay/releases/tag/v0.1.5) · [Report an issue](https://github.com/oceanmasterza/relay/issues)

## Windows

Run `Relay-XDCC-0.1.5-Windows-x64-Setup.exe`, then open **Relay XDCC** from the Start menu. This unsigned preview includes Node; there is no separate Node, Docker, or WSL installation. It runs in the notification area, opens its interface at http://127.0.0.1:8788/, and continues downloading when the browser closes. Right-click its tray icon to exit cleanly. Optional sign-in startup is offered by Setup; this is a user-session background app, not a Windows SCM service.

Data, queue database, API key, logs and default downloads live under `%LOCALAPPDATA%\RelayXDCC\data`. A custom shared download folder can be configured in `download-settings.json` in that data directory, for example `{"directory":"D:\\Relay\\Downloads"}`. Existing jobs retain their original download location. Uninstall preserves this data. The launcher signs the local interface in using a fragment that the page immediately removes. The API key is stored in `api-key.txt`; keep it private.

1. Add a connection: IRC host, port, nickname, channels, and optional SASL credentials. TLS is enabled by default and certificates are checked.
2. Add a download with a bot nickname and pack number. Filename is an optional exact-match constraint.
3. Observe progress, pause/resume, cancel, or retry. Completed files appear under the job's UUID directory, with a SHA-256 recorded in the API.

Connection profiles support your own primary/secondary nicknames, account names and passwords. Edit a connection to change them; a blank password preserves the saved password, and Clear password removes it. Windows encrypts saved passwords for the current Windows user. Installers contain no personal accounts or API keys.

## LAN HTTPS

On the hosting PC, open **LAN access**, enable HTTPS, select the private LAN address and save. Relay generates a local certificate for that IP. Use **Allow through Windows Firewall** to add a rule limited to that interface and local subnet; Windows may require administrator approval. Local integrations can continue using HTTP on 127.0.0.1:8788.

Download the public certificate and trust it on each client device, checking its SHA-256 fingerprint against Relay's local display. Open the displayed HTTPS address (default port 8789) and enter the API key shown in the local LAN section. The certificate is public; the API key grants control of Relay and must stay private. Changing the host address generates a new certificate that devices must trust. LAN configuration changes are allowed only from the hosting PC.

## Implemented

- Persistent SQLite queue; priority ordering; three active jobs at most; one transfer per bot/network.
- IRC registration/channel joining; active DCC download; 4-byte cumulative ACKs, including large-file wrap handling from Lurker.
- DCC RESUME/ACCEPT negotiation against matching filename, size, bot, port, token, and offset.
- Automatic retry up to three attempts with backoff; waiting for bot queue replies; restart recovery.
- Pause/cancel preserve partials. Completed files are size-checked and assigned a SHA-256 hash. Supplied expected SHA-256 hashes are verified. Filename CRC32 checks are opt-in because generic filenames may contain dates that resemble checksums.
- REST API, authenticated server-sent progress events, and a browser interface available locally or through optional LAN HTTPS.
- Queue pages of 20 downloads, status filters and filename/bot/category search. Progress updates preserve existing controls and keyboard focus.
- Editable per-user connection profiles, encrypted Windows credential storage and optional automatic reconnection.

## Preview limits

Active, passive/reverse and TLS DCC transfers are supported. In **DCC transfers**, enable passive mode, set your advertised public IPv4 address and select a TCP listening range (default 50000–50009). Forward that same range from your router to the Relay PC, and use the local Windows Firewall button. Listeners exist only while a requested transfer is waiting; cancelling or pausing releases them. Keep the PC's LAN address stable. A changed public IP requires updating the advertised address. CGNAT or another upstream NAT can prevent incoming transfers.

Secure DCC uses TLS 1.2 or newer. Certificate checking defaults to strict. Some bots require the explicit **Allow unverified DCC certificates** setting: this encrypts the bytes but does not authenticate the sender. IRC and web HTTPS certificate checks remain independent and strict. Anonymous legacy TLS ciphers are not enabled. Passive secure DCC generates a separate Windows-user-protected server certificate automatically. No certificate or account is bundled in the installer.

This preview does not yet include built-in search-engine adapters, announcement rules, completion webhooks, per-client API keys, or a standalone embedded-browser window. The UI uses the default browser; downloads belong to the tray backend. Resume requires a cooperating bot. Plain DCC transfer bytes are not encrypted by IRC TLS. A local Magarr integration has been exercised separately; it is not bundled with Relay.

The regression tests use local synthetic IRC/DCC peers. Live public-bot testing is recorded separately in [validation](docs/VALIDATION.md). Clean-machine Windows installation remains an acceptance check. A tested bot does not establish compatibility with every bot.

## Development

Node 24+ is required. `npm ci --ignore-scripts`, then `npm test` and `npm start`. Set `RELAY_DATA_DIR` and `RELAY_PORT` for an isolated instance. Tests use temporary databases and localhost senders; no public IRC is contacted.

`scripts/build-windows.ps1` builds the launcher and Inno Setup installer. Its NodeDirectory and InnoCompiler parameters identify build-time tools; the resulting app is independent of their original paths. Source provenance and adaptations are in `THIRD-PARTY-NOTICES.md`. Re-running `scripts/extract-lurker.mjs` overwrites vendored source and must be followed by reapplying the documented receiver changes.

See [API documentation](docs/API.md).
