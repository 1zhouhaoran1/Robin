# Robin V0.1 Architecture

Design proposal based on the [V0.1 PRD merged in PR #1](https://github.com/LING71671/Robin/blob/5140e6791e0e8ca89ebeabaac4f9c5dbb72676b8/docs/PRD.md) and the decision to run Robin as a personal, local-first application.

## 1. System structure

Robin runs on the user's computer. OpenTUI provides the interactive terminal interface. A local Kotlin REST process applies business rules and stores the music library, favorites, listening history and playlists in SQLite. The user can work with the local library offline. Importing from a music platform uses the network during sign-in and retrieval.

```mermaid
flowchart LR
    User(["Robin user"]) --> TUI
    subgraph Device["User's computer"]
        TUI["Robin CLI / OpenTUI"] -->|"Loopback HTTP / JSON"| API["Kotlin REST API"]
        API --> DB[("Local SQLite library")]
        TUI <-->|"Import / export"| File["Local playlist file"]
        API --> Connectors["Platform adapters"]
    end
    Connectors -->|"Authorized read requests"| Platform["NetEase Cloud Music / QQ Music / KuGou"]
    User -->|"Scan with the platform app"| Platform
```

| Part | Proposed implementation |
| --- | --- |
| Client | TypeScript on Bun with `@opentui/core` and `@opentui/qrcode`. Use pnpm for dependency management. The interactive views and scriptable CLI commands use the same HTTP client. [OpenTUI runtime support](https://opentui.com/docs/getting-started/runtime-support/) |
| Local API | Kotlin, Spring Boot and Spring MVC. Keep library, listening history, playlists, import/export and platform adapters in one process. Build with the Gradle Wrapper and a JDK 21 toolchain. [Spring Boot Kotlin support](https://docs.spring.io/spring-boot/reference/features/kotlin.html) |
| Storage | An SQLite file in the current OS user's Robin application-data directory. Use Spring JDBC, Xerial SQLite JDBC and Flyway migrations. [SQLite JDBC](https://github.com/xerial/sqlite-jdbc) · [Flyway SQLite support](https://documentation.red-gate.com/flyway/reference/database-driver-reference/sqlite) |
| API contract | `openapi/robin-v1.yaml` describes the local API. The TypeScript client and Kotlin service can be developed independently against this contract. [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.1.html) |

The CLI launches the Kotlin process, which binds to an OS-assigned port on `127.0.0.1`. The parent passes a randomly generated per-launch token over private stdin, and the service requires the token on local requests. After migrations succeed, the child reports readiness and the bound port over private stdout. The service releases the database and exits when the parent closes stdin. A local file lock gives one Robin process write access to the selected library at a time.

## 2. Local data model

| Table | Main fields and behavior |
| --- | --- |
| `library_state` | Single row with a `library_revision` counter used to detect stale import previews. |
| `tracks` | Title, artist, optional album, genre, duration and ISRC, plus favorite status. Index normalized title and artist for matching. |
| `track_sources` | Track ID, platform and remote track ID. Enforce unique platform and remote ID pairs to recognize repeated imports from the same source. |
| `listening_events` | UTC timestamp, nullable track reference, and the title and artist at recording time. Sort by timestamp and ID. |
| `playlists` | Name and local ID. |
| `playlist_items` | Playlist ID, track ID and position. One entry per position preserves order and permits repeated tracks. |
| `imports` | Preview ID, revision, expiry, staged records and choices, plus the result of a successful commit. |

Configure SQLite foreign keys, a bounded busy timeout and WAL on the local database. Keep writes in short transactions. Deleting a track removes its playlist entries and clears its reference from listening events. Each event retains its recorded title, artist and time. [SQLite foreign keys](https://www.sqlite.org/foreignkeys.html) · [SQLite WAL](https://www.sqlite.org/wal.html)

## 3. TUI and platform sign-in

The terminal has views for the library, favorites, playlists, history and import/export. For external import, the user selects a source, signs in if needed, selects account playlists and reviews the import preview. The TUI owns keyboard input, progress and rendering. The Kotlin adapters own platform login and paginated reads.

```mermaid
sequenceDiagram
    actor U as User
    participant T as OpenTUI
    participant A as Local Kotlin API
    participant P as Music platform
    U->>T: Select the source platform
    T->>A: Start a platform session
    A->>P: Check saved sign-in when available
    alt Saved session is valid
        A-->>T: Authorized
    else Sign-in is required
        A->>P: Request a QR login challenge
        A-->>T: QR content and expiry
        T-->>U: Show QR in the terminal
        U->>P: Scan and confirm in the platform app
        T->>A: Check sign-in status
        A->>P: Read authorization status
        A-->>T: Authorized, save sign-in locally
    end
    T->>A: List the signed-in account's playlists
    U->>T: Choose playlists
    T->>A: Read tracks and prepare an import preview
    A-->>T: Preview with track counts and matches
    U->>T: Confirm selected changes
    T->>A: Commit to the local library
```

- Render the original challenge payload in the TUI with `QRCodeRenderable`, high contrast and a four-module quiet zone. Give the user resize guidance if the terminal cannot fit the symbol. If a provider supplies an image, decode its textual QR payload locally before rendering it. Verify actual phone scans in a target terminal. [OpenTUI QR component](https://opentui.com/docs/components/qr-code/)
- Show waiting for scan, waiting for confirmation, authorized, expired, and failed states. Regenerating a QR invalidates the local attempt it replaces. Cancelling closes the local flow and stops polling. The adapter applies the provider's response timing and stops polling on completion or expiry.
- Persist reusable credentials per platform in the current OS user's local application-data directory. For the first Windows build, use user-scoped DPAPI to encrypt the saved credentials. The Kotlin process loads and reuses a valid sign-in across restarts. An expired or rejected credential prompts a new QR sign-in. Clearing the saved sign-in removes the stored credential and closes its active local session. The TUI receives the QR challenge, status and playlist metadata. [Windows data protection](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)
- Verify authorized access, pagination and response completeness for all three candidate adapters before advertising support. Consult the open-source implementations for flow and field mapping. [NetEase API Enhanced](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced) · [QQMusicApi](https://github.com/L-1124/QQMusicApi) · [KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) · [Playlist Out CLI](https://github.com/LengxiQwQ/playlistout/blob/main/cli/README.md)

## 4. Import, export and sharing

The source adapters and the local file importer map to the same playlist and track model. A user can preview an external playlist directly or save it as a local export for later import. **Robin JSON v1** contains `schemaVersion`, `tracks` and `playlists`. Each playlist holds its name and an ordered list of file-local track IDs. Track metadata can include its source platform and remote ID. Round-tripping a playlist preserves its name, track order and intentional repetitions.

A shared v1 file encodes one playlist in UTF-8 JSON. Each distinct library track receives an ID scoped to that file. Each occurrence references that ID in `trackIds`. The exporter includes the display title and artist and omits library IDs, favorites and listening history.

```json
{
  "schemaVersion": 1,
  "tracks": [{"id": "1", "title": "Ember", "artist": "Copper Choir"}],
  "playlists": [{"name": "Glass Atlas", "trackIds": ["1", "1"]}]
}
```

1. **Preview.** Validate fields, source completeness and file-local references before staging. If a platform page fails or the retrieved count differs from its reported total, show the discrepancy and let the user retry or explicitly accept the partial result. Classify new, duplicate, uncertain and invalid records within the input and against the library.
2. **Match.** Match a recognized source ID or equivalent valid ISRC first. Conflicting identifiers go to review. A normalized title and artist match produces candidates for review. Album and duration can help rank them. Apply metadata changes only after the user resolves conflicts.
3. **Choose playlist behavior.** Create an ordered copy, skip it, or append tracks missing from a selected local playlist. The preview can default to skipping a playlist with the same name and resolved ordered contents.
4. **Commit.** Acquire the SQLite write transaction before checking the preview and the current revision. Write accepted changes, update the revision and record the result in the same transaction. A stale preview returns `409 Conflict` and requests a refresh. Repeating the same successful commit returns its stored result. A second commit with different decisions returns a conflict. [SQLite transactions](https://www.sqlite.org/lang_transaction.html)

**V0.1 sharing.** Export the selected playlist as a Robin JSON file and give it to the recipient through a channel of the sender's choice. The recipient opens the file in Robin, reviews the import preview and confirms the import into their own local library. The resulting playlist is an independent copy with the original track order.

## 5. API and client entry points

Routes are proposed under `/api/v1`. The local OS user owns the library. The per-launch token authenticates CLI requests to the local process. The external platform sign-in authorizes access to that platform's account and personal playlists.

| Workflow | Proposed local API | TUI or CLI |
| --- | --- | --- |
| Personal library and favorites | `/tracks`, `/tracks/{id}`, `/tracks/{id}/favorite` | Library and Favorites views, `robin track list` |
| Listening history | `/listening-events` | History view, `robin history record <track-id>` |
| Playlists | `/playlists`, `/playlists/{id}/items` | Playlist view, `robin playlist list` |
| Platform sign-in | `POST /provider-sessions`, `GET /provider-sessions/{id}`, `DELETE /provider-sessions/{id}` | QR panel with sign-in status, retry and cancel |
| Clear saved sign-in | `DELETE /provider-credentials/{platform}` | Remove the saved sign-in for the selected platform |
| External playlists | `GET /provider-sessions/{id}/playlists`, `POST /imports`, `POST /exports` | Choose source and playlists, then preview or save a file |
| File import and commit | `POST /imports`, `GET /imports/{id}`, `POST /imports/{id}/commit`, `DELETE /imports/{id}`, `POST /exports` | `robin import preview <file>`, `robin import commit <id>`, `robin export playlist <id> --out <file>` |

Running `robin` in an interactive terminal opens the TUI. Explicit command mode keeps stdout available for data and stderr for errors. The local API uses RFC 9457 errors for validation, stale previews and upstream failures. [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html)

## 6. Build and verification

1. **Local application.** Start the Kotlin process from the client, open a new SQLite library, create a track and verify it persists after restart. Test process cleanup, migrations and offline local operations.
2. **Terminal and data workflows.** Verify key navigation, terminal resize and clean exit. Test favorites, manual listening history, ordered playlists, deletion, backup and JSON round-trip using the local database. Import an exported playlist into a separate local library to verify sharing.
3. **External import.** Build the first adapter end to end, then use the same local API for the remaining platforms. Verify with authorized accounts, including phone scanning inside the TUI, reuse after restart, expired sign-in, clearing the saved sign-in, and self-created, saved and multi-page playlists. Compare the exported order and metadata with what the user can see on the platform.
4. **Delivery.** Package the Gradle-built server JAR and the Bun client together. Verify OpenTUI's native dependencies and QR readability on Windows x64 first. Record the tested terminal and runtime versions. Document clean startup, import performance and reproduction steps for the course demonstration. [OpenTUI packaging](https://opentui.com/docs/reference/standalone-executables/)
