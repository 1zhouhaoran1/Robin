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
