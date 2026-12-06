# Robin V0.1 API

The local API supports track and playlist management, listening history, and music platform sign-in. Saved tracks, playlists, listening events, and reusable platform credentials live on the user's device. [OpenAPI contract](../openapi/robin-v1.yaml)

The CLI starts the Kotlin service on `127.0.0.1` and uses the port assigned at launch. Send the local launch token as `Authorization: Bearer <local-token>` with each request.

## Add a track

```http
POST /api/v1/tracks
Authorization: Bearer <local-token>
Content-Type: application/json
```

Provide a title and artist. Each field must contain a non-whitespace character and have at most 200 characters. The service trims surrounding whitespace before saving.

```json
{
  "title": "Midnight Walk",
  "artist": "North Harbor"
}
```

The service returns `201 Created` with the saved track. It generates the ID and UTC timestamp, and sets the track's favorite state to `false`.

```json
{
  "id": "b99e8df1-3ba3-4b36-9876-09ae09a36410",
  "title": "Midnight Walk",
  "artist": "North Harbor",
  "favorite": false,
  "createdAt": "2026-12-01T10:15:00Z"
}
```

If a creation request times out, refresh the track list before retrying. Each successful creation adds a track with a new ID.

## List saved tracks

```http
GET /api/v1/tracks?limit=50&offset=0
Authorization: Bearer <local-token>
```

| Parameter | Default | Meaning |
| --- | --- | --- |
| `limit` | 50 | Maximum number of tracks to return, from 1 to 100. |
| `offset` | 0 | Number of tracks to skip. |
| `q` | none | Search text matched against title and artist, case-insensitively, as a substring. Runs of whitespace, including full-width and nonbreaking spaces, count as one space on both sides. At most 200 characters and at least one non-whitespace character. |

The service returns `200 OK`, with newest tracks first. For tracks with the same timestamp, it sorts by descending ID. The `total` is the number of tracks in the library before paging. With `q`, only matching tracks are returned and `total` counts the matches.

```json
{
  "items": [
    {
      "id": "b99e8df1-3ba3-4b36-9876-09ae09a36410",
      "title": "Midnight Walk",
      "artist": "North Harbor",
      "favorite": false,
      "createdAt": "2026-12-01T10:15:00Z"
    }
  ],
  "limit": 50,
  "offset": 0,
  "total": 1
}
```

An empty library returns `200 OK` with `items: []` and `total: 0`.

## Manage a track

Each operation addresses one track by the ID returned at creation. An unknown ID returns `404` with `urn:robin:problem:not-found`; a malformed ID returns `400` with a field error on `id`.

| Method and path | Success | Behavior |
| --- | --- | --- |
| `GET /api/v1/tracks/{id}` | `200 OK` | Read the stored track. |
| `PUT /api/v1/tracks/{id}` | `200 OK` | Replace title and artist, validated and trimmed like a creation. Favorite state, creation time and list position are kept. |
| `DELETE /api/v1/tracks/{id}` | `204 No Content` | Remove the track and all its occurrences from local playlists. A later read or delete of the same ID returns `404`. |
| `PUT /api/v1/tracks/{id}/favorite` | `200 OK` | Store the supplied favorite state and return the track. |

The favorite body is a JSON object with one required boolean field. Setting the state the track already has succeeds and changes nothing.

```json
{
  "favorite": true
}
```

Edits and favorite states persist in the library across service restarts. The TUI exposes these operations as `e` (edit), `d` (delete), `f` (favorite) and `/` (search) from the track list. Press `y` to confirm a deletion or Escape to cancel. Page Up and Page Down switch pages in the library and search results.

## Merge a pair of tracks

Use `GET /api/v1/tracks/{id}/merge/{duplicateId}` to review a pair. The first ID
selects the record to keep. The response includes both records, their playlist
entry, listening event and platform source counts, and a version for confirmation.
To switch the retained record, reverse the IDs and fetch a new preview.

