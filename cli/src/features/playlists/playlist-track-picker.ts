import {
  BoxRenderable, InputRenderable, InputRenderableEvents, SelectRenderable, SelectRenderableEvents,
  TextRenderable, type CliRenderer,
} from "@opentui/core";
import type { Track, TrackPage, TracksApi } from "../../api/tracks";
import { fitCells } from "../../tui/cells";
import { inputTheme, palette, selectTheme } from "../../tui/theme";
import { describeError } from "../library/library-state";

const PAGE_SIZE = 50;

export function createPlaylistTrackPicker(renderer: CliRenderer, api: TracksApi, onAdd: (track: Track) => void) {
  const root = new BoxRenderable(renderer, {
    id: "playlist-track-picker", flexGrow: 1, minHeight: 0, width: "100%", flexDirection: "column", visible: false,
  });
  const title = new TextRenderable(renderer, { fg: palette.ink, wrapMode: "none" });
  const input = new InputRenderable(renderer, {
    ...inputTheme, id: "playlist-track-search", placeholder: "Search by title or artist",
  });
  const choices = new SelectRenderable(renderer, {
    ...selectTheme, id: "playlist-track-choices", flexGrow: 1, minHeight: 1, showDescription: false, options: [],
  });
  const status = new TextRenderable(renderer, { fg: palette.muted, wrapMode: "none" });
  root.add(title);
  root.add(input);
  root.add(choices);
  root.add(status);

  let playlistName = "";
  let query = "";
  let result: TrackPage | undefined;
  let offset = 0;
  let loading = false;
  let error = "";
  let generation = 0;
  let width = renderer.width - 2;

  function render() {
    title.content = fitCells("Add a track to " + playlistName, width);
    choices.options = (result?.items ?? []).map((item) => ({
      name: fitCells(item.title + "  ·  " + item.artist, width - 3),
      description: "", value: item,
    }));
    status.fg = error ? palette.problem : palette.muted;
    const message = error || (loading ? "Loading tracks…"
      : !result?.items.length ? (query ? "No tracks match this search." : "No tracks in the local library.")
      : `${result.offset + 1}–${result.offset + result.items.length} of ${result.total} tracks`);
    status.content = fitCells(message, width);
  }

  async function load(next: number) {
    const current = ++generation;
    offset = Math.max(0, next);
    result = undefined;
    error = "";
    loading = true;
    render();
    try {
      const data = await api.listTracks({ limit: PAGE_SIZE, offset, q: query || undefined });
      if (generation === current) result = data;
    } catch (failure) {
      if (generation === current) error = describeError(failure);
    } finally {
      if (generation === current && root.visible && !root.isDestroyed) {
        loading = false;
        render();
        choices.setSelectedIndex(0);
      }
    }
  }

  input.on(InputRenderableEvents.ENTER, () => {
    query = input.value.trim();
    choices.focus();
    void load(0);
  });
  choices.on(SelectRenderableEvents.ITEM_SELECTED, () => {
    const track = choices.getSelectedOption()?.value as Track | undefined;
    if (root.visible && !loading && track) onAdd(track);
  });

  return {
    root,
    open(name: string, columns: number) {
      playlistName = name;
      width = columns;
      query = "";
      input.value = "";
      root.visible = true;
      choices.focus();
      void load(0);
    },
    hide() {
      generation++;
      root.visible = false;
      loading = false;
    },
    resize(columns: number) {
      width = columns;
      if (root.visible) {
        const selected = choices.getSelectedIndex();
        render();
        if (choices.options.length) choices.setSelectedIndex(Math.min(selected, choices.options.length - 1));
      }
    },
    key(name: string) {
      if (name === "tab") {
        if (renderer.currentFocusedRenderable === input) choices.focus();
        else input.focus();
      } else if (renderer.currentFocusedRenderable === input) return false;
      else if (name === "/") input.focus();
      else if (name === "r") void load(offset);
      else if (name === "pageup" || name === "pagedown") {
        if (!result || loading) return true;
        const next = name === "pageup" ? Math.max(0, result.offset - PAGE_SIZE) : result.offset + PAGE_SIZE;
        if (next !== result.offset && next < result.total) void load(next);
      } else return false;
      return true;
    },
  };
}
