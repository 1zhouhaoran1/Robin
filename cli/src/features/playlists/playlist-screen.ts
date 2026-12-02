import {
  BoxRenderable, InputRenderable, InputRenderableEvents, RenderableEvents, SelectRenderable,
  SelectRenderableEvents, TextRenderable, type CliRenderer, type KeyEvent,
} from "@opentui/core";
import type { Playlist, PlaylistEntry, PlaylistsApi } from "../../api/playlists";
import { fitCells } from "../../tui/cells";
import { canShowRobin, robinBirdWidth } from "../../tui/components/robin-bird";
import { inputTheme, palette, selectTheme } from "../../tui/theme";
import { describeError } from "../library/library-state";

export function createPlaylistScreen(
  renderer: CliRenderer,
  api: PlaylistsApi,
  options: {
    readonly goToTransfer: () => void;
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
  form.add(new TextRenderable(renderer, { content: "New playlist", fg: palette.ink }));
  form.add(name);
  const status = new TextRenderable(renderer, { fg: palette.muted });
  const help = new TextRenderable(renderer, { content: "", fg: palette.muted, wrapMode: "char" });
  sidebar.add(heading);
  sidebar.add(playlistNote);
  sidebar.add(form);
  sidebar.add(playlists);
  details.add(detailHeading);
  details.add(columnHeadings);
  details.add(tracks);
  details.add(fullTitle);
  body.add(sidebar);
  body.add(details);
  root.add(body);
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
  let creating = false;
  let submitting = false;
  let created = false;
  let confirmationSpace = false;
  let updatingLists = false;

  function selectedPlaylist(): Playlist | undefined {
    return (playlists.getSelectedOption()?.value || undefined) as Playlist | undefined;
  }

  function bodyWidth() {
    const hasRoom = canShowRobin(renderer.width, renderer.height);
    const hasBird = confirmationSpace || catalog?.length === 0 || (catalog === undefined && loading);
    return Math.max(1, renderer.width - 2 - (hasRoom && hasBird ? robinBirdWidth : 0));
  }

  function update() {
    if (root.isDestroyed || renderer.isDestroyed) return;
    const playlist = selectedPlaylist();
    const showDetails = !creating && !confirmationSpace && playlist !== undefined && (wide || showingEntries);
    sidebar.visible = wide || !showDetails;
    const empty = catalog?.length === 0;
    body.width = bodyWidth();
    status.width = bodyWidth();
    sidebar.width = showDetails && wide ? "27%" : "100%";
    const playlistMessage = created ? "Playlist created."
      : loading && (catalog === undefined || empty) ? "Loading playlists..."
      : empty ? "No local playlists yet." : "";
    playlistNote.content = playlistMessage;
    playlistNote.fg = created ? palette.positive : palette.muted;
    playlistNote.visible = !creating && playlistMessage !== "";
    playlists.visible = !(empty && creating);
    details.visible = showDetails;
    form.visible = creating;
    fullTitle.visible = viewingTitle;
    tracks.visible = !viewingTitle;
    columnHeadings.visible = wide && !viewingTitle && savedEntries.length > 0;
    detailHeading.content = playlist === undefined ? "" : fitCells(
      playlist.name + (previewId === playlist.id && !entryLoading && entryError === "" ? `  ·  ${savedEntries.length} tracks` : ""),
      Math.max(1, wide ? Math.floor(bodyWidth() * 0.73) - 3 : bodyWidth() - 1),
    );
    const problem = loadedError || (showDetails ? entryError : "");
    status.fg = problem ? palette.problem : palette.muted;
    status.content = problem || (!playlistMessage && loading ? "Loading playlists..."
      : details.visible && entryLoading ? "Loading tracks..."
      : details.visible && savedEntries.length === 0 ? "No tracks in this playlist." : "");
    help.content = creating ? "Enter Save   Esc Cancel"
      : viewingTitle ? "Esc Back"
      : wide && details.visible ? "↑↓ Move   Enter Open   Tab Switch pane   Esc Back   n New   r Refresh   q Quit"
      : details.visible ? "↑↓ Move   Enter Details   Esc Back   r Refresh   q Quit"
      : "↑↓ Move   Enter Open   n New   r Refresh   q Quit";
    options.onState();
  }

  function setRows(selectedId?: string) {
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
    const previous = tracks.getSelectedOption()?.value as PlaylistEntry | undefined;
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
    const trackIndex = savedEntries.findIndex((entry) => entry.id === previous?.id);
    tracks.setSelectedIndex(Math.max(0, trackIndex));
    updatingLists = false;
  }

  async function loadTracks(playlist: Playlist) {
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
        setRows(playlist.id);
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

  function create() {
    creating = true;
    created = false;
    loadedError = "";
    name.value = "";
    update();
    name.focus();
  }

  name.on(InputRenderableEvents.ENTER, async () => {
    const value = name.value.trim();
    if (submitting) return;
    if (!value) {
      loadedError = "Enter a name for the playlist.";
      update();
      return;
    }
    submitting = true;
    try {
      const playlist = await api.create(value);
      if (root.isDestroyed) return;
      creating = false;
      created = true;
      showingEntries = false;
      viewingTitle = false;
      clearTimeout(previewTimer);
      entryRequest?.abort();
      entryLoading = false;
      entryError = "";
      savedEntries = [];
      previewId = playlist.id;
      catalog = [...(catalog ?? []).filter((item) => item.id !== playlist.id), playlist];
      setRows(playlist.id);
      update();
      setRows(playlist.id);
      if (root.visible) {
        playlists.focus();
        options.onCreated();
      }
      await refresh(playlist.id);
    } catch (error) {
      if (root.isDestroyed) return;
      loadedError = describeError(error);
      update();
    } finally {
      submitting = false;
    }
  });

  for (const list of [playlists, tracks]) {
    list.selectedBackgroundColor = palette.paper;
    list.selectedTextColor = palette.muted;
    list.on(RenderableEvents.FOCUSED, () => {
      list.selectedBackgroundColor = palette.selection;
      list.selectedTextColor = palette.accent;
    });
    list.on(RenderableEvents.BLURRED, () => {
      list.selectedBackgroundColor = palette.paper;
      list.selectedTextColor = palette.muted;
    });
  }

  playlists.on(SelectRenderableEvents.SELECTION_CHANGED, () => {
    if (updatingLists) return;
    if (created) {
      created = false;
      update();
    }
    preview();
  });
  playlists.on(SelectRenderableEvents.ITEM_SELECTED, () => {
    if (catalog?.length === 0) {
      if (playlists.getSelectedIndex() === 0) options.goToTransfer();
      else create();
      return;
    }
    if (selectedPlaylist() === undefined) return;
    created = false;
    showingEntries = true;
    update();
    if (previewId !== selectedPlaylist()?.id || entryError !== "") preview(true);
    tracks.focus();
  });
  tracks.on(SelectRenderableEvents.ITEM_SELECTED, () => {
    const entry = tracks.getSelectedOption()?.value as PlaylistEntry | undefined;
    if (entry === undefined) return;
    fullTitle.content = `${entry.track.title.replace(/[\r\n]/g, " ")}\n${entry.track.artist.replace(/[\r\n]/g, " ")}`;
    viewingTitle = true;
    update();
  });

  function back() {
    if (creating && submitting) return;
    const returningToTracks = viewingTitle;
    viewingTitle = false;
    if (!returningToTracks) {
      creating = false;
      showingEntries = false;
    }
    update();
    if (returningToTracks) tracks.focus();
    else playlists.focus();
  }

  function onKeypress(key: KeyEvent) {
    if (!root.visible || root.isDestroyed || key.defaultPrevented || key.ctrl || key.meta || key.option || key.super || key.hyper) return;
    if (key.name === "escape") back();
    else if (creating) return;
    else if (key.name === "tab" && wide && details.visible && !viewingTitle) {
      if (renderer.currentFocusedRenderable === tracks) playlists.focus();
      else tracks.focus();
    } else if (key.name === "r") {
      created = false;
      void refresh();
    }
    else if (key.name === "n" && !viewingTitle) create();
    else if (key.name === "q") options.onQuit();
    else return;
    key.preventDefault();
  }

  function onResize() {
    const nowWide = renderer.width >= 100;
    if (wide && !nowWide && renderer.currentFocusedRenderable === tracks) showingEntries = true;
    const openedSidebar = !wide && nowWide;
    wide = nowWide;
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
    get waiting() { return loading && !creating && (catalog === undefined || catalog.length === 0); },
    setConfirmationSpace(active: boolean) {
      confirmationSpace = active;
      update();
      setRows(selectedPlaylist()?.id);
    },
    show() {
      root.visible = true;
      created = false;
      if (creating) name.focus();
      else if (showingEntries) tracks.focus();
      else playlists.focus();
      void refresh();
    },
    destroy() {
      collectionRequest?.abort();
      entryRequest?.abort();
      clearTimeout(previewTimer);
      renderer.off("resize", onResize);
      renderer.keyInput.off("keypress", onKeypress);
      root.destroyRecursively();
    },
  };
}
