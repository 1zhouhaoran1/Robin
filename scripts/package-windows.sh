#!/usr/bin/env bash
# Build the self-contained Windows x64 package (issue #18) from the current
# checkout, then verify the distribution artifact against a fresh user profile.
#
# Run from Git Bash on Windows. Requirements:
#   - JDK 21 (JAVA_HOME set, or jlink on PATH) for the service build and runtime
#   - Bun >= 1.4 on PATH to compile the client
#   - Python (`py` by default, override with PYTHON=...) with pywinpty for verification
#
# Output: .pack/robin-win-x64/ and .pack/robin-win-x64.zip (both Git-ignored).
set -euo pipefail
cd "$(dirname "$0")/.."

PY="${PYTHON:-py}"
if [[ -n "${JAVA_HOME:-}" ]]; then
  JLINK="$JAVA_HOME/bin/jlink"
else
  JLINK="$(command -v jlink || true)"
fi
if [[ -z "$JLINK" || ! -x "$JLINK" ]]; then
  echo "jlink not found. Set JAVA_HOME to a JDK 21 installation or put jlink on PATH." >&2
  exit 1
fi

# Modules the service needs at runtime (Spring Boot webmvc, validation, JDBC,
# Flyway, SQLite, JNA). Verified by the clean-profile check below.
MODULES="java.base,java.logging,java.sql,java.naming,java.management,java.instrument,java.desktop,java.xml,java.net.http,java.security.jgss,java.transaction.xa,java.scripting,jdk.unsupported,jdk.crypto.ec,jdk.crypto.cryptoki,jdk.zipfs"

echo "== service jar =="
./gradlew :server:bootJar -x test --console=plain -q

echo "== compiled CLI =="
(cd cli && bun build --compile src/main.ts --outfile dist/robin.exe)

echo "== trimmed Java runtime =="
rm -rf .pack/runtime .pack/robin-win-x64
"$JLINK" --add-modules "$MODULES" --strip-debug --no-header-files --no-man-pages --compress=zip-6 --output .pack/runtime

echo "== assemble =="
P=.pack/robin-win-x64
mkdir -p "$P"
cp cli/dist/robin.exe server/build/libs/robin-server.jar "$P/"
cp -r .pack/runtime "$P/runtime"
cat > "$P/robin.cmd" <<'CMD'
@echo off
rem Robin launcher: always uses the bundled service archive and Java runtime.
setlocal
set "ROBIN_SERVER_JAR=%~dp0robin-server.jar"
set "ROBIN_JAVA=%~dp0runtime\bin\java.exe"
"%~dp0robin.exe" %*
endlocal & exit /b %ERRORLEVEL%
CMD
cat > "$P/README.txt" <<'TXT'
Robin V0.1 package (Windows x64)
================================

Runtime prerequisites: Windows 10/11 x64 only. No Java, Bun or Node.js
installation is required; everything is bundled. Run robin.cmd from a
terminal (Windows Terminal, cmd or PowerShell); the interactive TUI needs
a real console.

Usage:
  robin.cmd                 Open the TUI
  robin.cmd track list      List saved tracks as JSON
  robin.cmd track add "Title" "Artist"
  robin.cmd --help          All commands

The library is created on first run at %LOCALAPPDATA%\Robin\robin.db.
Set ROBIN_LIBRARY_PATH to keep it elsewhere. Uninstall: delete this folder
and %LOCALAPPDATA%\Robin.
TXT
{
  echo ""
  echo "Source: $(git remote get-url upstream 2>/dev/null || git remote get-url origin) at $(git rev-parse --short HEAD) ($(date -u +%Y-%m-%d))."
} >> "$P/README.txt"

echo "== zip (the distribution artifact) =="
rm -f .pack/robin-win-x64.zip
# GNU tar in Git Bash silently writes a plain tar for .zip names; use Python's zipfile.
"$PY" -c "import shutil; shutil.make_archive(r'.pack/robin-win-x64', 'zip', root_dir='.pack', base_dir='robin-win-x64')"
"$PY" -c "import zipfile; z = zipfile.ZipFile(r'.pack/robin-win-x64.zip'); bad = z.testzip(); assert bad is None, bad; print('zip ok,', len(z.namelist()), 'entries')"

echo "== verify: extract the zip into a spaced+CJK path, clean profile, ConPTY TUI =="
"$PY" scripts/verify-windows-package.py .pack/robin-win-x64.zip
echo "done: .pack/robin-win-x64.zip"