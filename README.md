# Robin

Robin is a local-first personal music library for the terminal. A keyboard-driven
OpenTUI client (Bun + TypeScript) talks to a local Kotlin REST service that keeps
the whole library in one SQLite file on your machine. Tracks, ordered playlists
and listening history stay local; no account is needed for them. Platform
sign-in is only used to read playlists from your own music account.

Robin is pre-release: v0.1 is in development. [What works today](#what-works-today)
lists the implemented workflows and [planned for v0.1](#planned-for-v01) lists the
rest of the release scope.

## Quick start

### Windows package (no toolchain on the target machine)

On a Windows build machine (Git Bash, JDK 21, Bun, pnpm and Python with pywinpty),
build the self-contained package — client, service archive and a bundled Java
runtime:

```sh
bash scripts/package-windows.sh
```

The script verifies the zip against a simulated fresh user profile before it
finishes. Unzip `.pack/robin-win-x64.zip` anywhere on the target machine and run
`robin.cmd` from a terminal (Windows Terminal, cmd or PowerShell). The target
needs Windows 10 (version 1809 or later) or Windows 11, an x64 CPU with SSE4.2,
and nothing else — no Java, Bun or Node.js. `robin.cmd track list` and the other
explicit commands work the same way as from source. See
[packaging](docs/PACKAGING.md) for build requirements, verification coverage and
its limits.

### From source

Requirements: JDK 21, Bun 1.4 or newer, and pnpm. The Gradle Wrapper installs the
pinned Gradle version on first use.

```sh
./gradlew :server:bootJar          # use gradlew.bat on Windows
cd cli
pnpm install --frozen-lockfile
pnpm start                         # opens the TUI in an interactive terminal
```

Explicit commands print JSON to stdout and errors to stderr:

```sh
pnpm start track add "Midnight Walk" "North Harbor"
pnpm start track list
pnpm start history record <track-id>
```

The client starts the local service for each launch and stops it on exit. It
finds the archive at `server/build/libs/robin-server.jar`, or where
`ROBIN_SERVER_JAR` points.

### Where the library lives

| Platform | Default library file |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Robin\robin.db` |
| macOS | `~/Library/Application Support/Robin/robin.db` |
| Linux | `$XDG_DATA_HOME/Robin/robin.db`, default `~/.local/share/Robin/robin.db` |

Set `ROBIN_LIBRARY_PATH` to keep the library anywhere else. The examples and
screenshots below use synthetic tracks in a throwaway library file.

## A look at the terminal

The TUI opens on the Playlists view. Four views share one shell: `1` Playlists,
`2` Library, `3` History, `4` Transfer. The footer always lists the keys available
in the current view. These screenshots were captured from a real run of the
current build in a 110×30 terminal, with synthetic data.

The empty Playlists view offers import and creation, with the robin perched in
the open space:

![Playlists view, empty library, robin mascot in the open space](docs/images/tui-playlists-empty.png)

Creating a playlist (`n`, type a name, Enter) keeps it in saved order beside its
entries:

![Playlists view with one created playlist and its empty entry pane](docs/images/tui-playlists.png)

The Library view lists tracks newest first with search, favorites and a form for
adding or editing:

![Library view with three synthetic tracks and the add-track form](docs/images/tui-library.png)

History shows manually recorded listens, newest first, with the recorded title,
artist and UTC time:

![History view with two recorded listens](docs/images/tui-history.png)

### Views and keys

| View | Keys | What you can do |
| --- | --- | --- |
| `1` Playlists | ↑↓, Enter, `n`, `r`, Tab, Esc, `q` | Browse local playlists, open one in saved order, create a playlist |
| `2` Library | `a`, `e`, `d`, `f`, `/`, `r`, `l`, `h`, PgUp/PgDn, `q` | Add, edit, delete (`d` then `y` or Esc), favorite, search, page, record a listen, open history |
| `3` History | `r`, Esc, `q` | Read recorded listens, newest first |
| `4` Transfer | Esc, `q` | Transfer entry point; currently points to the NetEase commands |

`1`–`4` switch views outside a text field. Escape dismisses a form or returns to
the previous view. Set `ROBIN_REDUCE_MOTION=1` for static feedback instead of
animations. The [terminal guide](docs/TUI.md) describes the shared shell in full.

### Command mode

Each example below is the actual output of the command shown above it, from one
run against a throwaway library.

```sh
pnpm start track add "Midnight Walk" "North Harbor"
```

```json
{
  "id": "a93cf682-b750-4310-8a6a-2b7173d2c882",
  "title": "Midnight Walk",
  "artist": "North Harbor",
  "favorite": false,
  "createdAt": "2026-12-03T12:57:38.975Z"
}
```

```sh
pnpm start track list --limit 2
```

```json
{
  "items": [
    {
      "id": "a93cf682-b750-4310-8a6a-2b7173d2c882",
      "title": "Midnight Walk",
      "artist": "North Harbor",
      "favorite": false,
      "createdAt": "2026-12-03T12:57:38.975Z"
    }
  ],
  "limit": 2,
  "offset": 0,
  "total": 1
}
```

`track list` also accepts `--offset N`; without flags it prints the default page
of 50, newest first.

```sh
pnpm start history record a93cf682-b750-4310-8a6a-2b7173d2c882
```

```json
{
  "id": 1,
  "trackId": "a93cf682-b750-4310-8a6a-2b7173d2c882",
  "title": "Midnight Walk",
  "artist": "North Harbor",
  "recordedAt": "2026-12-03T12:57:47.686Z"
}
```

The recorded listen keeps its title, artist and time after the track is edited
or deleted.

### NetEase Cloud Music

```sh
pnpm start netease playlists
pnpm start netease tracks 123456
pnpm start netease logout
```

Scan the QR code in the terminal with the NetEase Cloud Music app and confirm the
sign-in on your phone. Use an ID from the playlist list in place of the example
ID. Playlist data prints as JSON; an incomplete track read prints a warning and
exits with status 1. On Windows, Robin protects the saved sign-in with the
current user's DPAPI key and restores it after restart; other platforms keep it
in the running service's memory. `logout` clears Robin's saved sign-in. These
reads are read-only today — see [planned for v0.1](#planned-for-v01).

## What works today

Implemented and verified in the current build:

- **Local library**: add, edit, delete with confirmation, favorite, search and
  paged browsing in the TUI; `track list` and `track add` from the command line;
  full CRUD in the [local API](docs/API.md).
- **Ordered local playlists**: browse and create in the TUI, open a playlist in
  saved order with intentional repetitions kept. Rename, delete and ordered
  entry add/remove are available in the local API but not yet in the TUI or CLI.
- **Listening history**: record a listen with `l` or `history record`, read
  newest first; entries keep their recorded title, artist and time after the
  track changes or is deleted.
- **NetEase Cloud Music**: terminal QR sign-in, account playlist listing and
  ordered track reads as JSON.
- **Windows x64 package**: self-contained zip, verified against a simulated
  fresh user profile including a full keyboard-driven TUI pass.

## Planned for v0.1

Not in the current build; the [product requirements](docs/PRD.md) define them as
release scope:

- **QQ Music and Kugou Music** sign-in and playlist reads. Account and playlist
  access is feasibility-verified for both
  ([QQ Music](docs/QQ_MUSIC_VERIFICATION.md),
  [Kugou Music](docs/KUGOU_MUSIC_VERIFICATION.md)); the adapters are not
  implemented yet. See [V0.1 platform coverage](docs/PRD.md#v01-platform-coverage).
- **Import into the local library**: preview by category and explicit
  confirmation before any write. Today's platform reads print JSON only.
- **Playlist file exchange**: export a playlist as a Robin JSON v1 file and
  import it into another local library, preserving name, order and repetitions
  ([UC-05](docs/PRD.md#uc-05-sharing)).
- **In-TUI transfer and sign-in flows**: the Transfer view currently points to
  the NetEase commands; interactive sign-in, import review and file export have
  separate feature work.

## Development

```sh
# Kotlin service: build and test (use gradlew.bat on Windows)
./gradlew :server:build

# Bun client: install dependencies and run checks
cd cli
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
```

GitHub Actions runs the same checks on every pull request; see
[`.github/workflows/ci.yml`](.github/workflows/ci.yml).

## Documentation

- [Product requirements](docs/PRD.md) — scope, use cases and release definition
- [Architecture](docs/ARCHITECTURE.md) — client, service and storage design
- [Local API](docs/API.md) — REST endpoints and error conventions
- [Terminal guide](docs/TUI.md) — the shared OpenTUI shell
- [Packaging](docs/PACKAGING.md) — Windows package build and verification
- [Project layout](docs/PROJECT_LAYOUT.md) — repository structure
- Platform feasibility: [NetEase](docs/NETEASE_MUSIC_VERIFICATION.md),
  [QQ Music](docs/QQ_MUSIC_VERIFICATION.md),
  [Kugou](docs/KUGOU_MUSIC_VERIFICATION.md)