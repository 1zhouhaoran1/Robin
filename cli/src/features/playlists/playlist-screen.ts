import {
  BoxRenderable, InputRenderable, InputRenderableEvents, RenderableEvents, SelectRenderable,
  SelectRenderableEvents, TextRenderable, type CliRenderer, type KeyEvent,
} from "@opentui/core";
import { LocalApiProblem } from "../../api/client";
import { playlistEntryCount, type Playlist, type PlaylistEntry, type PlaylistsApi } from "../../api/playlists";
import type { Track, TracksApi } from "../../api/tracks";
import { fitCells } from "../../tui/cells";
import { canShowRobin, robinBirdWidth } from "../../tui/components/robin-bird";
import { inputTheme, palette, selectTheme } from "../../tui/theme";
import { describeError } from "../library/library-state";
import { createTrackPicker } from "../library/track-picker";

type Action =
  | { kind: "name"; playlist?: Playlist }
  | { kind: "add"; playlist: Playlist }
  | { kind: "delete"; playlist: Playlist }
  | { kind: "remove"; playlist: Playlist; entry: PlaylistEntry; position: number };

export function createPlaylistScreen(
  renderer: CliRenderer,
  api: PlaylistsApi,
  tracksApi: TracksApi,
  options: {
    readonly goToTransfer: () => void;
    readonly exportFile?: (playlist: Playlist) => void;
    readonly onQuit: () => void;
    readonly onState: () => void;
    readonly onCreated: () => void;
  },
) {
  const root = new BoxRenderable(renderer, {
    id: "playlists-screen", width: "100%", height: "100%", flexDirection: "column", padding: 1,
  });
  const body = new BoxRenderable(renderer, { flexGrow: 1, flexDirection: "row", gap: 3 });
  const sidebar = new BoxRenderable(renderer, { flexDirection: "column" });
  const details = new BoxRenderable(renderer, { flexDirection: "column", flexGrow: 1, minWidth: 1 });
  const heading = new TextRenderable(renderer, { content: "Local playlists", fg: palette.ink });
  const playlistNote = new TextRenderable(renderer, {
    fg: palette.muted, marginTop: 1, marginBottom: 1, visible: false, wrapMode: "word",
  });
  const columnHeadings = new TextRenderable(renderer, { fg: palette.muted, wrapMode: "none" });
  const detailHeading = new TextRenderable(renderer, { content: "", fg: palette.ink });
  const playlists = new SelectRenderable(renderer, {
    ...selectTheme, id: "playlist-list", flexGrow: 1, showDescription: false, options: [],
  });
  const tracks = new SelectRenderable(renderer, {
    ...selectTheme, id: "playlist-entries", flexGrow: 1, showDescription: false, options: [],
  });
  const fullTitle = new TextRenderable(renderer, { fg: palette.ink, wrapMode: "char" });
  const form = new BoxRenderable(renderer, { flexDirection: "column", marginTop: 1, marginBottom: 1 });
  const name = new InputRenderable(renderer, { ...inputTheme, id: "playlist-name", placeholder: "Playlist name", maxLength: 200 });
  const formTitle = new TextRenderable(renderer, { fg: palette.ink, wrapMode: "word" });
  const confirmation = new TextRenderable(renderer, { fg: palette.ink, wrapMode: "word", marginTop: 1, marginBottom: 1 });
  const picker = createTrackPicker(renderer, tracksApi, "playlist", (track) => void append(track));
  form.add(formTitle);
  form.add(name);
  const status = new TextRenderable(renderer, { fg: palette.muted });
  const help = new TextRenderable(renderer, { content: "", fg: palette.muted, wrapMode: "char" });
  sidebar.add(heading);
  sidebar.add(playlistNote);
  sidebar.add(form);
  sidebar.add(confirmation);
  sidebar.add(playlists);
  details.add(detailHeading);
  details.add(columnHeadings);
  details.add(tracks);
  details.add(fullTitle);
  body.add(sidebar);
  body.add(details);
  root.add(body);
  root.add(picker.root);
  root.add(status);
  root.add(help);

  let catalog: readonly Playlist[] | undefined;
  let savedEntries: readonly PlaylistEntry[] = [];
  let previewId: string | undefined;
  let loading = false;
  let loadedError = "";
  let entryError = "";
  let entryLoading = false;
  let collectionRequest: AbortController | undefined;
  let entryRequest: AbortController | undefined;
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  let wide = renderer.width >= 100;
  let showingEntries = false;
  let viewingTitle = false;
  let action: Action | undefined;
  let submitting = false;
  let created = false;
  let notice = "";
  let confirmationSpace = false;
  let updatingLists = false;

  function selectedPlaylist(): Playlist | undefined {
    return (playlists.getSelectedOption()?.value || undefined) as Playlist | undefined;
  }

  function selectedEntry(): PlaylistEntry | undefined {
    return (tracks.getSelectedOption()?.value || undefined) as PlaylistEntry | undefined;
  }

  function bodyWidth() {
    const hasRoom = canShowRobin(renderer.width, renderer.height);
    const hasBird = action?.kind !== "add" && (confirmationSpace || catalog?.length === 0 || (catalog === undefined && loading));
    return Math.max(1, renderer.width - 2 - (hasRoom && hasBird ? robinBirdWidth : 0));
  }

  function update() {
    if (root.isDestroyed || renderer.isDestroyed) return;
    const playlist = selectedPlaylist();
    const naming = action?.kind === "name";
    const confirming = action?.kind === "delete" || action?.kind === "remove";
    const adding = action?.kind === "add";
    const showDetails = action === undefined && !confirmationSpace && playlist !== undefined && (wide || showingEntries);
    sidebar.visible = wide || !showDetails;
    const empty = catalog?.length === 0;
    body.width = bodyWidth();
    body.visible = !adding;
    status.width = bodyWidth();
    sidebar.width = showDetails && wide ? "27%" : "100%";
    const playlistMessage = created ? "Playlist created."
      : loading && (catalog === undefined || empty) ? "Loading playlists..."
      : empty ? "No local playlists yet." : "";
    playlistNote.content = playlistMessage;
    playlistNote.fg = created ? palette.positive : palette.muted;
    playlistNote.visible = action === undefined && playlistMessage !== "";
    playlists.visible = !confirming && !(empty && naming);
    details.visible = showDetails;
    form.visible = naming;
    if (action?.kind === "name") {
      formTitle.content = action.playlist ? "Rename " + action.playlist.name : "New playlist";
    }
    confirmation.visible = confirming;
    if (action?.kind === "delete") {
      confirmation.content = "Delete playlist “" + action.playlist.name + "”? Saved tracks stay in the library.";
    } else if (action?.kind === "remove") {
      confirmation.content = "Remove playlist entry " + action.position + " (“" + action.entry.track.title + "”) from “"
        + action.playlist.name + "”?\nOther playlist entries and the library track stay.";
    }
    fullTitle.visible = viewingTitle;
    tracks.visible = !viewingTitle;
    columnHeadings.visible = wide && !viewingTitle && savedEntries.length > 0;
    detailHeading.content = playlist === undefined ? "" : fitCells(
      playlist.name + (previewId === playlist.id && !entryLoading && entryError === "" ? `  ·  ${playlistEntryCount(savedEntries.length)}` : ""),
      Math.max(1, wide ? Math.floor(bodyWidth() * 0.73) - 3 : bodyWidth() - 1),
    );
    const problem = loadedError || (showDetails ? entryError : "");
    status.fg = problem ? palette.problem : notice ? palette.positive : palette.muted;
    status.content = problem || (!playlistMessage && loading ? "Loading playlists..."
      : details.visible && entryLoading ? "Loading playlist entries…"
      : submitting ? "Saving…" : notice || (details.visible && savedEntries.length === 0 ? "No playlist entries yet." : ""));
    const inEntries = renderer.currentFocusedRenderable === tracks;
    help.content = submitting ? "Saving…"
      : naming ? "Enter Save   Esc Cancel"
      : confirming ? "y Confirm   Esc Cancel"
      : adding ? "/ Search   ↑↓ Choose   PgUp/PgDn Page   Enter Add   Esc Cancel"
      : viewingTitle ? "Esc Back"
      : details.visible && inEntries ? "↑↓ Move   Enter Details   a Add   d Remove" + (options.exportFile ? "   x Export" : "") + "   Esc Back   r Refresh"
        + (wide ? "   Tab Switch pane" : "")
      : "↑↓ Move   Enter Open   n New" + (playlist ? "   e Rename   d Delete" + (options.exportFile ? "   x Export" : "") : "") + "   r Refresh   q Quit"
        + (wide && details.visible ? "   Tab Switch pane" : "");
    options.onState();
  }

  function setRows(selectedId?: string, entryId = selectedEntry()?.id) {
    updatingLists = true;
    const old = playlists.getSelectedIndex();
    const sidebarWidth = details.visible && wide ? Math.floor(bodyWidth() * 0.27) - 4 : bodyWidth() - 4;
    playlists.options = (catalog ?? []).map((playlist) => ({
      name: fitCells(playlist.name, Math.max(1, sidebarWidth)),
      description: "",
      value: playlist,
    }));
    if (catalog?.length === 0) playlists.options = [
      { name: "Import a playlist", description: "" },
      { name: "Create a playlist", description: "" },
    ];
    const index = catalog?.findIndex((playlist) => playlist.id === selectedId) ?? -1;
    playlists.setSelectedIndex(index >= 0 ? index : Math.max(0, Math.min(old, playlists.options.length - 1)));
    const previousIndex = tracks.getSelectedIndex();
    const trackWidth = Math.max(1, wide ? Math.floor(bodyWidth() * 0.73) - 7 : bodyWidth() - 4);
    const positionWidth = String(Math.max(1, savedEntries.length)).length + 2;
    const artistWidth = wide ? Math.min(24, Math.floor(trackWidth * 0.30)) : 0;
    const titleWidth = Math.max(1, trackWidth - positionWidth - (wide ? artistWidth + 2 : 0));
    const formatTrack = (position: string, title: string, artist: string) => {
      const visibleTitle = fitCells(title, titleWidth);
      const prefix = position.padEnd(positionWidth) + visibleTitle;
      if (!wide) return prefix;
      const gutter = " ".repeat(titleWidth - Bun.stringWidth(visibleTitle) + 2);
      return prefix + gutter + fitCells(artist, artistWidth);
    };
    columnHeadings.content = "   " + formatTrack("#", "Track", "Artist");
    tracks.options = savedEntries.map((entry, position) => ({
      name: formatTrack(String(position + 1), entry.track.title, entry.track.artist),
      description: "",
      value: entry,
    }));
    const trackIndex = savedEntries.findIndex((entry) => entry.id === entryId);
    tracks.setSelectedIndex(trackIndex >= 0 ? trackIndex : Math.max(0, Math.min(previousIndex, savedEntries.length - 1)));
    updatingLists = false;
  }

  async function loadTracks(playlist: Playlist, entryId?: string) {
    clearTimeout(previewTimer);
    entryRequest?.abort();
    const request = entryRequest = new AbortController();
    if (previewId !== playlist.id) savedEntries = [];
    previewId = playlist.id;
    entryLoading = true;
    entryError = "";
    update();
    setRows(playlist.id);
    try {
      const response = await api.entries(playlist.id, request.signal);
      if (request.signal.aborted) return;
      savedEntries = response.items;
    } catch (error) {
      if (request.signal.aborted) return;
      entryError = describeError(error);
    } finally {
      if (!request.signal.aborted && !root.isDestroyed) {
        entryLoading = false;
        update();
        setRows(playlist.id, entryId);
      }
    }
  }

  function preview(immediate = false) {
    const playlist = selectedPlaylist();
    clearTimeout(previewTimer);
    if (playlist === undefined || !(wide || showingEntries)) return;
    if (immediate) {
      void loadTracks(playlist);
      return;
    }
    entryRequest?.abort();
    savedEntries = [];
    previewId = undefined;
    entryLoading = true;
    entryError = "";
    update();
    setRows(playlist.id);
    previewTimer = setTimeout(() => void loadTracks(playlist), 80);
    previewTimer.unref();
  }

  async function refresh(selectedId = selectedPlaylist()?.id) {
    collectionRequest?.abort();
    const request = collectionRequest = new AbortController();
    loading = true;
    loadedError = "";
    update();
    try {
      const result = await api.list(request.signal);
      if (request.signal.aborted) return;
      catalog = result.items;
      if (catalog.length === 0) {
        showingEntries = false;
        viewingTitle = false;
        savedEntries = [];
      }
      setRows(selectedId);
      update();
      setRows(selectedId);
      preview(true);
    } catch (error) {
      if (!request.signal.aborted) loadedError = describeError(error);
    } finally {
      if (!request.signal.aborted && !root.isDestroyed) {
        loading = false;
        update();
      }
    }
  }

  function editName(playlist?: Playlist) {
    action = { kind: "name", playlist };
    created = false;
    notice = "";
    loadedError = "";
    name.value = playlist?.name ?? "";
    update();
    name.focus();
    if (playlist) name.selectAll();
  }

  name.on(InputRenderableEvents.ENTER, async () => {
    if (action?.kind !== "name" || submitting) return;
    const target = action.playlist;
    const value = name.value.trim();
    if (!value) {
      loadedError = "Enter a name for the playlist.";
      update();
      return;
    }
    await save(async () => {
      const playlist = target ? await api.rename(target.id, value) : await api.create(value);
      if (root.isDestroyed) return;
      created = !target;
      if (target) {
        notice = "Playlist renamed.";
        catalog = (catalog ?? []).map((item) => item.id === playlist.id ? playlist : item);
      } else {
        savedEntries = [];
        previewId = playlist.id;
        catalog = [...(catalog ?? []).filter((item) => item.id !== playlist.id), playlist];
      }
      setRows(playlist.id);
      dismissAction("playlists");
      setRows(playlist.id);
      if (created && root.visible) options.onCreated();
      await refresh(playlist.id);
    }, target === undefined ? async () => {
      dismissAction("playlists");
      await refresh();
    } : undefined);
  });

  function stopReads() {
    collectionRequest?.abort();
    entryRequest?.abort();
    clearTimeout(previewTimer);
    loading = false;
    entryLoading = false;
  }

  async function save(write: () => Promise<void>, recoverUnconfirmed?: () => Promise<void>) {
    if (submitting) return;
    stopReads();
    submitting = true;
    loadedError = "";
    update();
    try {
      await write();
    } catch (error) {
      if (root.isDestroyed) return;
      if (recoverUnconfirmed && (!(error instanceof LocalApiProblem) || error.status >= 500)) {
        await recoverUnconfirmed();
        loadedError = "Could not confirm the save. Check the list before retrying.";
      } else loadedError = describeError(error);
    } finally {
      submitting = false;
      update();
    }
  }

  function dismissAction(destination: "playlists" | "entries") {
    picker.hide();
    action = undefined;
    viewingTitle = false;
    showingEntries = destination === "entries";
    update();
    if (root.visible) (showingEntries ? tracks : playlists).focus();
  }

  function startAction(next: Action) {
    created = false;
    notice = "";
    loadedError = "";
    action = next;
    if (next.kind === "add") picker.open("Add a track to " + next.playlist.name, bodyWidth());
    else renderer.currentFocusedRenderable?.blur();
    update();
  }

  async function append(track: Track) {
    if (action?.kind !== "add") return;
    const { playlist } = action;
    await save(async () => {
      const entry = await api.append(playlist.id, track.id);
      if (root.isDestroyed) return;
      notice = "Playlist entry added.";
      dismissAction("entries");
      await loadTracks(playlist, entry.id);
    }, async () => {
      dismissAction("entries");
      await loadTracks(playlist);
    });
  }

  function confirmEdit() {
    const edit = action;
    if (edit?.kind === "remove") {
      void save(async () => {
        await api.remove(edit.playlist.id, edit.entry.id);
        if (root.isDestroyed) return;
        notice = "Playlist entry removed.";
        dismissAction("entries");
        await loadTracks(edit.playlist);
      });
    } else if (edit?.kind === "delete") {
      void save(async () => {
        await api.delete(edit.playlist.id);
        if (root.isDestroyed) return;
        notice = "Playlist deleted.";
        catalog = catalog?.filter((playlist) => playlist.id !== edit.playlist.id);
        savedEntries = [];
        previewId = undefined;
        setRows();
        dismissAction("playlists");
        await refresh();
      });
    }
  }

  for (const list of [playlists, tracks]) {
    list.selectedBackgroundColor = palette.paper;
    list.selectedTextColor = palette.muted;
    list.on(RenderableEvents.FOCUSED, () => {
      list.selectedBackgroundColor = palette.selection;
      list.selectedTextColor = palette.accent;
      update();
    });
    list.on(RenderableEvents.BLURRED, () => {
      list.selectedBackgroundColor = palette.paper;
      list.selectedTextColor = palette.muted;
    });
  }

  playlists.on(SelectRenderableEvents.SELECTION_CHANGED, () => {
    if (updatingLists) return;
    notice = "";
    if (created) {
      created = false;
      update();
    }
    preview();
  });
  playlists.on(SelectRenderableEvents.ITEM_SELECTED, () => {
    if (action || submitting) return;
    if (catalog?.length === 0) {
      if (playlists.getSelectedIndex() === 0) options.goToTransfer();
      else editName();
      return;
    }
    if (selectedPlaylist() === undefined) return;
    created = false;
    notice = "";
    showingEntries = true;
    update();
    if (previewId !== selectedPlaylist()?.id || entryError !== "") preview(true);
    tracks.focus();
  });
  tracks.on(SelectRenderableEvents.ITEM_SELECTED, () => {
    if (action || submitting) return;
    const entry = selectedEntry();
    if (entry === undefined) return;
    fullTitle.content = `${entry.track.title.replace(/[\r\n]/g, " ")}\n${entry.track.artist.replace(/[\r\n]/g, " ")}`;
    viewingTitle = true;
    update();
  });

  function back() {
    if (submitting) return;
    if (action) {
      loadedError = "";
      dismissAction(action.kind === "remove" || action.kind === "add" ? "entries" : "playlists");
      return;
    }
    const returningToTracks = viewingTitle;
    viewingTitle = false;
    if (!returningToTracks) showingEntries = false;
    update();
    if (returningToTracks) tracks.focus();
    else playlists.focus();
  }

  function onKeypress(key: KeyEvent) {
    if (!root.visible || root.isDestroyed || key.defaultPrevented || key.ctrl || key.meta || key.option || key.super || key.hyper) return;
    const playlist = selectedPlaylist();
    const inEntries = renderer.currentFocusedRenderable === tracks;
    if (submitting) {
      key.preventDefault();
      return;
    }
    if (key.name === "escape") back();
    else if (action?.kind === "add") {
      if (!picker.key(key.name)) return;
    } else if (action?.kind === "delete" || action?.kind === "remove") {
      if (key.name !== "y") return;
      confirmEdit();
    } else if (action) return;
    else if (key.name === "tab" && wide && details.visible && !viewingTitle) {
      if (renderer.currentFocusedRenderable === tracks) playlists.focus();
      else tracks.focus();
    } else if (key.name === "r") {
      created = false;
      notice = "";
      void refresh();
    }
    else if (key.name === "x" && playlist && options.exportFile && !viewingTitle) {
      showingEntries = inEntries;
      options.exportFile(playlist);
    }
    else if (key.name === "n" && !viewingTitle) editName();
    else if (key.name === "e" && playlist && !inEntries && !viewingTitle) editName(playlist);
    else if (key.name === "a" && playlist && inEntries && !viewingTitle) startAction({ kind: "add", playlist });
    else if (key.name === "d" && playlist && !viewingTitle) {
      if (!inEntries) startAction({ kind: "delete", playlist });
      else {
        const entry = selectedEntry();
        if (entry && previewId === playlist.id && !entryLoading && !entryError) {
          startAction({ kind: "remove", playlist, entry, position: tracks.getSelectedIndex() + 1 });
        }
      }
    }
    else if (key.name === "q") options.onQuit();
    else return;
    key.preventDefault();
  }

  function onResize() {
    const nowWide = renderer.width >= 100;
    if (wide && !nowWide && renderer.currentFocusedRenderable === tracks) showingEntries = true;
    const openedSidebar = !wide && nowWide;
    wide = nowWide;
    picker.resize(bodyWidth());
    update();
    setRows(selectedPlaylist()?.id);
    if (openedSidebar && root.visible) preview();
  }

  renderer.keyInput.on("keypress", onKeypress);
  renderer.on("resize", onResize);
  root.visible = false;

  return {
    root,
    get empty() { return catalog?.length === 0; },
    get waiting() { return loading && action === undefined && (catalog === undefined || catalog.length === 0); },
    setConfirmationSpace(active: boolean) {
      confirmationSpace = active;
      update();
      setRows(selectedPlaylist()?.id);
    },
    openEntries(id: string) {
      viewingTitle = false;
      showingEntries = true;
      void refresh(id);
      tracks.focus();
    },
    show() {
      root.visible = true;
      created = false;
      update();
      if (showingEntries) tracks.focus();
      else playlists.focus();
      if (!submitting) void refresh();
    },
    hide() {
      picker.hide();
      action = undefined;
      if (!submitting) stopReads();
    },
    destroy() {
      picker.hide();
      stopReads();
      renderer.off("resize", onResize);
      renderer.keyInput.off("keypress", onKeypress);
      root.destroyRecursively();
    },
  };
}
