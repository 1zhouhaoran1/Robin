# Issue #9 — QQ Music account and playlist verification

**GO for the Wave 1 feasibility check with QQMusicApi.** An authorized QQ Music app login listed the account’s playlists and read all 58 entries from a selected, self-created playlist. The comparison below covers the third-party Python client at commit `76c79f1`. [Issue #9](https://github.com/LING71671/Robin/issues/9) · [Client revision](https://github.com/L-1124/QQMusicApi/tree/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0)

| Live check | Observed result |
|---|---|
| Account login | The mobile QR flow reached scanner-ready, confirmation, and completion. The resulting in-memory credential passed the client’s validity check and was used for the reads below. |
| Created playlists | One response reported 9 and returned 9 distinct playlists with `finished=true`. The selected playlist was present. The wrapper exposes no paging argument for an unfinished created-list response. |
| Collected playlists | Page 1 reported 0 and returned 0, with `hasmore=0`, no failed IDs, and the hidden flag clear. Nonempty, multi-page collected lists remain untested. |
| Track pagination | Requested pages 1–6 with 10 tracks per page. Received 10, 10, 10, 10, 10, and 8 tracks. Each response identified the selected playlist, reported 58 total, and advertised continuation only on pages 1–5. |
| Completeness and order | All 58 returned entries had track identifiers. No page repeated. A separate read requesting 58 entries at once returned the same 58 track identity pairs (ID and type) in the same positions. The reference for order was the provider’s single response. |

The live playlist contained 58 distinct track identity pairs. A separate synthetic check passed the same page-assembly routine a repeated track spanning positions 10 and 11. Both occurrences survived in the 12-entry output. The fixture contains counts and fixture-local labels. [Sanitized fixture](../server/src/test/resources/fixtures/qqmusic-issue-9.json)

The verifier ran outside Robin with an in-memory session. A local window displayed the QR challenge. The only account operations after authorization were playlist reads. The two review files contain no raw responses or account identifiers. This run used no Skills API key and introduced no production dependency. QQMusicApi is a third-party implementation. Its README identifies GPL-3.0-or-later and describes the project as feasibility research. The decision covers this recorded test. [Login guide](https://github.com/L-1124/QQMusicApi/blob/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0/docs/tutorial/login.md) · [Usage and license](https://github.com/L-1124/QQMusicApi/blob/76c79f1438cc8d87b4d42d2bafcdef9fd8c50ec0/README.md)
