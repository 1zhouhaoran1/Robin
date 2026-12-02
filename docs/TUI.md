# Robin V0.1 terminal interface

This guide defines the shared OpenTUI shell for the local playlist, library, history, and transfer workflows. The TUI is keyboard-operated in an interactive terminal. Explicit commands continue to use their documented output conventions.

## Navigation and focus

| View | First task |
| --- | --- |
| Playlists | Browse local playlists, open a playlist in saved order, or create one. The empty view opens with focus on the import entry. |
| Library | Search tracks by title or artist. Favorites appear as marked tracks. Use the track actions to add, edit, delete, favorite, or record a listen. |
| History | Read manually recorded listens, newest first. Preserve the recorded title, artist, and time when the original track changes or is deleted. |
| Transfer | Choose a source or an export task. From an open playlist, the export entry should retain that playlist as the subject. |

Use `1` through `4` to change views outside a text field. Use arrow keys to change the focused item and Enter to open it. Tab moves between interactive regions. Escape dismisses a form, returns from a detail, or returns to the previous workspace. The footer describes the keys available in the current view. Keep focus in the current form during field validation and keep the selected record in view on back navigation or resize.

The implemented first pass connects the playlist browser and creation form to the ordered local playlist API. Library and History use their existing workflows. The Transfer view currently points to the available NetEase command. Interactive platform sign-in, import review, and file export have separate feature work.

## Layout and states

- Start in Playlists. At wide sizes show the playlist list and the current playlist entries side by side. Use aligned positions, titles, and artists. Duplicate tracks are separate entries and keep their positions.
- Below the wide breakpoint, use a single pane and Enter to open the selected playlist. Start visual checks at 100×28, 80×24, and 60×20. On narrow terminals favor titles over secondary columns. Cut by display cells at a grapheme boundary and use an ellipsis. Open details for the full title and artist.
- Distinguish the active view with brackets. The active row has an arrow and a warm-gray background. Use text to name loading, empty, partial-result, success, and error states. Network and local-service failures give a way to retry. A second explicit action confirms deleting a track from the library and all playlists.
- The shell uses warm paper, graphite text, and a muted orange accent. The robin is built from terminal slashes with a gold-orange breast. Place it in open space on the empty or waiting state. Dense lists and narrow screens prioritize working data.

## Transfer and sign-in

An import starts with a Robin JSON v1 file or a supported platform. NetEase Cloud Music, QQ Music, and Kugou Music are V0.1 release requirements. Show current provider availability. For a platform session, display the source, sign-in state, expiry or errors, and the cancel and retry controls. Keep the QR module grid static and square. Render dark charcoal-brown modules on a solid warm-white background with a quiet zone at least four modules wide. When a QR code cannot fit, show a resize hint and a way back. Verify real scans in the target terminal.

After the user chooses an account playlist, show available counts while reading. If a page fails, show that the results are partial and expose retry before offering to accept the partial set. Preview the changes by category and require explicit confirmation before any import write. Completion offers the resulting local playlist. Export shows the current playlist and destination path. The Robin JSON v1 round trip preserves the playlist name, track order, and intentional repetitions between independent local libraries.

## Motion

The shell introduces the orange hatch briefly. While the empty playlist view is still waiting after about half a second, the robin closes and reopens its eye. Keep the mascot in place while the first playlist is named. After saving, the confirmation appears beside the playlist and the robin dips its head once without shifting its feet. The mascot stays perched until the next action. On normal exit the robin crouches, turns, and alternates wing positions as it rises across the terminal cells for about 0.7 seconds. The exit animation finishes before releasing the renderer. Keep Ctrl+C available for immediate interruption.

Navigation changes the view and focus immediately. The orange marker slides along the rule for about 0.2 seconds, leaving a short, lighter trail as it moves. Tab positions stay fixed, and rapid input retargets the marker from its current position. Set `ROBIN_REDUCE_MOTION=1` to use static feedback. Compact terminals show the active view in the title and omit the bird when it cannot fit.

The import confirmation may reuse the nod after the API confirms the write. Show the success message and action right away. Keep the QR render and its margin clear of any decorative animation.
