# Robin

Robin is a local-first personal music library for the terminal. A keyboard-driven
OpenTUI client (Bun + TypeScript) talks to a local Kotlin REST service that keeps
the whole library in one SQLite file on your machine. Tracks, ordered playlists
and listening history stay local; no account is needed for them. Platform
sign-in is only used to read playlists from your own music account.

Robin V0.1 is a Windows x64 release candidate. The
[release notes and demo](docs/V0.1_RELEASE_NOTES.md) cover installation, an
offline playlist exchange and optional authorized imports. A launch on a
separate pristine Windows x64 system is still required before release.

## Quick start

### Build a Windows x64 ZIP

There is no prebuilt v0.1 ZIP on GitHub Releases yet. To build one from a
checkout, open Git Bash at the repository root on Windows x64. You need an
x64 JDK 21, Bun 1.4 or newer, Node.js with pnpm and Python with pywinpty.
The package includes the client, service archive and a Java runtime.

```sh
bash scripts/package-windows.sh
```

The script verifies the zip against a simulated fresh user profile before it
finishes. Extract `.pack/robin-win-x64.zip` on the target machine, open the
`robin-win-x64` folder in PowerShell and run `.\robin.cmd`. The target
needs Windows 10 (version 1809 or later) or Windows 11 and an x64 CPU with
SSE4.2. You can run `.\robin.cmd track list` and the other commands without
installing Java, Bun or Node.js on the target machine. See
[packaging](docs/PACKAGING.md) for build requirements, verification coverage and
its limits.

### From source

Start at the repository root with JDK 21, Bun 1.4 or newer and Node.js with
pnpm on your path. The Gradle Wrapper installs the pinned Gradle version on
first use.

```sh
./gradlew :server:bootJar          # in PowerShell use .\gradlew.bat :server:bootJar
cd cli
pnpm install --frozen-lockfile
pnpm start                         # opens the TUI in an interactive terminal
```

Press `q` to quit. From `cli/`, add a track and list it as JSON. Errors go to
stderr.

```sh
pnpm start track add "Midnight Walk" "North Harbor"
pnpm start track list
```

To record a listen, run `pnpm start history record <track-id>`, replacing
`<track-id>` with the `id` from the list, as in the [command examples](#command-mode).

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

The empty Playlists view lets you create a playlist. The import entry opens
the Transfer view, where you can select a music platform and sign in.

![Playlists view, empty library, robin mascot in the open space](docs/images/tui-playlists-empty.png)

Creating a playlist (`n`, type a name, Enter) keeps it in saved order beside its
entries:

![Playlists view with one created playlist and its empty entry pane](docs/images/tui-playlists.png)

The Library view lists tracks newest first with search, favorites and a form for
adding or editing:

![Library view with three synthetic tracks and the add-track form](docs/images/tui-library.png)

To merge duplicates, select a track in Library and press `m`. Choose the
second track and press Enter to review both records. Press `s` to switch
which record to keep, `y` to confirm the displayed merge, or Esc to cancel.

History shows manually recorded listens, newest first, with the recorded title,
artist and UTC time:

![History view with two recorded listens](docs/images/tui-history.png)

### Views and keys

| View | Keys | What you can do |
| --- | --- | --- |
| `1` Playlists | ↑↓, Enter, `n`, `e`, `d`, `a`, `y`, `r`, Tab, Esc, `q` | Create, rename, or delete a playlist. Open it to add tracks or remove individual entries. |
| `2` Library | `a`, `e`, `d`, `f`, `m`, `/`, `r`, `l`, `h`, PgUp/PgDn, `q` | Add, edit, delete (`d` then `y` or Esc), favorite, merge a pair, search, page, record a listen, open history |
| `3` History | `r`, Esc, `q` | Read recorded listens, newest first |
| `4` Transfer | ↑↓, Enter, PgUp/PgDn, `r`, `c`, Esc, `q` | Sign in by QR code, choose an account playlist, and read tracks in source order |

`1`–`4` switch views outside a text field. Escape dismisses a form or returns to
a parent view (Library from History, Playlists from Transfer). Set
`ROBIN_REDUCE_MOTION=1` for static feedback instead of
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

### Read playlists from a music account

From `cli/`, run the command for your platform.

```sh
pnpm start netease playlists
pnpm start qq-music playlists
pnpm start kugou playlists
```

If prompted, scan the terminal QR code with the corresponding music app and
confirm on your phone. To read a playlist, use its ID from the JSON response.
For example, replace `123456` with a NetEase Cloud Music playlist ID below.
For QQ Music or Kugou Music, use `qq-music` or `kugou` in place of `netease` and
the ID returned by that platform.

```sh
pnpm start netease tracks 123456
pnpm start netease logout
```

An incomplete track read prints a warning and exits with status 1. On Windows,
Robin uses the current user's DPAPI key to protect saved sign-ins and can
restore a valid sign-in after restart. Other systems keep it in memory for
one service process. `logout` clears the saved sign-in for that platform.
These commands return playlist data without importing it into your library.

## What works today

Implemented and verified in the current build:

- **Local library**: add, edit, delete with confirmation, favorite, search and
  paged browsing in the TUI; `track list` and `track add` from the command line;
  full CRUD in the [local API](docs/API.md).
- **Ordered local playlists**: create, rename, and delete playlists in the TUI.
  Add tracks from your library or remove individual entries. Robin keeps their
  order and intentional repetitions across restarts.
- **Listening history**: record a listen with `l` or `history record`, read
  newest first; entries keep their recorded title, artist and time after the
  track changes or is deleted.
- **NetEase Cloud Music, QQ Music and Kugou Music** have service adapters and
  CLI commands for QR sign-in, listing account playlists, reading ordered
  tracks as JSON and signing out. Transfer supports QR sign-in, clearing a saved
  sign-in, choosing an account playlist, and reading its ordered tracks. It
  shows a warning with the retrieved track count when a read is incomplete.
- **Import preview** in Transfer shows which tracks to add, reuse, review or
  skip and explains each decision. Browse the source order and press Esc to
  cancel and return to the same track.
- **Confirmed import and sharing**: confirm the accepted positions to create a
  local ordered copy. Export one playlist as Robin JSON v1, then preview and
  import it in a second library with its name, order and repetitions intact.
- **Windows x64 package**: self-contained ZIP verified with a simulated fresh
  user profile, including keyboard checks of the local library and history.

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
- Platform verification reports: [NetEase](docs/NETEASE_MUSIC_VERIFICATION.md),
  [QQ Music](docs/QQ_MUSIC_VERIFICATION.md),
  [Kugou](docs/KUGOU_MUSIC_VERIFICATION.md)
