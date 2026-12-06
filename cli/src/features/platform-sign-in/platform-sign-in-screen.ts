import { bg, BoxRenderable, fg, StyledText, TextRenderable, type CliRenderer, type TextChunk } from "@opentui/core";
import { requestFailureMessage } from "../../api/client";
import { providerNames, type MusicPlatform, type ProviderSignInApi, type WaitingProviderSession } from "../../api/provider-sign-in";
import type { ProviderPlaylistsApi } from "../../api/provider-playlists";
import type { Playlist, PlaylistsApi } from "../../api/playlists";
import { createFileScreen } from "../playlist-files/file-screen";
import { fitCells } from "../../tui/cells";
import { palette } from "../../tui/theme";
import { createAccountPlaylistBrowser } from "./account-playlist-browser";
import { endProviderSession, signInToProvider } from "./sign-in-flow";
import { createTerminalQr } from "./terminal-qr";

const platforms: readonly MusicPlatform[] = ["netease", "qq-music", "kugou"];

type Page =
  | { kind: "picker"; notice?: string }
  | { kind: "file" }
  | { kind: "connecting" }
  | { kind: "waiting"; session: WaitingProviderSession; code: ReturnType<typeof createTerminalQr> }
  | { kind: "authorized"; id: string }
  | { kind: "retry"; title: string; detail: string }
  | { kind: "confirm-clear"; confirm: boolean }
  | { kind: "clearing" };

const back = "> Back (Esc)";
const colorCell = (topDark: boolean, bottomDark: boolean) =>
  fg(topDark ? palette.ink : palette.paper)(bg(bottomDark ? palette.ink : palette.paper)("▀"));

