# Robin V0.1 terminal interface

This guide defines the shared OpenTUI shell for the local playlist, library, history, and transfer workflows. The TUI is keyboard-operated in an interactive terminal. Explicit commands continue to use their documented output conventions.

## Shell choice

Keep the four numbered destinations across the top. A permanent left rail makes every destination visible but takes columns away from track titles and the sign-in code. A menu that replaces the workspace gives a list the whole terminal but hides the other destinations and takes another keystroke. The header uses one row in either layout. At 72 columns it shows the tabs. Below 72 it shows `Robin / <view>` and the footer carries the numbered destinations. Only the playlist browser needs a second pane, starting at 100 columns.

The header names the active destination, the body identifies the collection and focused control, and the lines below the body show status and available keys. Brackets mark the active destination in the tab strip. Focus identifies the control that receives the next key. In Playlists the left pane keeps the playlist selected while the arrow and warm-gray highlight move to an entry on the right. A heart belongs to the track and persists when the cursor moves. Status text names the outcome and, on error, the next action.

## Navigation and focus

| View | First task |
| --- | --- |
| Playlists | Manage local playlists and their ordered entries. The empty view opens with focus on the import entry. |
| Library | Search tracks by title or artist. Favorites appear as marked tracks. Use the track actions to add, edit, delete, favorite, or record a listen. |
| History | Read manually recorded listens, newest first. Preserve the recorded title, artist, and time when the original track changes or is deleted. |
| Transfer | Choose a source or an export task. From an open playlist, the export entry should retain that playlist as the subject. |

Use `1` through `4` to change views outside a text field. Use arrow keys to change the focused item and Enter to open it. Tab moves between interactive regions. Escape dismisses a form, returns from a detail, or returns to the previous workspace. The footer describes the keys available in the current view. Keep focus in the current form during field validation and keep the selected record in view on back navigation or resize.

### Keys in the current client

Run `robin` without arguments in an interactive terminal to open Playlists. The local key hints describe the task and the shell footer gives the view shortcuts. Help is inline. Use `q` to quit from a workspace list and `robin --help` for explicit commands.

| Workspace | Entry, action and return |
| --- | --- |
| `1` Playlists | `n` creates a playlist and `e` renames the selected playlist. Enter saves the name. Enter on a playlist opens its entries, and Tab switches panes in the wide layout. Enter on an entry shows its full title and artist. In entries, press `a` to choose a library track and Enter to append it. Use `/` to search and PgUp or PgDn to change pages. Press `d` to delete a selected playlist or remove a selected entry, then `y` to confirm. Esc cancels an action or returns to the previous view. `r` reloads. When there are no local playlists, Enter on **Import a playlist** opens Transfer. |
| `2` Library | Focus the track list. `/` focuses title/artist search, Enter applies it, and Esc in search clears it. `a` or `e` focuses the title field for adding or editing. Enter advances to artist, then saves. Tab and Shift+Tab cycle through list, search, title and artist. Esc in the editor discards the edits. Digits and shortcut letters belong to the focused input. Esc from the list opens Playlists. |
| Library actions | `f` toggles the selected track's favorite mark. `l` records one listen for the selected track and reports the result. Both are explicit writes. `d` names the track and warns that deletion removes it from the library and all local playlists. A fresh `y` confirms that target. Esc, a selection change or leaving the list cancels the prompt. Holding `d` cannot confirm. |
| `3` History | Also entered with `h` from the Library list. Focus the event list. Each row shows the recorded title, artist and time, newest event first. Opening a track or browsing a playlist never records a listen. The empty state points to `l` in Library. In History and Library, PgUp/PgDn change pages and `r` refreshes. Esc from History returns to Library. |
| `4` Transfer | Select a music platform with Up or Down and press Enter to sign in. Use the same keys to open an account playlist. PgUp/PgDn browse track positions, `r` retries a read, `c` opens the saved sign-in confirmation, and Esc goes back. The separate `netease`, `qq-music` and `kugou` commands send playlist data to stdout and QR prompts to the interactive terminal on stderr. |