Discard the preview to cancel. To confirm, POST `{"version":"<reviewed version>"}`
to the same path. A successful merge returns the retained track. Its metadata
survives, either favorite carries over, and all platform sources follow it.
Playlist entries keep their IDs and positions. Listening events keep their
recorded title, artist and time. A stale review returns `409` and requires a
fresh preview. A missing track returns `404`.

## Listening history

Send `POST /api/v1/listening-events` with an `application/json` body containing the saved track ID as `trackId`. The service returns `201 Created` with the recorded listen.

```json
{
  "id": 1,
  "trackId": "b99e8df1-3ba3-4b36-9876-09ae09a36410",
  "title": "Midnight Walk",
  "artist": "North Harbor",
  "recordedAt": "2026-12-01T10:15:00Z"
}
```

A malformed or missing track ID returns `400`. A well-formed ID for an unknown or deleted track returns `404`. Each successful request adds one event. Check the history before retrying after a timeout.

Send `GET /api/v1/listening-events` to read newest first, with descending IDs breaking timestamp ties. The result contains `items`, `limit`, `offset`, and `total`. The limit defaults to 50 (range 1–100), the offset defaults to 0, and the total counts all events before paging. Editing a track leaves past events as recorded. Deleting a track sets `trackId` to `null` and retains the recorded title, artist, and time.

## Errors

The API sends errors as `application/problem+json`. When the service cannot be reached, the CLI reports a connection failure.

| Status | Condition |
| --- | --- |
| `400` | Malformed JSON, invalid track fields, invalid pagination, or an invalid search or track ID. |
| `401` | Missing or invalid local launch token. |
| `404` | No track exists with the requested ID. |
| `415` | A write that requires JSON received an unsupported content type. |
| `503` | The running service cannot access the library temporarily. |
| `500` | The service encountered an unexpected error. |

A request with a blank title returns a field-specific error.

```json
{
  "type": "urn:robin:problem:invalid-request",
  "title": "Invalid request",
  "status": 400,
  "detail": "Check the supplied fields.",
  "errors": [
    {
      "field": "title",
      "message": "Enter a non-blank title."
    }
  ]
}
```

## Local playlists

Create an empty playlist with `{"name":"Evening Walk"}`. Robin trims the name and allows different playlists to share a name. Append a track by passing its saved track ID as `trackId`.

| Method and path | Success | Behavior |
| --- | --- | --- |
| `GET /api/v1/playlists` | `200` | List playlists by name using SQLite's case-insensitive ASCII comparison, then by ID. |
| `POST /api/v1/playlists` | `201` | Create an empty playlist and return its ID and name. |
| `PATCH /api/v1/playlists/{playlistId}` | `200` | Rename a playlist with `{"name":"New Name"}`. |
| `DELETE /api/v1/playlists/{playlistId}` | `204` | Delete the playlist and its entries. Saved tracks remain in the library. |
| `GET /api/v1/playlists/{playlistId}/items` | `200` | Read the ordered `items` array. |
| `POST /api/v1/playlists/{playlistId}/items` | `201` | Append one occurrence of a saved track and return the entry. |
| `DELETE /api/v1/playlists/{playlistId}/items/{itemId}` | `204` | Remove one occurrence. Other entries retain their order. |

Each entry has an `id` and a nested `track`. Use the entry ID to remove a single occurrence. Deleting a track from the library removes all its occurrences from every playlist and preserves the order of the remaining entries. If create or append times out, refresh the list before retrying because each successful request adds a new playlist or entry.

The write requests use `application/json`. Invalid names, bodies, or IDs return `400`. A missing playlist, saved track, or playlist entry returns `404`. An empty playlist returns `{"items":[]}`.

## Platform QR sign-in

The TUI uses four local endpoints to sign in to a music platform. Each request uses the same local launch token as the track endpoints.

