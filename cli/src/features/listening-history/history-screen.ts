import { BoxRenderable, SelectRenderable, TextRenderable, type CliRenderer, type KeyEvent } from "@opentui/core";
import type { ListeningEventPage, ListeningHistoryApi } from "../../api/listening-history";
import { palette, selectTheme } from "../../tui/theme";
import { describeError } from "../library/library-state";

const PAGE_SIZE = 50;

export function createHistoryScreen(
  renderer: CliRenderer,
  api: ListeningHistoryApi,
  options: { readonly onBack: () => void; readonly onQuit?: () => void },
) {
  const root = new BoxRenderable(renderer, {
    id: "history-screen",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    padding: 1,
  });
  const heading = new TextRenderable(renderer, { content: "Listening history", fg: palette.ink });
  const list = new SelectRenderable(renderer, {
    ...selectTheme,
    id: "history-list",
    flexGrow: 1,
    minHeight: 3,
    options: [],
    showDescription: true,
    showSelectionIndicator: true,
  });
  const pageHelp = new TextRenderable(renderer, { content: "", fg: palette.muted });
  pageHelp.visible = false;
  const status = new TextRenderable(renderer, { content: "" });
  const help = new TextRenderable(renderer, { content: "Esc: library  r: refresh  q: quit", fg: palette.muted });
  root.add(heading);
  root.add(list);
  root.add(pageHelp);
  root.add(status);
  root.add(help);

  let page: ListeningEventPage | undefined;
  let pending = false;

  async function load(offset: number): Promise<void> {
    if (pending) return;
    pending = true;
    status.content = "Loading listening history...";
    status.fg = palette.muted;
    try {
      const next = await api.listEvents({ limit: PAGE_SIZE, offset });
      if (root.isDestroyed || renderer.isDestroyed) return;
      const selectedId = page?.offset === next.offset ? list.getSelectedOption()?.value : undefined;
      page = next;
      list.options = page.items.map((event) => ({
        name: event.title,
        description: `${event.recordedAt}  ·  ${event.artist}`,
        value: event.id,
      }));
      const selectedIndex = page.items.findIndex((event) => event.id === selectedId);
      list.setSelectedIndex(Math.max(0, selectedIndex));
      pageHelp.visible = page.offset > 0 || page.total > page.items.length;
      if (pageHelp.visible) {
        pageHelp.content = `${page.offset + 1}-${page.offset + page.items.length} of ${page.total}  PgUp/PgDn: change page`;
      }
      status.content = page.total === 0 ? "No listens recorded yet. Press l on a track in the library." : "";
    } catch (error) {
      if (root.isDestroyed || renderer.isDestroyed) return;
      status.content = describeError(error);
      status.fg = palette.problem;
    } finally {
      pending = false;
    }
  }

  const onKeypress = (key: KeyEvent): void => {
    if (!root.visible || root.isDestroyed || key.defaultPrevented || key.ctrl || key.meta || key.option || key.shift || key.super || key.hyper) return;
    switch (key.name) {
      case "escape":
        options.onBack();
        break;
      case "q":
        options.onQuit?.();
        break;
      case "r":
        void load(page?.offset ?? 0);
        break;
      case "pageup":
      case "pagedown": {
        if (page === undefined) return;
        const offset = page.offset + (key.name === "pageup" ? -PAGE_SIZE : PAGE_SIZE);
        if (offset >= 0 && offset < page.total) void load(offset);
        break;
      }
      default:
        return;
    }
    key.preventDefault();
  };
  renderer.keyInput.on("keypress", onKeypress);
  root.visible = false;

  return {
    root,
    show() { root.visible = true; list.focus(); void load(page?.offset ?? 0); },
    destroy() {
      renderer.keyInput.off("keypress", onKeypress);
      root.destroyRecursively();
    },
  };
}
