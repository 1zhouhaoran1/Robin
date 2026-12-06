# Robin

Robin is a personal music library for the terminal. Organize tracks and ordered
playlists, keep favorites and listening history, and import playlists from the
music accounts you use. Your library stays in a local SQLite file.

**[Download for Windows x64](https://github.com/LING71671/Robin/releases/latest/download/robin-win-x64.zip)** · [Release notes](docs/V0.1_RELEASE_NOTES.md)

![Robin at first launch. The Playlists view offers Import a playlist and Create a playlist, with the robin mascot beside the list.](docs/images/tui-playlists-empty.png)

## Quick start

1. Download and extract `robin-win-x64.zip`.
2. Open the extracted `robin-win-x64` folder in PowerShell and run `.\robin.cmd`.
3. On first launch, choose **Import a playlist** or press `n` to create one.

The ZIP includes the client, service, and Java runtime. It runs on Windows 10
(version 1809 or newer) or Windows 11 with an x64 processor that supports SSE4.2.
The package was verified on Windows 11 x64.
[Release notes and checksum](docs/V0.1_RELEASE_NOTES.md#get-and-open-the-windows-package)

## Use the terminal

| Key | View | What you can do |
| --- | --- | --- |
| `1` | **Playlists** | Create and edit playlists. Add tracks and remove individual playlist entries while keeping their order and repetitions. |
| `2` | **Library** | Add, edit, search, and favorite tracks. Press `l` to record a listen. Builds from `main` also support merging duplicate tracks with `m`. |
| `3` | **History** | Read recorded listens, newest first. Each entry keeps the title, artist, and time saved when you recorded it. |
| `4` | **Transfer** | Import a playlist from a music account or exchange a playlist file with another Robin library. |

The footer shows the keys for the current view. Press `Esc` to go back or
cancel, and `q` from the view list to quit.

### Merge duplicate tracks

In a build from `main`, select a track in **Library** and press `m`. Choose the second track and press
Enter to review the pair. Press `s` to switch which record to keep, `y` to
confirm the displayed merge, or `Esc` to cancel.

### Import a playlist

1. Open **Transfer** with `4`. Choose **NetEase Cloud Music**, **QQ Music**, or
   **Kugou Music** and press Enter to sign in. If a QR code appears, scan it
   with the provider app and confirm on your phone. If it expires, press Enter
   to retry.
2. Select an account playlist and press Enter to read its playlist entries.
   Press Enter on a complete read to preview the import. On an incomplete read,
   check the count and reason. Press Enter to retry, or `p` to preview the
   import with the available playlist entries.
3. In **Import preview**, press `i` to open the confirmation. **Back to review**
   is selected. Press Down to select **Confirm import**, then Enter to save the
   ordered copy. Press Enter to open the local playlist.

To share a local playlist, choose **Export local playlist** in **Transfer**.
In the receiving library, choose **Open Robin JSON file**, enter its path and
press Enter to preview the import. Use the same confirmation in step 3.
A track is a library record. Each occurrence of a track in a playlist is a
playlist entry. The file preserves their order, including repetitions.

## Commands and local data

```powershell
.\robin.cmd --help
.\robin.cmd track add "Midnight Walk" "North Harbor"
.\robin.cmd track list
```

To record a listen from the command line, run `.\robin.cmd history record TRACK_ID`
with the `id` from `track list`. The [terminal guide](docs/TUI.md) covers provider
commands and the full keyboard workflow.

Robin can open and edit the local library offline. It uses a network connection
when you sign in to a music platform or read its playlists. Set
`ROBIN_LIBRARY_PATH` to choose a different database file.

| System | Default library file |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Robin\robin.db` |
| macOS | `~/Library/Application Support/Robin/robin.db` |
| Linux | `$XDG_DATA_HOME/Robin/robin.db`, default `~/.local/share/Robin/robin.db` |

## Build from source

The TypeScript client uses OpenTUI and Bun. A local Kotlin Spring Boot service
owns the REST API and SQLite storage. Install JDK 21, Bun 1.4 or newer, Node.js,
and pnpm.

```sh
./gradlew :server:bootJar
cd cli
pnpm install --frozen-lockfile
pnpm start
```

On Windows, run `.\gradlew.bat :server:bootJar`. Run `./gradlew :server:build`
from the repository root for the service checks. From `cli/`, run
`pnpm run typecheck` and `pnpm test` for the client.

## Project documentation

- [Development guidelines](AGENT.md) and [repository layout](docs/PROJECT_LAYOUT.md)
- [Product requirements](docs/PRD.md) and [architecture](docs/ARCHITECTURE.md)
- [Local REST API](docs/API.md) and [OpenAPI contract](openapi/robin-v1.yaml)
- [Windows packaging](docs/PACKAGING.md) and [release verification](docs/V0.1_CLEAN_INSTALL_VERIFICATION.md)
