# Robin V0.1 Project Layout

The repository contains a TypeScript CLI package and a Kotlin service module. The CLI sends HTTP requests to the local service using the contract in `openapi/robin-v1.yaml`.

## Target layout

The tree includes files and directories planned for V0.1. The workspace setup in [#5](https://github.com/LING71671/Robin/issues/5) adds the build files and entry points.

```text
Robin/
|-- AGENT.md
|-- README.md
|-- .gitignore
|-- settings.gradle.kts
|-- gradlew
|-- gradlew.bat
|-- gradle/
|   `-- wrapper/
|-- cli/
|   |-- package.json
|   |-- pnpm-lock.yaml
|   |-- tsconfig.json
|   |-- src/
|   |   |-- main.ts
|   |   |-- api/
|   |   |   |-- client.ts
|   |   |   |-- tracks.ts
|   |   |   `-- platform-sessions.ts
|   |   |-- runtime/
|   |   |   `-- local-service.ts
|   |   |-- tui/
|   |   |   |-- app.ts
|   |   |   `-- components/
|   |   `-- features/
|   |       |-- library/
|   |       |-- playlists/
|   |       |-- listening-history/
|   |       |-- platform-sign-in/
|   |       |   |-- sign-in-screen.ts
|   |       |   `-- sign-in-state.ts
|   |       `-- playlist-transfer/
|   `-- test/
|       |-- api/
|       `-- features/
|-- server/
|   |-- build.gradle.kts
|   `-- src/
|       |-- main/
|       |   |-- kotlin/
|       |   |   `-- <base-package>/
|       |   |       |-- RobinApplication.kt
|       |   |       |-- bootstrap/
|       |   |       |-- http/
|       |   |       |-- tracks/
|       |   |       |-- playlists/
|       |   |       |-- history/
|       |   |       |-- transfer/
|       |   |       `-- platforms/
|       |   |           |-- sessions/
|       |   |           |-- credentials/
|       |   |           `-- providers/
|       |   `-- resources/
|       |       |-- application.yaml
|       |       `-- db/
|       |           `-- migration/
|       `-- test/
|           |-- kotlin/
|           `-- resources/
|               `-- fixtures/
|-- openapi/
|   `-- robin-v1.yaml
|-- docs/
|   |-- PRD.md
|   |-- ARCHITECTURE.md
|   |-- API.md
|   `-- PROJECT_LAYOUT.md
`-- .github/
    `-- workflows/
        |-- ci.yml
        `-- release.yml
```

## CLI

| Path | Responsibility |
| --- | --- |
| `cli/src/main.ts` | Route terminal launches and explicit CLI commands. |
| `cli/src/api/` | Call the local API and handle HTTP errors and connection failures. Keep request and response types with the relevant API calls. |
| `cli/src/runtime/` | Start and stop the Kotlin process and handle the port and token for the current launch. |
| `cli/src/tui/` | Host OpenTUI navigation and components shared by multiple views. |
| `cli/src/features/` | Keep each feature's screens and view state together. |
| `cli/test/` | Verify the HTTP client and feature interactions with synthetic data. |

Run TypeScript with Bun and manage dependencies and the lockfile with pnpm in `cli/`.

## Kotlin service

| Path under the base package | Responsibility |
| --- | --- |
| `bootstrap/` | Configure loopback binding, startup handshake, service lifecycle and local API token validation. |
| `http/` | Define shared HTTP configuration and error responses. |
| `tracks/`, `playlists/`, `history/` | Keep each feature's endpoints, business rules and SQLite access together. Track favorites belong to `tracks/`. |
| `transfer/` | Handle Robin JSON import and export, preview, duplicate matching and commit. |
| `platforms/sessions/` | Manage sign-in state, status checks, cancellation and expiry. |
| `platforms/credentials/` | Load, save and clear platform credentials using the storage described in the [architecture](ARCHITECTURE.md). |
| `platforms/providers/` | Implement each validated platform's authorization flow, playlist pagination and metadata mapping. |

The root Gradle Wrapper builds the `:server` module declared in `settings.gradle.kts`. Keep Flyway migrations in `server/src/main/resources/db/migration/`. Put service tests in `server/src/test/kotlin/` and synthetic fixtures in `server/src/test/resources/fixtures/`. The SQLite library and saved credentials live in the user's local Robin application data directory.

## Work items

- [#5](https://github.com/LING71671/Robin/issues/5) sets up the Gradle build, CLI package, entry points and initial CI.
- [#9](https://github.com/LING71671/Robin/issues/9) validates platform sign-in, pagination and field mapping for the provider adapters.
- [#13](https://github.com/LING71671/Robin/issues/13) places the QR panel in `cli/src/features/platform-sign-in/`. Its HTTP calls belong in `cli/src/api/`, with contracts in `openapi/` and session handling in the Kotlin service.
