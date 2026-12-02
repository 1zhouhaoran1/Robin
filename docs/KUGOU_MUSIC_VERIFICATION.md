# Issue #9 — Kugou Music account and playlist verification

**GO for the Issue #9 feasibility check.** A Kugou Music app QR login listed all 10 account playlists. The cloud-playlist endpoint returned all 84 tracks from the caller’s playlist `playlist-A` across three data pages. All 84 positions matched a separate full-list read from that endpoint. The legacy endpoint returned the same tracks in a different order. [Sanitized fixture](../server/src/test/resources/fixtures/kugou-issue-9.json)

## Authorization and playlist selection

The verifier used the third-party Node.js reference client KuGouMusicApi 1.6.3 at revision `034bf82c66e1e1414ea49fad51f5ebc7a48fd297`. It requested a challenge with `login_qr_key` and rendered the QR locally. The reference's `login_qr_create` formats the challenge for scanning. The successful run polled `login_qr_check` and observed status 1 (waiting), 2 (scanned), then 4 (authorized). The poll response supplied `data.token` and `data.userid`. The verifier passed them in the wrapper's in-memory cookie object. The account ID in the subsequent successful `user_playlist` response matched the authorized account. Earlier attempts encountered a poll error and a wait timeout. [Pinned client](https://github.com/MakcRe/KuGouMusicApi/tree/034bf82c66e1e1414ea49fad51f5ebc7a48fd297) · [QR polling module](https://github.com/MakcRe/KuGouMusicApi/blob/034bf82c66e1e1414ea49fad51f5ebc7a48fd297/module/login_qr_check.js)

At `pagesize=4`, account request pages 1–3 returned 4, 4, and 2 playlists. Each reported `list_count=10` and `collect_count=1`. All 10 playlist IDs were distinct. Nine creator IDs matched the caller. A size-10 read returned the same 10 IDs in the same order, and its next page explicitly returned `info=null`. The selected playlist’s creator matched the account even though its `is_mine` value was zero. The verifier passed its global collection ID to `playlist_detail`, checked the returned ID, and confirmed a reported count of 84 in both the listing and detail metadata. [Account listing](https://github.com/MakcRe/KuGouMusicApi/blob/034bf82c66e1e1414ea49fad51f5ebc7a48fd297/module/user_playlist.js) · [Playlist detail](https://github.com/MakcRe/KuGouMusicApi/blob/034bf82c66e1e1414ea49fad51f5ebc7a48fd297/module/playlist_detail.js)

## Track pagination and order

The account listing uses `POST /v7/get_all_list` and metadata uses `POST /v3/get_list_info`. The cloud track module sends `POST /v4/get_list_all_file_v3`. The legacy read uses `GET /pubsongs/v2/get_other_list_file_nofilt`.

The account cloud read used `playlist_track_all_new(listid, page, pagesize)`. The wrapper sends the 1-based page and size directly. The zero-based display index is `page - 1`. With 30 requested tracks, the logical starting offset is `(page - 1) * 30`. The legacy module accepts a global collection ID and sends that offset as `begin_idx`. The live legacy responses echoed offsets 0, 30, 60, and 90. [Cloud track module](https://github.com/MakcRe/KuGouMusicApi/blob/034bf82c66e1e1414ea49fad51f5ebc7a48fd297/module/playlist_track_all_new.js) · [Legacy track module](https://github.com/MakcRe/KuGouMusicApi/blob/034bf82c66e1e1414ea49fad51f5ebc7a48fd297/module/playlist_track_all.js)

| Request page (echoed) | Display index | Logical offset | Requested | Received | Reported total | Continuation evidence |
|---:|---:|---:|---:|---:|---:|---|
| 1 | 0 | 0 | 30 | 30 | 84 | 54 positions remained |
| 2 | 1 | 30 | 30 | 30 | 84 | 24 positions remained |
| 3 | 2 | 60 | 30 | 24 | 84 | Accumulated count reached 84 |
| 4 | 3 | 90 | 30 | 0 | 84 | End probe returned `info=null` |

Both endpoints provided an explicit empty end response after the last data page. The cloud endpoint returned null and the legacy endpoint returned an empty song array. Neither exposed a Boolean continuation flag in these responses. The cloud cursor remained nonempty even on the end probe. The fixture derives `moreByCount` from the offset, received count and reported total.

The verifier appended each track position in response order and compared its `mixsongid` with a separate size-84 cloud read. All 84 positions matched, with 84 distinct identities. A size-84 legacy control also matched all 84 legacy positions. Across endpoints, the identity multisets matched but **zero positions matched**. Use a single endpoint consistently for order checks. Agreement with the app’s visible sort and preservation of a live duplicate remain unverified.

## Response mapping

The wrapper exposes the provider JSON under `body`. Only the listed aggregates and fixture-local labels are retained.

| Meaning | Upstream response | Reference wrapper | Sanitized fixture |
|---|---|---|---|
| Account list and counts | `data.info[]`, `data.list_count`, `data.collect_count` | Same fields under `body.data` | `accountPlaylists.pages`, `reported`, `collected` |
| Playlist identity and size | Listing row and detail row contain `global_collection_id`, `listid`, `count` | Detail uses global IDs. Cloud reads take the account-list `listid`. | `selectedPlaylist.label`, `listedCount`, `detailCount` |
| Cloud tracks and total | `data.info[]`, `data.count`, `data.page`, `data.pagesize` | Same fields under `body.data` | `tracks`, `reportedTotal`, `echoedPage`, `pageSize` |
| Track identity and metadata | `mixsongid`, `name`, `singerinfo[].name`, `albuminfo.name` | Members of each `body.data.info[]` row | First-occurrence labels and `metadataCoverage`. Nonempty name fields on 84 tracks, artists on 83, albums on 80. |
| Legacy tracks and offset | `data.songs[]`, `data.begin_idx`, `data.count` | Same fields under `body.data` | `legacyComparison.pages` |

## Partial results, privacy and limitations

For Issue #14, check each echoed page or offset, stable totals, consecutive positions, and the accumulated length. Treat an early empty page, a failed read, a repeated request range, a changing total or an order-control mismatch as a partial result. Keep the verified prefix and surface the discrepancy. Preserve intentional repetitions by assigning the same fixture-local label to each occurrence and retaining every position.

The verifier ran outside Robin on Windows. Requests after sign-in were read-only. Credentials, challenge material, account identifiers and raw responses stayed in memory. The retained evidence contains synthetic labels and aggregate counts. The reference code is MIT-licensed and its README describes research and educational use. This run covers one account, one selected playlist and one client revision. [License](https://github.com/MakcRe/KuGouMusicApi/blob/034bf82c66e1e1414ea49fad51f5ebc7a48fd297/LICENSE) · [Usage disclaimer](https://github.com/MakcRe/KuGouMusicApi/blob/034bf82c66e1e1414ea49fad51f5ebc7a48fd297/README.md)
