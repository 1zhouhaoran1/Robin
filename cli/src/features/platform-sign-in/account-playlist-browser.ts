import { playlistEntryCount } from "../../api/playlists";
import { LocalApiProblem, requestFailureMessage } from "../../api/client";
import type { ProviderPlaylist, ProviderPlaylistsApi, ProviderPlaylistTracks } from "../../api/provider-playlists";
import type { MusicPlatform } from "../../api/provider-sign-in";
import { palette } from "../../tui/theme";
import { createImportReview } from "./import-preview";

type TracksPage = { kind: "tracks"; playlist: ProviderPlaylist; result: ProviderPlaylistTracks };

type Page =
  | { kind: "loading"; playlist?: ProviderPlaylist }
  | { kind: "playlists" }
  | TracksPage
  | { kind: "preparing"; source: TracksPage }
  | { kind: "preview-error"; source: TracksPage; message: string }
  | { kind: "review"; source: TracksPage; view: ReturnType<typeof createImportReview> }
  | { kind: "error"; playlist?: ProviderPlaylist; message: string; action: "sign-in" | "back" | "retry" };

type Line = { text: string; color?: string };

export function createAccountPlaylistBrowser(api: ProviderPlaylistsApi, repaint: () => void, renewSignIn: () => void, openPlaylist: (id: string) => void) {
  let session: string | undefined;
  let platform: MusicPlatform;
  let request: AbortController | undefined;
  let playlists: readonly ProviderPlaylist[] = [];
  let playlistIndex = 0;
  let trackIndex = 0;
  let pageSize = 1;
  let page: Page = { kind: "loading" };

  function abortRead() {
    request?.abort();
    request = undefined;
  }

  async function read(playlist?: ProviderPlaylist) {
    if (!session) return;
    abortRead();
    const current = new AbortController();
    request = current;
    const signal = AbortSignal.any([current.signal, AbortSignal.timeout(180_000)]);
    page = { kind: "loading", playlist };
    repaint();
    try {
      if (playlist) {
        const result = await api.tracks(session, playlist.id, signal);
        if (request === current) {
          trackIndex = 0;
          page = { kind: "tracks", playlist, result };
        }
      } else {
        const oldSelection = playlists[playlistIndex]?.id;
        const result = await api.list(session, signal);
        if (request === current) {
          playlists = result.items;
          playlistIndex = Math.max(0, playlists.findIndex((item) => item.id === oldSelection));
          page = { kind: "playlists" };
        }
      }
    } catch (error) {
      if (request !== current) return;
      const signInRequired = error instanceof LocalApiProblem &&
        (error.type === "urn:robin:problem:provider-sign-in-required" || error.type === "urn:robin:problem:provider-session-not-found");
      const message = signInRequired ? "The platform session ended."
        : requestFailureMessage(error, playlist ? "Could not read the playlist entries." : "Could not load account playlists.");
      const missing = playlist && error instanceof LocalApiProblem && error.type === "urn:robin:problem:playlist-not-found";
      page = { kind: "error", playlist, message, action: signInRequired ? "sign-in" : missing ? "back" : "retry" };
    } finally {
      if (request === current) {
        request = undefined;
        repaint();
      }
    }
  }

  async function preview(source: TracksPage) {
    abortRead();
    const current = new AbortController();
    request = current;
    page = { kind: "preparing", source };
    repaint();
    try {
      const plan = await api.preview(platform, source.result.items, AbortSignal.any([current.signal, AbortSignal.timeout(30_000)]));
      if (request === current) page = { kind: "review", source, view: createImportReview(source.playlist, source.result, plan, {
        commit: api.commit, repaint, refresh: () => void preview(source), openPlaylist,
      }) };
    } catch (error) {
      if (request === current) {
        page = { kind: "preview-error", source, message: requestFailureMessage(error, "Could not prepare the import preview.") };
      }
    } finally {
      if (request === current) {
        request = undefined;
        repaint();
      }
    }
  }

  function lines(width: number, height: number): Line[] {
    const back = { text: "Esc Back", color: palette.muted };
    switch (page.kind) {
      case "review": return page.view.lines(width, height);
      case "preparing": return [{ text: "Comparing with your library…" }, { text: "Esc Cancel" }];
      case "preview-error": return [...warningLines(page.message, width, height - 1),
        { text: "Enter Retry  Esc Back" }];
      case "loading":
        return page.playlist ? [{ text: page.playlist.name }, { text: "Reading playlist entries…" }, back]
          : [{ text: "Signed in.", color: palette.positive }, { text: "Loading account playlists…" }, back];
      case "error":
        return [
          { text: page.playlist?.name ?? "Account playlists" },
          ...warningLines(page.message, width, height - 2),
          { text: page.action === "sign-in" ? "Enter Sign in  Esc Back"
            : page.action === "back" ? "Esc Back to playlists  Enter Retry" : "Enter Retry  Esc Back", color: palette.accent },
        ];
      case "playlists": {
        const help = { text: "↑/↓ Choose  Enter Read  r Reload  c Clear  Esc Back", color: palette.muted };
        pageSize = Math.max(1, height - 3);
        if (playlists.length === 0) {
          return [{ text: "Signed in.", color: palette.positive }, { text: "No account playlists." },
            { text: "r Reload  c Clear sign-in  Esc Back", color: palette.muted }];
        }
        const offset = windowStart(playlistIndex, pageSize, playlists.length);
        return [
          { text: "Signed in.  Account playlists", color: palette.positive },
          { text: `${playlistIndex + 1} of ${playlists.length} playlists`, color: palette.muted },
          ...playlists.slice(offset, offset + pageSize).map((item, index) => {
            const selected = offset + index === playlistIndex;
            return {
              text: (selected ? "> " : "  ") + item.name + (item.trackCount === null ? "" : `  ·  ${playlistEntryCount(item.trackCount)}`),
              color: selected ? palette.accent : palette.ink,
            };
          }),
          help,
        ];
      }
      case "tracks": {
        const { playlist, result } = page;
        const warnings = result.complete ? [] : warningLines(result.warning?.message ?? "Some playlist entries could not be read.", width, height - 4);
        pageSize = Math.max(1, height - 3 - warnings.length);
        const offset = windowStart(trackIndex, pageSize, result.items.length);
        const count = result.complete ? playlistEntryCount(result.total)
          : `Incomplete playlist · ${result.items.length} of ${playlistEntryCount(result.total)}`;
        return [
          { text: playlist.name, color: palette.accent },
          { text: count, color: result.complete ? palette.muted : palette.problem },
          ...warnings,
          ...result.items.slice(offset, offset + pageSize).map((track, index) => ({
            text: `${offset + index === trackIndex ? "> " : "  "}${offset + index + 1}. ${track.title}`
              + (track.artists.length > 0 ? "  ·  " + track.artists.join(", ") : ""),
            color: offset + index === trackIndex ? palette.accent : palette.ink,
          })),
          { text: result.complete ? "Enter Preview import  r Retry  ↑/↓ Move  Esc Back"
            : "Enter Retry  p Preview import  Esc Back", color: palette.muted },
        ];
      }
    }
  }

  function key(name: string): boolean {
    if (page.kind === "review" && page.view.key(name)) {
      repaint();
      return true;
    }
    if ("source" in page) {
      if (name === "escape") {
        abortRead();
        page = page.source;
      } else if (page.kind === "preview-error" && name === "return") void preview(page.source);
      else return false;
    } else if (name === "escape" && page.kind !== "playlists" && page.playlist) {
      abortRead();
      page = { kind: "playlists" };
    } else if (page.kind === "error" && (name === "return" || name === "r")) {
      if (page.action === "sign-in") renewSignIn();
      else void read(page.playlist);
    } else if (page.kind === "playlists" && name === "r") {
      void read();
    } else if (page.kind === "playlists" && name === "return") {
      const playlist = playlists[playlistIndex];
      if (playlist) void read(playlist);
    } else if (page.kind === "tracks" && (name === "r" || (name === "return" && !page.result.complete))) {
      void read(page.playlist);
    } else if (page.kind === "tracks" && (name === "p" || name === "return")) {
      void preview(page);
    } else if (page.kind === "tracks" || page.kind === "playlists") {
      const step = name === "up" ? -1 : name === "down" ? 1 : name === "pageup" ? -pageSize : name === "pagedown" ? pageSize : 0;
      if (step === 0) return false;
      if (page.kind === "playlists") playlistIndex = moveIndex(playlistIndex, step, playlists.length);
      else trackIndex = moveIndex(trackIndex, step, page.result.items.length);
    } else return false;
    repaint();
    return true;
  }

  return {
    lines, key,
    open(id: string, selectedPlatform: MusicPlatform) {
      platform = selectedPlatform;
      session = id;
      void read();
    },
    stop() {
      if (page.kind === "review") page.view.stop();
      abortRead();
      session = undefined;
      playlists = [];
      playlistIndex = 0;
      trackIndex = 0;
      page = { kind: "loading" };
    },
  };
}

function windowStart(index: number, size: number, count: number): number {
  return Math.min(Math.floor(index / size) * size, Math.max(0, count - size));
}

function moveIndex(index: number, delta: number, count: number): number {
  return Math.max(0, Math.min(count - 1, index + delta));
}

function warningLines(message: string, width: number, limit: number): Line[] {
  if (width < 1 || limit < 1) return [];
  const lines: Line[] = [];
  let line = "";
  for (const word of message.trim().split(/\s+/u)) {
    if (line && Bun.stringWidth(line + " " + word) > width) {
      lines.push({ text: line, color: palette.problem });
      if (lines.length === limit) return lines;
      line = word;
    } else line += (line ? " " : "") + word;
  }
  if (line) lines.push({ text: line, color: palette.problem });
  return lines;
}