On a same-page Library refresh, keep the track by ID or use the nearest remaining index. A new page starts at the top. History reloads its current page on return and keeps the event by ID when present. Playlists restores the playlist by ID and the entry by membership ID where available. Two occurrences of the same track must remain distinguishable. Resizing from two panes to one while navigating entries keeps the entries visible. [Shell](../cli/src/tui/app.ts) · [Playlist browser](../cli/src/features/playlists/playlist-screen.ts) · [Library](../cli/src/features/library/library-screen.ts) · [History](../cli/src/features/listening-history/history-screen.ts)

### Applying the rules to new screens

- Put **All tracks / Favorites** within Library. The current screen marks favorites in the main list. The proposed filter opens on the first matching track, keeps search within that set, and explains how to return to All tracks when it is empty.
- Put rename and delete on the selected playlist, and add or remove on its entry list. Show the playlist name before saving a rename or confirming deletion. Removing an entry names its position and leaves the library track and other occurrences in place.
- In Transfer, focus the source or export task on entry. Show available actions and the reason for any unavailable provider. Keep the focused action in the local help line, including Retry or Back on errors. An open playlist can also enter Export with that playlist selected.
- When opening a picker, preview or confirmation, retain the invoking control, filter, page, selected ID and first visible row. On Back or resize, restore that context and adjust the scroll only enough to reveal the selected item. If it disappeared, use the next row at that index, then the preceding row, then the empty-state action. For example, backing out of export from entry 3 returns to occurrence 3 even if occurrence 2 names the same track. While a confirmation is pending, Esc cancels and a separate, deliberate action applies the displayed choice.

## Layout and states

- Start in Playlists. At wide sizes show the playlist list and the current playlist entries side by side. Use aligned positions, titles, and artists. Duplicate tracks are separate entries and keep their positions.
- Below the wide breakpoint, use a single pane and Enter to open the selected playlist. Start visual checks at 100×28, 80×24, and 60×20. On narrow terminals favor titles over secondary columns. Cut by display cells at a grapheme boundary and use an ellipsis. Open details for the full title and artist.
- Distinguish the active view with brackets. The active row has an arrow and a warm-gray background. Use text to name loading, empty, partial-result, success, and error states. Network and local-service failures give a way to retry. A second explicit action confirms deleting a track from the library and all playlists.
- The shell uses warm paper, graphite text, and a muted orange accent. The robin is built from terminal slashes with a gold-orange breast. Place it in open space on the empty or waiting state. Dense lists and narrow screens prioritize working data.

### Reading an ordered playlist

These sketches use synthetic records. Empty list space is omitted. At 100×28 the selected playlist supplies the heading on the right. The entry list has focus at position 1. Positions 2 and 3 remain separate entries.

```text
 Robin                                            [1 Playlists]  2 Library   3 History   4 Transfer
 ──────────────────────────────────────────────────────────────────────────────────────────────────
 Local playlists              Night Train  ·  3 tracks
                                 #  Track                                     Artist
   Rain Notes                 >  1  戴上耳机以后才听见城市另一端传来的雨声…   林间电台
   Night Train                   2  Glass Orchard                             Glass House
                                 3  Glass Orchard                             Glass House
 ↑↓ Move   Enter Open   Tab Switch pane   Esc Back   n New   r Refresh   q Quit
 ──────────────────────────────────────────────────────────────────────────────────────────────────
 1-4 Choose view
```

At 80×24 the header still has tabs, but the browser uses one pane. At 60×20 it also uses the compact header. The title gets more space in this example because the artist column moves into details.

