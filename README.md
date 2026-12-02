# Robin

Robin is a local-first personal music library for the terminal. An OpenTUI client talks to a local Kotlin REST service that stores the library in SQLite. See the [product requirements](docs/PRD.md), the [architecture](docs/ARCHITECTURE.md), the [local API](docs/API.md), and the [terminal interface guide](docs/TUI.md).

## Development

Requirements: JDK 21, Bun and pnpm. The Gradle Wrapper installs the pinned Gradle version on first use.

```sh
# Kotlin service: build and test (use gradlew.bat on Windows)
./gradlew :server:build

# Bun client: install dependencies and run checks
cd cli
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
```

GitHub Actions runs the same checks on every pull request; see [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

## Running the CLI

Build the service archive first; the client starts it for each launch.

```sh
./gradlew :server:bootJar
cd cli
pnpm start                                     # opens the TUI in an interactive terminal
pnpm start track list                          # explicit commands print JSON to stdout
pnpm start track add "Midnight Walk" "North Harbor"
```

The client finds the archive at `server/build/libs/robin-server.jar`, or where `ROBIN_SERVER_JAR` points. It starts the service with a per-launch token passed over the child's stdin, reads the bound port from a `robin-ready <port>` line on the child's stdout, and stops the service on exit by closing that stdin. The library lives in the user's Robin application-data directory; set `ROBIN_LIBRARY_PATH` to keep it elsewhere.

### Listening history

Select a track in the library and press `l` to record a listen. Press `h` to view history and Escape to return to the library. Each entry shows the title, artist, and UTC time captured when it was recorded. The latest entries appear first and stay in history after the track is deleted.

From `cli/`, run `pnpm start history record <track-id>` to record a listen from the command line. Use an ID from `pnpm start track list`.

### NetEase Cloud Music

Run these commands from `cli/` after building the service archive.

```sh
pnpm start netease playlists
pnpm start netease tracks 123456
pnpm start netease logout
```

Scan the QR code in the terminal with the NetEase Cloud Music app and confirm
the sign-in on your phone. Use an ID from the playlist list in place of the
example ID. The CLI prints playlist data as JSON. An incomplete track read
prints a warning and exits with status 1.

On Windows, Robin protects the saved sign-in with the current user's DPAPI
key and restores it after restart. Other platforms keep sign-in in the
running service's memory. `logout` clears Robin's saved sign-in.

## Windows package

`bash scripts/package-windows.sh` builds a self-contained Windows x64
package (client, service archive and a bundled Java runtime) and verifies
the zip against a simulated fresh user profile. The target machine needs
Windows 10 (version 1809 or later) or Windows 11, an x64 CPU with SSE4.2,
and a terminal. See [packaging](docs/PACKAGING.md) for build requirements,
the verification coverage and its limits.
