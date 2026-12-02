# Windows x64 Packaging

Robin ships as a self-contained Windows x64 package: the compiled terminal
client, the Kotlin service archive and a trimmed Java 21 runtime in one
folder. The target machine needs **Windows 10 (version 1809 or later) or
Windows 11**, an **x64 CPU with SSE4.2**, and a terminal (Windows Terminal,
cmd or PowerShell). No Java, Bun or Node.js installation is required.
See [Bun's supported Windows versions and CPUs](https://bun.com/docs/installation).

## Package layout

```
robin-win-x64/
  robin.exe          Terminal client (Bun-compiled, native OpenTUI library embedded)
  robin.cmd          Launcher; points the client at the bundled archive and runtime
  robin-server.jar   Local Kotlin service
  runtime/           Java 21 runtime trimmed with jlink
  README.txt         Prerequisites, usage and data locations (with the source commit)
```

`robin.cmd` sets `ROBIN_SERVER_JAR` and `ROBIN_JAVA` to the bundled files, so
the package works from any folder, including paths with spaces and non-ASCII
characters. The library is created on first run at
`%LOCALAPPDATA%\Robin\robin.db`; `ROBIN_LIBRARY_PATH` overrides the location.
Uninstalling means deleting the package folder and that data directory.

## Building from a clean clone

Build-machine requirements:

- Windows x64 with Git Bash and a Windows x64 JDK 21 (`JAVA_HOME` set, or
  `jlink` on PATH). The Gradle Wrapper installs the pinned Gradle version.
- Bun 1.4 or later and Node.js with pnpm on PATH. The packaging script uses
  the pnpm version declared in `cli/package.json` and the checked-in lockfile.
- Python with `pywinpty` for archive creation and verification. The script
  uses `py` by default. Set `PYTHON` to use a virtual environment's interpreter.

```sh
bash scripts/package-windows.sh
```

The script builds the service archive (`:server:bootJar`), installs the
client dependencies with `pnpm install --frozen-lockfile`, compiles the
client (`bun build --compile`), produces the trimmed runtime with `jlink`,
assembles `.pack/robin-win-x64/`, writes `.pack/robin-win-x64.zip` with
Python's `zipfile` (GNU tar in Git Bash silently writes a plain tar for
`.zip` names), checks the zip's integrity, and then runs the verification
below against the zip itself. Both outputs are Git-ignored; attach the zip
to a release rather than committing it.

The `jlink` module list in the script covers the service's runtime needs
(Spring MVC, validation, JDBC, Flyway, SQLite, JNA). If a future dependency
needs another module, the clean-profile check fails at service startup and
the module must be added to the list.

## Verification

```sh
py scripts/verify-windows-package.py [path-to-zip]   # defaults to .pack/robin-win-x64.zip
```

The check extracts the zip into a path containing spaces and Chinese
characters, then runs everything against a simulated fresh Windows user: a
brand-new profile directory, a minimal environment (PATH limited to
`System32`, no `JAVA_HOME`, no `ROBIN_*` variables) and redirected
`USERPROFILE`/`LOCALAPPDATA`/`TEMP`. It covers:

- Command mode: `--version`, `track add`, `track list`, and library creation
  in the fresh profile.
- The real TUI through ConPTY (`pywinpty`): startup with the saved library,
  adding a track, `f` favorite, `/` search and Escape to clear, `l` record a
  listen, `h` history and Escape back, `q` quit with exit code 0.
- Persistence after the TUI exits: both tracks and the favorite state.

ConPTY output is diff-rendered, so the script reconstructs the visible
screen with a minimal VT buffer before asserting on it. On failure it dumps
the raw output and the reconstructed screen to `.pack/tui-output.txt`.

**Limitation.** This verification runs on the build machine with an isolated
fresh profile; it approximates but does not replace a clean machine. Before
a release, run the zip once on a separate pristine Windows x64 machine or
VM and confirm the TUI opens the local library.