```text
 Robin / Playlists
 ──────────────────────────────────────────────────────────
 Night Train  ·  3 tracks
 > 1  戴上耳机以后才听见城市另一端传来的雨声与远处车站缓…
   2  Glass Orchard
   3  Glass Orchard
 ↑↓ Move   Enter Details   Esc Back   r Refresh   q Quit
 ──────────────────────────────────────────────────────────
 1 Playlists  2 Library  3 History  4 Transfer
```

In the wide sketch the title has 40 cells, and in the narrow sketch it has 51. Replace control characters with spaces, measure grapheme clusters in terminal cells, and reserve one cell for `…` when a title overflows. The wide title fits 19 two-cell Chinese characters and the ellipsis in 39 cells. Pad the remaining cell before the gutter and artist column. Enter on the narrow row opens the wrapped full text below. Esc returns focus to entry 1. [Display-cell fitting](../cli/src/tui/cells.ts)

```text
 戴上耳机以后才听见城市另一端传来的雨声与远处车站缓缓驶出
 的末班列车
 林间电台
 Esc Back
```

## Transfer and sign-in

### Sign-in panel

From Transfer choose NetEase Cloud Music, QQ Music or Kugou Music. The service checks for a reusable local sign-in. Once authorized, the panel loads the account playlists and focuses the first playlist. While waiting, the panel shows the provider, scan instruction, current state, expiry and Esc Back. It polls at the interval returned by the service. After a scan, the instruction changes to **Confirm in the provider app** and the challenge stays in place.

Both sketches encode the synthetic text `ROBIN-DEMO-23`. The vertical guides in the drawings mark the edges of the light backing and sit outside the symbol. The same code appears at both sizes so its quiet zone can be compared directly. A scannable render must encode the original provider challenge, with dark charcoal-brown modules on solid warm white and an uninterrupted four-module quiet zone on every side. Keep text, focus marks and motion outside that area.

**Size the symbol before placing it.** Take the actual encoded matrix side `N` in modules. With four modules on each edge the side is `S = N + 8`. At one module per column and two module rows per terminal row, reserve `S` columns by `ceil(S / 2)` rows. Fill any unused bottom half-cell with the light color. This assumes cells about twice as tall as they are wide. Measure the component's rendered bounds if its scale or cell geometry differs and keep the modules visually square. The existing command renderer uses this half-block packing and requires terminal columns **greater than** `S` and at least `ceil(S / 2) + 2` terminal rows. On failure it asks the user to resize and rerun the command. [Command QR renderer](../cli/src/features/platform-sign-in/terminal-qr.ts)

**Standard, 80×24.** For the proposed panel, reserve one column on each side and four shell rows (header, rule, footer rule and navigation). Give the remaining 78×20 to the panel without vertical padding. A synthetic 29-module matrix needs 37×19. With a two-column gap the instructions have 39 columns and share the same 20 rows. At 100×28 the same calculation leaves 59 columns for instructions and 24 rows for the panel.

