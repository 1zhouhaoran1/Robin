# Robin

Robin is a local-first personal music library for the terminal. An OpenTUI client talks to a local Kotlin REST service that stores the library in SQLite. See the [product requirements](docs/PRD.md), the [architecture](docs/ARCHITECTURE.md) and the [local API](docs/API.md).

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