export function createPlatformSignInScreen(renderer: CliRenderer, api: ProviderSignInApi | undefined, playlists: ProviderPlaylistsApi | undefined,
  openPlaylist: (id: string) => void, local?: PlaylistsApi, returnToPlaylists?: () => void, setNavigationVisible?: (visible: boolean) => void) {
  const root = new BoxRenderable(renderer, {
    id: "transfer-screen", width: "100%", height: "100%", flexDirection: "column", paddingLeft: 1, paddingRight: 1,
  });
  const view = new TextRenderable(renderer, {
    id: "transfer-panel", width: "100%", height: "100%", wrapMode: "none", fg: palette.ink,
  });
  root.add(view);

  const platformCount = api ? platforms.length : 0;
  let platformIndex = 0;
  let page: Page = { kind: "picker" };
  let active = false;
  let attempt: AbortController | undefined;
  let countdown: ReturnType<typeof setInterval> | undefined;
  let clearing = false;
  const browser = playlists === undefined ? undefined : createAccountPlaylistBrowser(playlists, paint, () => void connect(), openPlaylist);

  let fromPlaylist = false;
  const files = local && playlists ? createFileScreen(renderer, local, playlists, () => {
    files?.stop();
    setPage({ kind: "picker" });
    if (fromPlaylist) returnToPlaylists?.();
  }, openPlaylist, setNavigationVisible) : undefined;
  if (files) root.add(files.root);

  function startFile(mode: "open" | "export", playlist?: Playlist) {
    if (!files) return;
    fromPlaylist = !!playlist;
    setPage({ kind: "file" });
    files.start(mode, playlist);
  }

  function paint() {
    if (!active || root.isDestroyed || renderer.isDestroyed) return;
    view.visible = page.kind !== "file";
    if (page.kind === "file") { files?.paint(); return; }
    const width = Math.max(0, renderer.width - 2);
    const height = Math.max(0, renderer.height - 4);
    const platform = platforms[platformIndex]!;
    const name = providerNames[platform];
    const rows: TextChunk[][] = [];
    const line = (text = "", color: string = palette.ink) => [fg(color)(fitCells(text, width))];
    const action = (text: string) => line(text, palette.accent);

    if (api === undefined && !files) {
      rows.push(line("Transfer"), line(), line("Browse NetEase Cloud Music playlists from the terminal:"),
        line("robin netease playlists"));
    } else if (page.kind === "picker") {
      rows.push(line(files ? "Choose a music platform or file" : "Choose a music platform"));
      if (clearing) rows.push(line("Clearing saved sign-in…", palette.muted));
      else if (page.notice) rows.push(line(page.notice, palette.muted));
      for (const [index, key] of platforms.slice(0, platformCount).entries()) {
        rows.push(index === platformIndex ? action("> " + providerNames[key]) : line("  " + providerNames[key]));
      }
      if (files) {
        for (const [i, label] of ["Open Robin JSON file", "Export local playlist"].entries()) {
          rows.push(platformIndex === platformCount + i ? action("> " + label) : line("  " + label));
        }
      }
      rows.push(line(platformIndex >= platformCount ? "↑/↓ Choose  Enter Open" : "↑/↓ Choose  Enter Sign in  c Clear saved sign-in",
        palette.muted), line("Esc Playlists", palette.muted));
    } else if (page.kind === "waiting") {
      const { session, code } = page;
      const confirming = session.status === "waiting-for-confirmation";
      const status = confirming ? "Waiting for confirmation" : "Waiting for scan";
      const instruction = confirming ? "Confirm in the provider app." : "Scan with the " + name + " app.";
      const expiry = formatExpiry(session.qr.expiresAt);
      const compactStatus = confirming ? "Scanned" : status;
      const singleLineHeader = Bun.stringWidth(name + "  Waiting for scan  Expires in 00:00") <= width;
      const compactHeader = singleLineHeader
        ? [line(name + "  " + compactStatus + "  " + expiry)]
        : [line(name), line(compactStatus + "  " + expiry)];
      const reservedRows = compactHeader.length + 2;
      const textWidth = width - code.width - 2;
      const beside = renderer.width >= 72 && textWidth >= 32 && height >= 6;
      const available = beside ? height : Math.max(0, height - reservedRows);
      if (width < code.width || available < code.lines.length) {
        rows.push(...compactHeader,
          line(`Code needs ${code.width} x ${code.lines.length}. Available: ${width} x ${available}.`, palette.problem),
          line(width < code.width ? `Widen the terminal to at least ${code.width + 2} columns.`
            : `At this width, resize to at least ${code.lines.length + 4 + (beside ? 0 : reservedRows)} rows.`, palette.muted),
          action(back));
      } else if (beside) {
        const scanHint = Bun.stringWidth(instruction) > textWidth ? "Scan with the provider app." : instruction;
        const info = [name, status, scanHint, expiry, "", back];
        rows.push(...Array.from({ length: Math.max(code.lines.length, info.length) }, (_, index) => {
          const qr = code.lines[index]?.map((cell) => colorCell(cell.topDark, cell.bottomDark))
            ?? [fg(palette.ink)(" ".repeat(code.width))];
          const text = fitCells(info[index] ?? "", textWidth);
          return [...qr, fg(index === 5 ? palette.accent : palette.ink)("  " + text)];
        }));
      } else {
        rows.push(...compactHeader, line(instruction, palette.muted),
          ...code.lines.map((cells) => cells.map((cell) => colorCell(cell.topDark, cell.bottomDark))), action(back));
      }
    } else {
      rows.push(line(name, palette.accent));
      switch (page.kind) {
        case "connecting":
          rows.push(line("Checking for a saved sign-in…"), action(back));
          break;
        case "authorized":
          if (browser) rows.push(...browser.lines(width, height - 1).map((item) => line(item.text, item.color)));
          else rows.push(line("Signed in.", palette.positive), action("> Clear saved sign-in (Enter)"), line("Esc Back", palette.muted));
          break;
        case "retry":
          rows.push(line(page.title, palette.problem), line(page.detail), action("Enter Retry"), line("Esc Back", palette.muted));
          break;
        case "confirm-clear":
          rows.push(line("Clear the saved sign-in for " + name + "?"),
            action(page.confirm ? "  Cancel    > Clear" : "> Cancel      Clear"), line("←/→ Choose  Enter Select  Esc Cancel", palette.muted));
          break;
        case "clearing":
          rows.push(line("Clearing saved sign-in…"), line("Esc Back", palette.muted));
          break;
      }
    }

    const visible = height > 0 && rows.length > height && page.kind === "waiting"
      ? [...rows.slice(0, height - 1), action(back)] : rows.slice(0, height);
    view.content = new StyledText(visible.flatMap((row, index) =>
      index === 0 ? row : [fg(palette.ink)("\n"), ...row]));
  }

  function setPage(next: Page) {
    if (next.kind !== "waiting" && countdown !== undefined) {
      clearInterval(countdown);
      countdown = undefined;
    }
    page = next;
    if (page.kind === "waiting" && countdown === undefined) {
      countdown = setInterval(paint, 1_000);
    }
    paint();
  }

  function release() {
    attempt?.abort();
    attempt = undefined;
    browser?.stop();
    if (api !== undefined && page.kind === "authorized") void endProviderSession(api, page.id);
  }

  async function connect() {
    if (api === undefined || clearing) return;
    release();
    const current = new AbortController();
    attempt = current;
    const platform = platforms[platformIndex]!;
    setPage({ kind: "connecting" });
    try {
      const result = await signInToProvider(api, platform, {
        signal: AbortSignal.any([current.signal, AbortSignal.timeout(300_000)]),
        onWaiting(session) {
          if (attempt !== current) return;
          const code = page.kind === "waiting" && page.session.qr.content === session.qr.content
            ? page.code : createTerminalQr(session.qr.content);
          setPage({ kind: "waiting", session, code });
        },
      });
      if (attempt !== current) {
        if (result.status === "authorized") await endProviderSession(api, result.id);
        return;
      }
      if (result.status === "authorized") {
        setPage({ kind: "authorized", id: result.id });
        browser?.open(result.id, platform);
      }
      else if (result.status === "expired") setPage({ kind: "retry", title: "Code expired", detail: "Request a new code to sign in." });
      else setPage({
        kind: "retry", title: "Sign-in failed",
        detail: result.failureCode === "credential-store-error" ? "Robin could not save the local sign-in."
          : result.failureCode === "authorization-rejected" ? "The sign-in was not authorized in the provider app."
          : "The music platform did not complete sign-in.",
      });
    } catch (error) {
      if (attempt === current) setPage({ kind: "retry", title: "Sign-in unavailable",
        detail: requestFailureMessage(error, "Could not complete the sign-in request."),
      });
    } finally {
      if (attempt === current) attempt = undefined;
    }
  }

  let clearReturn: Page = { kind: "picker" };
  function confirmClear() {
    if (clearing) return;
    clearReturn = page;
    setPage({ kind: "confirm-clear", confirm: false });
  }

  function cancelClear() {
    const previous = clearReturn;
    clearReturn = { kind: "picker" };
    setPage(previous);
  }

  async function clear() {
    if (api === undefined || clearing) return;
    const platform = platforms[platformIndex]!;
    const previous = clearReturn;
    clearReturn = { kind: "picker" };
    clearing = true;
    browser?.stop();
    setPage({ kind: "clearing" });
    let notice: string;
    try {
      await api.clearSavedCredential(platform, AbortSignal.timeout(8_000));
      notice = "Saved sign-in cleared for " + providerNames[platform] + ".";
    } catch {
      notice = "Could not clear the saved sign-in. Press c to retry.";
    } finally {
      if (previous.kind === "authorized") await endProviderSession(api, previous.id);
      clearing = false;
    }
    if (active && page.kind === "clearing") setPage({ kind: "picker", notice });
    else paint();
  }

  function hide() {
    active = false;
    files?.stop();
    release();
    if (api !== undefined && page.kind === "confirm-clear" && clearReturn.kind === "authorized") {
      void endProviderSession(api, clearReturn.id);
    }
    clearReturn = { kind: "picker" };
    setPage({ kind: "picker" });
  }

  function key(name: string): boolean {
    if (!active) return false;
    if (page.kind === "file") return files?.key(name) ?? false;
    if (api === undefined && !files) return false;
    if (page.kind === "authorized" && browser?.key(name)) return true;
    if (name === "escape") {
      if (page.kind === "picker") return false;
      if (page.kind === "confirm-clear") {
        cancelClear();
      } else {
        release();
        setPage({ kind: "picker" });
      }
      return true;
    }
    if (page.kind === "picker") {
      if (name === "up" || name === "down") {
        const count = platformCount + (files ? 2 : 0);
        platformIndex = (platformIndex + count + (name === "up" ? -1 : 1)) % count;
        setPage({ kind: "picker" });
      } else if (name === "return" && platformIndex >= platformCount) startFile(platformIndex === platformCount ? "open" : "export");
      else if (name === "return") void connect();
      else if (name === "c" && platformIndex < platformCount) confirmClear();
      else return false;
    } else if (page.kind === "confirm-clear") {
      if (name === "left" || name === "right" || name === "tab") {
        setPage({ kind: "confirm-clear", confirm: !page.confirm });
      } else if (name === "return") {
        if (page.confirm) void clear();
        else cancelClear();
      } else return false;
    } else if (name === "return" && page.kind === "retry") void connect();
    else if (page.kind === "authorized" && (name === "c" || (browser === undefined && name === "return"))) confirmClear();
    else return false;
    return true;
  }

  return {
    root, key, hide, resize: paint, exportPlaylist: (playlist: Playlist) => startFile("export", playlist),
    show() {
      active = true;
      root.visible = true;
      paint();
    },
    destroy() {
      hide();
      if (!root.isDestroyed) root.destroyRecursively();
    },
  };
}

function formatExpiry(iso: string): string {
  const remaining = Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 1_000));
  if (!Number.isFinite(remaining)) return "";
  const pad = (num: number) => String(num).padStart(2, "0");
  return `Expires in ${pad(Math.floor(remaining / 60))}:${pad(remaining % 60)}`;
}
