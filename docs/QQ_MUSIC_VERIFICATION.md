# Issue #9 — QQ Music account and playlist verification

**GO for the Wave 1 feasibility check with QQMusicApi.** An authorized QQ Music app login listed the account’s playlists and read all 58 entries from a selected, self-created playlist. The comparison below covers the third-party Python client at commit `76c79f1`. [Issue #9](https://github.com/LING71671/Robin/issues/9) · [Client revision](https://github.com/L-1124/QQMusicApi/tree/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0)

| Live check | Observed result |
|---|---|
| Account login | The mobile QR flow reached scanner-ready, confirmation, and completion. The resulting in-memory credential passed the client’s validity check and was used for the reads below. |
| Created playlists | One response reported 9 and returned 9 distinct playlists with `finished=true`, including `playlist-A`. Unfinished created-list responses remain unverified. The wrapper exposes no paging argument for this call. |
| Collected playlists | Page 1 reported 0 and returned 0, with `hasmore=0`, no failed IDs, and the hidden flag clear. Nonempty, multi-page collected lists remain untested. |
| Track pagination | Requested pages 1–6 with 10 tracks per page. Received 10, 10, 10, 10, 10, and 8 tracks. Each response identified the selected playlist, reported 58 total, and advertised continuation only on pages 1–5. |
| Completeness and order | All 58 returned entries had track identifiers. No page repeated. A separate read requesting 58 entries at once returned the same 58 track identity pairs (ID and type) in the same positions. The reference for order was the provider’s single response. |

The live playlist contained 58 distinct track identity pairs. A separate synthetic check passed the same page-assembly routine a repeated track spanning positions 10 and 11. Both occurrences survived in the 12-entry output. The fixture contains counts and fixture-local labels. [Sanitized fixture](../server/src/test/resources/fixtures/qqmusic-issue-9.json)

## Request pages and response fields

QQMusicApi’s `get_detail` takes a 1-based request page. The fixture records request pages 1–6, which correspond to display indices 0–5. The wrapper computes `song_begin = (page - 1) * num`. With `num=10`, the six offsets are 0, 10, 20, 30, 40, 50. Calling `page=0` would produce `song_begin=-10`. [Pinned request implementation](https://github.com/L-1124/QQMusicApi/blob/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0/qqmusic_api/modules/songlist.py#L36-L75)

These field names apply to the QQMusicApi playlist-detail read. The fixture uses a Boolean continuation flag and replaces each track with a fixture-local label. [Pinned response model](https://github.com/L-1124/QQMusicApi/blob/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0/qqmusic_api/models/songlist.py#L54-L58)

| Meaning | Upstream response | QQMusicApi wrapper | Sanitized fixture |
|---|---|---|---|
| Reported track count | `total_song_num` | `total` | `total` |
| More tracks available | `hasmore` | `hasmore` | `hasMore` |
| Tracks on this page, in order | `songlist` | `songs` | `tracks` |

## Completeness checks for #14

For each successful page, check that its request number and offset follow the previous page, the reported total stays stable, and the returned entries cover the expected positions. Append entries in page and track order, retaining every occurrence. A track repeated across a boundary is valid. A page or offset processed twice leaves the read unverified.

The pinned wrapper defaults a missing `hasmore` to `0`. Preserve whether the field was present when decoding the provider response. Continue when an explicit `hasmore` indicates more pages. Accept the read as complete only when the final response explicitly returns `hasmore=0`, every expected page is accounted for, and the accumulated entry count equals the reported total. Surface a partial-result warning for a failed, missing, repeated, or inconsistent page, including a missing continuation flag, a flag inconsistent with the remaining count, a changed total, or a count mismatch. Include the affected page and the received and expected counts when available. These are checks for the downstream import flow. [Issue #14](https://github.com/LING71671/Robin/issues/14)

## Verification environment

The verifier ran outside Robin with an in-memory session. A local window displayed the QR challenge. The only account operations after authorization were playlist reads. The two review files contain no raw responses or account identifiers. This run used no Skills API key and introduced no production dependency. QQMusicApi is a third-party implementation. Its README identifies GPL-3.0-or-later and describes the project as feasibility research. The decision covers this recorded test. [Login guide](https://github.com/L-1124/QQMusicApi/blob/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0/docs/tutorial/login.md) · [Usage and license](https://github.com/L-1124/QQMusicApi/blob/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0/README.md)

## Kotlin adapter verification for #37

`QqMusicProvider` registers `qq-music` through Robin's shared provider registry. `QqMusicHttp` sends the six operations required for APP QR sign-in and playlist reads as unsigned CGI JSON requests. The reference for the wire fields is QQMusicApi revision `76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0` (GPL-3.0-or-later). The Kotlin adapter uses independently written protocol code, Netty for MQTT 5.0 over TLS WebSockets, and ZXing to extract the original QR payload from the PNG. [Pinned source](https://github.com/L-1124/QQMusicApi/tree/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0)

`CreateQRCode` returns the image and challenge ID. `QqMusicMqtt` connects to `wss://mu.y.qq.com:443/ws/handshake` with the APP QR properties and subscribes to the challenge's topic. QQ requires Authentication Method `pass` in CONNECT. Its node can return a successful CONNACK without echoing the method. The adapter checks the connection and subscription reason codes before exposing the QR challenge. The service reuses that subscription across status polls. Scan, cancellation, timeout and login errors update the shared session state. A cookies event supplies the account ID and one-use key for `Login`. Robin validates the returned credential with `GetLoginUserInfo` before saving it. On Windows the shared store encrypts it with DPAPI under `qq-music`, and a later service process validates it again before restoring the session. The local API returns session data and the QR content. Login cookies and keys stay in the service.

Challenge cancellation, replacement, expiry, success, rejection, failure and credential clearing detach the subscription. Connection shutdown happens outside the shared session lock. A challenge deadline releases the transport even if the client stops polling. An authorization that finishes after the session was invalidated cannot save a credential.

`QqOpenPlaylists` retains the draft's account membership and repeated-page checks. It lists created playlists with `GetPlaylistByUin` and collected playlists with `CgiGetPlaylistFavInfo`. The created reply must report completion, and collected pages must agree on the total and continuation. Playlist IDs encode the playlist and directory IDs. Track IDs encode the song ID and type. `CgiGetDiss` starts with page 1 and offset 0. Each page must match the selected playlist and report a stable total, an explicit continuation flag and the expected number of tracks. The first read requests 10 tracks at a time. The verification pass requests nine and compares the full ordered identity sequence. A short final page that replays the start of an earlier page must be confirmed at the new boundaries. Legitimate repeated entries survive in their original positions. Failed reads return the confirmed prefix or the original snapshot, as applicable, with a warning from the existing API contract.

### Automated checks

All five original draft tests passed before integration. The initial Windows server suite passed 118 tests, including the sanitized 58-track fixture, the short final-page replay regression, real local Spring MVC requests, and DPAPI restoration with a synthetic credential. The CLI type check passed, and Bun reported 84 passing tests, one skipped test and zero failures. The end-to-end suite exercised both provider logout commands through the packaged service. With the MQTT compatibility fix, the Windows server suite passed 120 tests. The loopback broker checks the outgoing `pass` method and sends a successful CONNACK without echoing it. Additional tests reject a refused connection and a conflicting method.

### Packaged transport check

The original HiveMQ-based build resolved Netty `4.2.20.Final`, including the HTTP codec brought in by HiveMQ's WebSocket module. A standalone JDK 21 process loaded the production MQTT transport and Netty WebSocket classes directly from the executable JAR's `BOOT-INF` contents. A loopback TLS WebSocket broker accepted MQTT 5.0 CONNECT and SUBSCRIBE. The test held the application callback with a latch while the broker sent another cookies event and DISCONNECT. The transport delivered publications before the disconnect notification on the same event-loop thread, kept the first authorization event, and released the publish stream. A second connection verified explicit challenge cancellation closed the broker socket. The standalone process exited normally.

### Live QQ Music status

The local Kotlin build with the Netty transport completed an authorized Windows run against QQ Music. The app scan advanced the session to `waiting-for-confirmation` and then `authorized`. After the service exited, a fresh process opened the same isolated data directory and returned `authorized` without a QR challenge.

Robin listed nine account playlists. The selected multi-page playlist returned 12 of 12 entries with `complete=true` and no warning. The account holder compared all 12 positions with the QQ Music app and confirmed that the count and order matched. After logout, a third service process returned `waiting-for-scan` with a fresh QR challenge. The verifier cancelled that challenge and the process exited normally.

The 58-track observation above belongs to the historical Python run. Nonempty multi-page collections remain unverified against QQ Music.

### Live verification on Windows

Use a terminal with JDK 21, pnpm, Bun and the CLI dependencies installed. [Development setup](../README.md#build-from-source)

1. Open an interactive PowerShell terminal in the Robin checkout and build the service with `.\gradlew.bat :server:build`. Set `$env:ROBIN_DATA_DIR` to a fresh local directory for the test if you want to keep the test account separate from existing Robin credentials.
2. From `cli`, run `pnpm start qq-music playlists`. Scan the terminal QR code with the QQ Music app and confirm on the phone. A successful playlist response demonstrates that Robin reached authorization, validated the account and saved the credential. If the QR expires, rerun the command for a fresh challenge.
3. After the command exits, run `pnpm start qq-music playlists` again in the same PowerShell session. Each invocation starts a fresh Kotlin process. Verify that the playlists load without a new QR prompt. Record the observed count and keep account identifiers and playlist names private.
4. Copy a playlist ID from that response and run `pnpm start qq-music tracks '<playlist-id>'`. Choose a playlist with more than 10 entries. Check that `complete` is true, `warning` is null, and the item count equals `total` and the count in the app. Compare the ordered titles and any repeated entries against the app.
5. Run `pnpm start qq-music logout`, then `pnpm start qq-music playlists` again. Verify that the QR prompt returns. Press Ctrl+C to cancel the fresh challenge. Record only counts, state transitions and sanitized evidence.