```text
 Robin                        1 Playlists   2 Library   3 History  [4 Transfer]
 ──────────────────────────────────────────────────────────────────────────────
│                                     │ QQ Music
│                                     │ Waiting for scan
│    █▀▀▀▀▀█ ▀▀▀ ▀▄▄▀█▄▄▀█ █▀▀▀▀▀█    │ Scan with the QQ Music app.
│    █ ███ █ ▀██▄  █▀▀ █▀▀ █ ███ █    │ Code expires in 01:30.
│    █ ▀▀▀ █ ▄▄ ▄ ▀▀█ ▀▀█  █ ▀▀▀ █    │
│    ▀▀▀▀▀▀▀ ▀▄▀ ▀ █▄█ █▄█ ▀▀▀▀▀▀▀    │ > Back (Esc)
│    █▄█▄▄ ▀▀ █▄▀▄██  ██  ▄ ▀ ▄█ ▀    │
│    █▀▀█▄▀▀▄▀▄ ▄ ▄ ▀ ▄ ▀  ▄ ▀ ▀██    │
│     ▄ ▀▄▀▀ ▀ ▀█▀▀ ▀█▀ ▀█  ██ ▀▀▀    │
│    ██▀▀▀ ▀▀ ▄▀▀▀▀█▄█▀█▄██▀█▄▀▄▀▀    │
│     ▄██▄▄▀▄▄▀█  ██  ██  █▀▀▀ ▄▄█    │
│    ▀▀▄▀ █▀▀█▀▀  ▄ ▀ ▄ ▀  ▄▀▀▄▄▄▀    │
│    ▀▀▀ ▀ ▀▀█ █▀█▀ ▀█▀ ▀█▀▀▀█▄       │
│    █▀▀▀▀▀█ ▀█▄▀▀▀█▄█▀███ ▀ ██▄ ▄    │
│    █ ███ █  █▀  ██  ██ ███▀▀█  ▀    │
│    █ ▀▀▀ █ ▀  ▄▀█▄▀ ▄ ▄ ▀▀█ █▄▀█    │
│    ▀▀▀▀▀▀▀ ▀     ▀▀▀▀ ▀▀ ▀▀▀▀ ▀▀    │
│                                     │
│                                     │

 ──────────────────────────────────────────────────────────────────────────────
 1-4 Choose view
```

**Narrow, 60×26.** Stack the instructions above the symbol and the action below it. The 58×22 body spends two rows on provider, state, expiry and instruction, and one on Back. The remaining 58×19 fits the same 37×19 symbol exactly in height.

```text
 Robin / Transfer
 ──────────────────────────────────────────────────────────
 QQ Music   Waiting for scan   Expires in 01:30
 Scan with the QQ Music app.
│                                     │
│                                     │
│    █▀▀▀▀▀█ ▀▀▀ ▀▄▄▀█▄▄▀█ █▀▀▀▀▀█    │
│    █ ███ █ ▀██▄  █▀▀ █▀▀ █ ███ █    │
│    █ ▀▀▀ █ ▄▄ ▄ ▀▀█ ▀▀█  █ ▀▀▀ █    │
│    ▀▀▀▀▀▀▀ ▀▄▀ ▀ █▄█ █▄█ ▀▀▀▀▀▀▀    │
│    █▄█▄▄ ▀▀ █▄▀▄██  ██  ▄ ▀ ▄█ ▀    │
│    █▀▀█▄▀▀▄▀▄ ▄ ▄ ▀ ▄ ▀  ▄ ▀ ▀██    │
│     ▄ ▀▄▀▀ ▀ ▀█▀▀ ▀█▀ ▀█  ██ ▀▀▀    │
│    ██▀▀▀ ▀▀ ▄▀▀▀▀█▄█▀█▄██▀█▄▀▄▀▀    │
│     ▄██▄▄▀▄▄▀█  ██  ██  █▀▀▀ ▄▄█    │
│    ▀▀▄▀ █▀▀█▀▀  ▄ ▀ ▄ ▀  ▄▀▀▄▄▄▀    │
│    ▀▀▀ ▀ ▀▀█ █▀█▀ ▀█▀ ▀█▀▀▀█▄       │
│    █▀▀▀▀▀█ ▀█▄▀▀▀█▄█▀███ ▀ ██▄ ▄    │
│    █ ███ █  █▀  ██  ██ ███▀▀█  ▀    │
│    █ ▀▀▀ █ ▀  ▄▀█▄▀ ▄ ▄ ▀▀█ █▄▀█    │
│    ▀▀▀▀▀▀▀ ▀     ▀▀▀▀ ▀▀ ▀▀▀▀ ▀▀    │
│                                     │
│                                     │
 > Back (Esc)
 ──────────────────────────────────────────────────────────
 1 Playlists  2 Library  3 History  4 Transfer
```

**Narrow, 60×20.** The same arrangement has only 13 rows for the symbol. Replace the whole symbol with guidance. Blank body rows are omitted in this sketch.