| Method and path | Success | Behavior |
| --- | --- | --- |
| `POST /api/v1/provider-sessions` | `201 Created` | Check saved sign-in or start a QR challenge. |
| `GET /api/v1/provider-sessions/{id}` | `200 OK` | Read the current sign-in status. |
| `DELETE /api/v1/provider-sessions/{id}` | `204 No Content` | End the session and keep any credential already saved. |
| `DELETE /api/v1/provider-credentials/{platform}` | `204 No Content` | Delete the saved credential and invalidate that platform's session. |

### Start and poll

```http
POST /api/v1/provider-sessions
Authorization: Bearer <local-token>
Content-Type: application/json
```

```json
{
  "platform": "netease"
}
```

The contract recognizes `netease`, `qq-music`, and `kugou`. The enabled adapters depend on [platform verification](https://github.com/LING71671/Robin/issues/9). This example uses a synthetic QR payload.

```json
{
  "id": "958f4a2a-e82d-437d-a620-b867738e31a6",
  "platform": "netease",
  "status": "waiting-for-scan",
  "qr": {
    "content": "https://example.invalid/robin/qr-demo",
    "expiresAt": "2026-12-01T12:01:00Z"
  },
  "pollAfterMs": 2000
}
```

The response's `Location` header gives the session path. A valid saved sign-in returns `authorized` immediately. Missing, expired, or rejected credentials start a QR challenge. A temporary failure while checking saved sign-in returns `503` and preserves the stored credential.

| Status | TUI behavior |
| --- | --- |
| `waiting-for-scan` | Render `qr.content` exactly as returned. Wait at least `pollAfterMs` before the next status check. |
| `waiting-for-confirmation` | Ask the user to confirm in the platform app. Continue polling after the returned interval. |
| `authorized` | End polling and continue with the signed-in session. |
| `expired` | End polling and offer a new QR code. |
| `failed` | End polling and show a message based on `failureCode`. |

The two waiting states include the QR payload, its UTC expiry and the poll delay. Terminal states omit those fields. A failed session supplies `authorization-rejected`, `provider-error`, or `credential-store-error` as its `failureCode`.

The service enforces the poll interval for each session. After a temporary polling failure it keeps the waiting state and increases the delay while the QR code remains valid. Once confirmed, a new sign-in becomes `authorized` after the service saves the credential locally. QR responses use `Cache-Control: no-store`. Keep QR payloads and platform credentials out of logs, screenshots and fixtures. The API gives the TUI the session and challenge fields, while the service handles platform credentials.

### Retry, cancel and clear

- **Retry.** Starting sign-in again creates a new ID on success and invalidates the previous session for that platform. After a timeout on start, a user-initiated retry follows the same rule.
- **Restart.** Session IDs belong to the running service. After a restart, start sign-in again to check for a saved credential.
- **Cancel.** Delete the current session ID and stop polling. Credentials already saved remain available for the next sign-in.
- **Clear saved sign-in.** Delete the local credential for the platform. A successful clear also invalidates the current session and blocks any in-flight attempt from saving a late credential. Next time the user chooses this platform, start a new QR flow.

Both DELETE operations return `204` if the requested local state is already absent. Polling with an unknown or invalidated session ID returns `404`.

### Sign-in errors

| Status | Condition |
| --- | --- |
| `400` | Malformed JSON, invalid request fields, or an invalid path parameter. |
| `401` | Missing or invalid local launch token. |
| `404` | The session ID is unknown to the running service. |
| `415` | Start sign-in received an unsupported content type. |
| `422` | The recognized platform requires an adapter that is disabled in this build. |
| `503` | The music platform is temporarily unavailable while starting sign-in. |
| `500` | The local service encountered an unexpected error. |

HTTP errors use `application/problem+json`. An expired or failed sign-in is a session state returned by a successful status read.

## Account playlists

```http
GET /api/v1/provider-sessions/958f4a2a-e82d-437d-a620-b867738e31a6/playlists
Authorization: Bearer <local-token>
```

Use an authorized platform session. The service returns `200 OK` with `Cache-Control: no-store` and the playlists available to that account.

```json
{
  "items": [
    {
      "id": "evening-drive",
      "name": "Evening Drive",
      "trackCount": 5
    },
    {
      "id": "weekend-notes",
      "name": "Weekend Notes",
      "trackCount": 5
    }
  ]
}
```

Each playlist ID is an opaque identifier in the current provider account. An account with no playlists returns `items: []`. A provider can return `trackCount: null` when the count is unavailable. Use the selected ID as the platform source for import.

| Status | Condition |
| --- | --- |
| `400` | The session ID is malformed. |
| `401` | The local launch token is missing or invalid. |
| `404` | The session is unknown, including after cancellation, credential clearing, or a service restart. |
| `409` | The platform requires sign-in. Direct the user to the sign-in flow. |
| `422` | The required platform adapter is disabled. |
| `503` | Playlists are temporarily unavailable. Offer to retry. |
| `500` | The local service encountered an unexpected error. |

## Ordered provider playlist tracks

Use a playlist ID from the authorized account's playlist list. The service reads
the provider's track list in order and checks the count and order before marking
the result complete.

```http
GET /api/v1/provider-sessions/958f4a2a-e82d-437d-a620-b867738e31a6/playlists/123456/tracks
Authorization: Bearer <local-token>
```

The response includes the ordered `items` array, the provider's `total`
track count, `complete`, and a nullable `warning`. Every track includes
the provider ID, title, artist names, nullable album, and nullable duration in
milliseconds. Repeated entries appear in their original positions.

If a page fails, a track is unavailable, or the provider changes the playlist
during the read, the service returns `complete: false` and a warning. The
returned items are the entries read in order before the failure, or the original
snapshot if only the final check failed. Refresh the playlist and retry before
using an incomplete result.

Responses use `Cache-Control: no-store`. The route returns `404` for an
unknown session or a playlist outside the signed-in account's list,
`409` when sign-in is required, and `503` when the service cannot load
the account list or initial playlist details.

## Import preview

`POST /api/v1/imports/preview` takes a recognized `platform` and the ordered
`items` from a provider playlist read. The client retains the playlist name,
total and any partial-read warning. The service returns one entry per position.
Repeated platform IDs can reuse a track while keeping each playlist position.
A known platform/track ID identifies a local track. Conflicting metadata or a
normalized title and artist match alone require review. Invalid rows identify
the field to fix. New rows propose adding a track to the local library.

The response is a read-only comparison with the current library. Close it to
cancel or request a fresh comparison after the library changes.

## Import confirmation

Preview also accepts an explicit `"platform": null` for an ordered list of
file-local track IDs. A file ID identifies repeated positions within that preview.
The service uses metadata to propose cross-library matches. Only provider imports
can create a persistent platform identity.

Keep the returned `previewId` until confirmation finishes. Send one decision
per source position to `POST /api/v1/imports/{previewId}/commit`. For example:

```json
{"decisions":["add","skip","reuse"],"playlist":{"action":"copy","name":"Night train"}}
```

- `add` accepts an entry with `canAdd: true`. A source ID resolves to one library track.
- `reuse` accepts the displayed local match or reuses an already accepted occurrence of the same source ID.
- `skip` excludes that position. Invalid entries always require this decision.
- `copy` creates a named playlist in source order. `append` with a `playlistId` appends accepted tracks missing at the start of the transaction, in order with repetitions. `skip` as the playlist action imports the accepted tracks into the library alone.

A successful response contains `playlistId` (null for a skipped playlist),
`createdTracks`, `addedEntries` and `skippedEntries` (positions explicitly skipped).
Retry the same preview ID and decisions after a lost response. The original
result persists across restarts and later edits. Changing the decisions for a
completed preview returns 409 with `urn:robin:problem:import-already-committed`.

Pending previews are read-only snapshots held in service memory for up to 30 minutes
(the most recent 64 previews). A library revision change, expiry, eviction or
service restart requires a fresh preview and review. The service signals this
with 409 and `urn:robin:problem:stale-preview`.
