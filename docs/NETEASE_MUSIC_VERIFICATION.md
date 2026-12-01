# Issue #9 — NetEase Cloud Music account and playlist verification

**GO for the Wave 1 feasibility check.** An authorized NetEase Cloud Music app login listed 26 account playlists and read all 1,112 entries from a self-created playlist. The reference client was `@neteasecloudmusicapienhanced/api` 4.41.1 at the release revision `2db6684`. [Issue #9](https://github.com/LING71671/Robin/issues/9) · [Reference release](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced/tree/2db6684453297ee86dec0492842f2320b08182d9)

| Live check | Observed result |
|---|---|
| Account sign-in | The app confirmed the QR login. Polling returned `803` and an authenticated request returned matching account and profile IDs. |
| Account playlists | The request used `limit=30` and `offset=0`. It returned 26 distinct playlists with `more=false`, including 12 created by the account and 14 collected from other users. |
| Long playlist | The account list and playlist detail each reported 1,112 tracks. The detail response contained an ordered manifest of 1,112 track IDs. |
| Track pagination | Twelve reads at offsets 0 through 1,100 returned eleven pages of 100 tracks and a final page of 12. Each page matched its expected slice of the manifest in count and order. |
| Completeness | The 1,112 returned positions matched the manifest. A fresh detail read confirmed the same manifest after pagination. All returned records had a usable title, at least one artist name, an album name, and a duration. |

## Adapter notes for #14

- List account playlists with `user_playlist`. Use `playlist[]` for the records and `more` for continuation. Advance `offset` by the requested `limit` and check for repeated playlist IDs. The live account fit in one list page, so continuation across multiple account pages remains unverified. [Account playlist module](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced/blob/2db6684453297ee86dec0492842f2320b08182d9/module/user_playlist.js)
- Use `playlist.trackCount` and the ordered `playlist.trackIds[].id` manifest to check completeness. The reference client's `playlist_track_all` fetches playlist detail on each call, slices the manifest by `offset` and `limit`, and resolves that slice through song detail. Compare each returned `songs[].id` with the corresponding manifest position. The selected playlist had 1,112 distinct IDs, so a repeated ID across a live page boundary remains unverified. [Playlist detail module](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced/blob/2db6684453297ee86dec0492842f2320b08182d9/module/playlist_detail.js) · [Track pagination module](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced/blob/2db6684453297ee86dec0492842f2320b08182d9/module/playlist_track_all.js)
- Map `songs[].name` to title, `ar[].name` to artist names, `al.name` to album, and `dt` to duration in milliseconds.

The verifier ran on loopback outside Robin. It held the sign-in credential in memory and made read-only account and playlist requests after authorization. The retained fixture uses local labels in place of provider track IDs and records counts, offsets, and control checks. The verification introduced no Robin runtime dependency. [Sanitized fixture](../server/src/test/resources/fixtures/netease-issue-9.json)