```text
 Robin / Transfer
 ──────────────────────────────────────────────────────────
 QQ Music   Waiting for scan   Expires in 01:30
 Code needs 37 columns x 19 rows. Available here: 58 x 13.
 At this width, resize to at least 26 rows.
 > Back (Esc)
 ──────────────────────────────────────────────────────────
 1 Playlists  2 Library  3 History  4 Transfer
```

On resize, measure again using the current challenge, including any rows consumed by wrapped labels or actions. Use side-by-side placement when both the symbol and its instructions fit, and the compact stack on narrow screens. Keep the full quiet zone visible in one frame. If either dimension is short, show the required and available sizes and keep Back reachable. Growing the window redraws a still-valid code without starting another session.

Expiry replaces the code with **Code expired** and focuses **Retry**. On failure, name the problem and offer Retry and Esc Back. Enter on Retry ends the old attempt and requests a fresh challenge. Back stops polling, closes the local attempt and returns focus to the same provider. Switching workspaces also closes an unfinished attempt. **Clear saved sign-in** identifies the provider and asks for confirmation before clearing its local credential. Credentials stay with the service. The interactive panel, its resize behavior and real phone scans belong to the sign-in feature. [Sign-in architecture](ARCHITECTURE.md) · [Current command flow](../cli/src/features/platform-sign-in/provider-command.ts)

### Import review and file export

In Playlists, press `x` on a playlist or one of its entries to export that playlist.
You can also choose **Export local playlist** in Transfer and select the playlist there.
Enter a destination path, review the name and entry count, and press `y` to save.
If the file exists, press `r` to replace it or Esc to edit the path.
In the receiving library, choose **Open Robin JSON file** in Transfer and enter its path.
The file opens in the same ordered import preview as an account playlist. Esc returns to
the path field. Press `i`, select **Confirm import** and press Enter to save the copy.
After success, Enter opens its local entries.

In Transfer, sign in and open an account playlist. Press Enter on a complete read to preview an ordered copy in the local library. On an incomplete read, Enter retries and `p` previews the available entries with the provider warning. The plan lists every source position and its proposed action. Use the arrows or PgUp/PgDn to browse, then Enter to inspect the reason, source metadata and any proposed match. Esc returns from details to the plan. Esc in the plan cancels and restores the selected track. Opening, browsing and cancelling this preview only read local data.

In the plan, Space changes the selected row's decision. Uncertain rows start skipped.
Press `i` to review the ordered copy and counts. **Back to review** is selected first.
Press Down or Tab to select **Confirm import**, then Enter to save. On success, Enter
opens the local playlist. After a stale preview, Enter requests a fresh comparison.
After a connection failure, Enter retries the same confirmation.

The following design also describes additional playlist choices.

