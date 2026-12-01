# Robin Development Guidelines

## Privacy

- Store the music library, favorites, playlists, and listening history on the user's device. Sharing or exporting a playlist is an explicit user action.
- Logs, exports, screenshots, and test fixtures contain only the information needed for their purpose, with credentials and account identifiers removed.
- Use GitHub handles for public attribution and synthetic playlist data for examples and bug reports.
- Keep Chinese team notes and private drafts in a local, Git-ignored `.private/` directory. Check Issue and PR text, diffs, commit metadata, and attachments before publishing. Keep real names, personal email addresses, music-platform account identifiers, credentials, and private records out of public contributions.

## Pull Requests

- Contributors fork the repository, start a topic branch from the current upstream `main`, and open a pull request to upstream `main`. The branch protection rules apply to administrators and require at least one approval from an eligible reviewer.
- Keep each pull request focused on one reviewable change. Link its Issue when applicable. Describe the change and how it was verified, including checks that could not be run.
- The repository owner reviews contributor PRs against the Issue's acceptance criteria and records approval using GitHub's **Approve** review action. The owner merges the PR once the required checks pass and review feedback is resolved.
- Write repository documents, Issues, PRs, and commit messages in English. Use Conventional Commits, such as `docs: add development guidelines`.

## Issues

The current delivery milestone is `v0.1`. Use it for work the team has agreed to deliver in V0.1. Record unresolved scope as a decision or research Issue. Keep later releases in the backlog.

- Give each Issue one reviewable outcome. Write its scope, observable acceptance criteria, and dependencies using Issue numbers.
- Claim work by commenting on the Issue, for example `I'll take this.` The comment records who has claimed it.
- Apply one wave label and one type label. Use `enhancement`, `bug`, `documentation`, or `research` for the type. Work with satisfied dependencies can proceed in parallel.
- Link the implementation PR to the Issue. Close the Issue when its acceptance criteria are met.

| Wave | Outcome |
| --- | --- |
| `wave:1` | Agree on V0.1 scope and the first OpenAPI contract. Verify that OpenTUI can call the local Kotlin API to save and retrieve a track. |
| `wave:2` | Deliver the local library, favorites, ordered playlists, and listening history. Verify data persistence after restart. |
| `wave:3` | Deliver in-terminal QR sign-in, playlist selection, preview, and local import for the platforms agreed for V0.1. Verify the agreed export and sharing workflows. |
| `wave:4` | Run V0.1 acceptance checks from a clean install and prepare the release package and demo instructions. |