1. **Choose the input.** Open a Robin JSON v1 file, or sign in and select an account playlist. Keep the source name and playlist name visible. For a platform read, show retrieved and expected counts where known. For example, **Night Train · 60 of 84 entries · page 3 failed** offers Retry first. A separate **Review 60 available entries** action carries the partial-result warning into review. Opening a file, selecting a playlist or accepting a partial read leaves the library untouched.
2. **Review the changes.** Show the destination library and counts for new tracks, duplicates, uncertain matches and invalid entries. Open a group to inspect a row, the proposed local match and any conflicting fields or validation reason. Reuse a reliable match, resolve or skip uncertain records, and exclude invalid ones. Offer an ordered copy, skip, or append missing tracks to a selected playlist. Show the resulting entry order, including repetitions. Esc from a row returns to its group. Cancelling the preview discards the staged decisions.
3. **Confirm the local write.** Summarize the source, partial warning if any, destination playlist, track changes, skipped records and playlist action together. Focus **Back to review** first. Move to **Confirm import** and press Enter to commit the accepted changes in one transaction. Report success only after the service returns its result and offer **Open local playlist**. A stale preview requires a refresh and a new review. Retrying the identical successful commit returns the stored result.
4. **Export a playlist.** From an open local playlist carry its identity into Export. From Transfer choose the playlist first. Review its name, number of entries and local destination path, then confirm the file write. Confirm replacement if the path already exists. Report the saved path or let the user correct it on error. The V0.1 sharing destination is a **Robin JSON v1 file** containing only the selected playlist and its associated track metadata. Platform destinations for writes are outside V0.1. The recipient opens the file in a separate library and uses the same preview and confirmation to preserve the name, order and repetitions. [Product requirements](PRD.md#playlist-management-and-sharing) · [Transfer architecture](ARCHITECTURE.md#4-import-export-and-sharing)

## Motion

The shell introduces the orange hatch briefly. While the empty playlist view is still waiting after about half a second, the robin closes and reopens its eye. Keep the mascot in place while the first playlist is named. After saving, the confirmation appears beside the playlist and the robin dips its head once without shifting its feet. The mascot stays perched until the next action. On normal exit the robin crouches, turns, and alternates wing positions as it rises across the terminal cells for about 0.7 seconds. The exit animation finishes before releasing the renderer. Keep Ctrl+C available for immediate interruption.

Navigation changes the view and focus immediately. The orange marker slides along the rule for about 0.2 seconds, leaving a short, lighter trail as it moves. Tab positions stay fixed, and rapid input retargets the marker from its current position. Set `ROBIN_REDUCE_MOTION=1` to use static feedback. Compact terminals show the active view in the title and omit the bird when it cannot fit.

The import confirmation may reuse the nod after the API confirms the write. Show the success message and action right away. Keep the QR render and its margin clear of any decorative animation.

## Design review and runtime checks

For [#23](https://github.com/LING71671/Robin/issues/23), walk the sketches with the keyboard actions shown. Review the header and pane choices, identify which row will receive the next action, follow Back to the same playlist occurrence, and locate the last opportunity to cancel an import. Check that both QR layouts reserve the quiet zone and expose Back when the code cannot fit. Agreement on these choices belongs in the design review.

| Feature work | Runtime evidence |
| --- | --- |
| Shell and library entry [#5](https://github.com/LING71671/Robin/issues/5), [#8](https://github.com/LING71671/Robin/issues/8), track actions [#10](https://github.com/LING71671/Robin/issues/10) | Open the interactive shell, navigate by keyboard, enter digits in fields, and verify search, favorite state, validation and deletion against the local service. |
| Ordered playlists [#11](https://github.com/LING71671/Robin/issues/11) and manual history [#12](https://github.com/LING71671/Robin/issues/12) | Resize with a repeated entry focused, read a long title in full, return to the same occurrence and verify saved order after restart. Record a listen and verify the historical snapshot after a track edit or deletion. |
| Provider access [#9](https://github.com/LING71671/Robin/issues/9), OpenTUI sign-in [#13](https://github.com/LING71671/Robin/issues/13) and playlist reads [#14](https://github.com/LING71671/Robin/issues/14) | Scan a real code displayed in the target terminal with the provider app. Exercise resize, expiry, retry, cancel, saved sign-in after restart and clearing the credential. Read an authorized multi-page playlist in order and surface an incomplete read. |
| Preview [#15](https://github.com/LING71671/Robin/issues/15) and commit [#16](https://github.com/LING71671/Robin/issues/16) | Compare the library before and after cancelling review. Confirm the chosen changes once, retry that commit and refresh a stale preview. |
| File sharing [#4](https://github.com/LING71671/Robin/issues/4), [#17](https://github.com/LING71671/Robin/issues/17) and release [#19](https://github.com/LING71671/Robin/issues/19) | Export the selected playlist and import it into an independent library. Compare names, entries and order. From a clean installation verify import for all three required providers. |
