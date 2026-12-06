import { playlistEntryCount } from "../../api/playlists";
import { LocalApiProblem, requestFailureMessage } from "../../api/client";
import type { ImportDecision, ImportResult, ProviderPlaylistsApi, ImportPreview, ProviderPlaylist, ProviderPlaylistTracks } from "../../api/provider-playlists";
import { palette } from "../../tui/theme";

const labels = { add: "Add track", reuse: "Reuse track", skip: "Skip playlist entry" };
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Wrap detail fields so long titles, opaque IDs and reasons can be read in a narrow terminal. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  let used = 0;
  for (const { segment } of graphemes.segment(text)) {
    const cells = Bun.stringWidth(segment);
    if (line && used + cells > width) {
      lines.push(line);
      line = "";
      used = 0;
    }
    line += segment;
    used += cells;
  }
  return [...lines, line];
}

interface ReviewControls {
  commit: ProviderPlaylistsApi["commit"];
  repaint(): void;
  refresh(): void;
  openPlaylist(id: string): void;
}

export function createImportReview(playlist: ProviderPlaylist, source: ProviderPlaylistTracks, plan: ImportPreview, controls: ReviewControls) {
  if (plan.entries.length !== source.items.length) throw new Error("Incomplete import plan");
  const counts = { new: 0, duplicate: 0, uncertain: 0, invalid: 0 };
  for (const entry of plan.entries) counts[entry.category]++;
  const decisions: ImportDecision[] = plan.entries.map((row) =>
    row.category === "new" ? "add" : row.category === "duplicate" ? "reuse" : "skip");
  let stage: "review" | "confirm" | "saving" | "success" | "stale" | "invalid" | "error" = "review";
  let confirmFocused = false;
  let pending: AbortController | undefined;
  let result: ImportResult | undefined;
  let problem = "";

  // A repeated occurrence can only reuse an earlier source row when that row is accepted.
  function decisionAt(i: number): ImportDecision {
    const row = plan.entries[i]!;
    const selected = decisions[i]!;
    if (selected === "reuse" && row.category === "duplicate" && row.sourcePosition !== null
      && decisions[row.sourcePosition - 1] === "skip") return "skip";
    return selected;
  }

  function label(i: number) {
    const row = plan.entries[i]!;
    const decision = decisionAt(i);
    if (decision === "skip" && row.category === "uncertain") return "Hold for review (skip)";
    return labels[decision];
  }

  function changeChoice() {
    const row = plan.entries[index];
    if (!row) return;
    const choices: ImportDecision[] = ["skip"];
    if (row.canAdd) choices.push("add");
    const earlierAccepted = source.items.some((item, i) =>
      i < index && item.id === source.items[index]!.id && decisionAt(i) !== "skip");
    if (row.localMatch || ((row.category === "duplicate" || row.category === "uncertain") && earlierAccepted))
      choices.push("reuse");
    decisions[index] = choices[(choices.indexOf(decisionAt(index)) + 1) % choices.length]!;
  }

  async function commit() {
    const current = pending = new AbortController();
    stage = "saving";
    controls.repaint();
    try {
      const saved = await controls.commit(plan.previewId, {
        decisions: decisions.map((_, i) => decisionAt(i)), playlist: { action: "copy", name: playlist.name },
      }, AbortSignal.any([current.signal, AbortSignal.timeout(30_000)]));
      if (current.signal.aborted) return;
      result = saved;
      stage = "success";
    } catch (error) {
      if (current.signal.aborted) return;
      if (error instanceof LocalApiProblem && error.type === "urn:robin:problem:stale-preview") {
        stage = "stale";
        problem = "The import preview is out of date.";
      } else {
        stage = error instanceof LocalApiProblem && error.status === 400 ? "invalid" : "error";
        problem = requestFailureMessage(error, "Could not confirm the import.");
      }
    } finally {
      if (!current.signal.aborted) controls.repaint();
    }
  }

  let index = 0;
  let pageSize = 1;
  let detail = false;
  let scroll = 0;
  let maxScroll = 0;

  function lines(width: number, height: number) {
    const heading = { text: "Import preview · " + playlist.name, color: palette.accent };
    if (stage === "saving") return [heading, { text: "Saving import…" }];
    if (stage === "success" && result) return [heading,
      { text: `Imported · ${result.createdTracks} new track${result.createdTracks === 1 ? "" : "s"} · ${playlistEntryCount(result.addedEntries)}`, color: palette.positive },
      { text: "> Open local playlist (Enter)  Esc Back" }];
    if (stage === "invalid" || stage === "stale" || stage === "error") {
      const action = stage === "invalid" ? "Enter Back to review"
        : stage === "stale" ? "Enter Preview import  Esc Back" : "Enter Retry  Esc Back";
      return [heading, ...wrap(problem, width).slice(0, Math.max(1, height - 2)).map((text) => ({ text })), { text: action }];
    }
    if (stage === "confirm") {
      const accepted = decisions.map((_, i) => decisionAt(i));
      const count = (kind: ImportDecision) => accepted.filter((choice) => choice === kind).length;
      return [heading, { text: "Local library · Create ordered copy" },
        { text: `Add ${count("add")} · Reuse ${count("reuse")} · Skip ${count("skip")}` },
        ...(source.complete ? [] : wrap(`Partial: ${source.items.length} of ${source.total} · ${source.warning.message}`, width)
          .slice(0, Math.max(1, height - 6)).map((text) => ({ text }))),
        { text: (confirmFocused ? "  " : "> ") + "Back to review" },
        { text: (confirmFocused ? "> " : "  ") + "Confirm import" },
        { text: "↑/↓ Choose  Enter Select  Esc Back", color: palette.muted }];
    }
    const entry = plan.entries[index];
    const track = source.items[index];
    if (detail && entry && track) {
      const match = entry.localMatch;
      const fields = [
        `#${index + 1} · ${entry.category} · ${label(index)}`,
        entry.reason,
        "Title: " + track.title, "Artists: " + track.artists.join(", "), "Source ID: " + track.id,
        ...(track.album === null ? [] : ["Album: " + track.album]),
        ...(track.durationMs === null ? [] : [`Duration: ${track.durationMs} ms`]),
        ...(entry.sourcePosition === null ? [] : [`See playlist entry #${entry.sourcePosition}.`]),
        ...(match ? ["Library: " + match.title + " · " + match.artist, "Local ID: " + match.id,
          ...(match.album === null ? [] : ["Local album: " + match.album]),
          ...(match.durationMs === null ? [] : [`Local duration: ${match.durationMs} ms`])] : []),
      ].flatMap((field) => wrap(field, width));
      pageSize = Math.max(1, height - 2);
      maxScroll = Math.max(0, fields.length - pageSize);
      scroll = Math.min(scroll, maxScroll);
      return [heading, ...fields.slice(scroll, scroll + pageSize).map((text) => ({ text })),
        { text: "↑/↓ Scroll  Esc Back", color: palette.muted }];
    }

    const header: { text: string; color?: string }[] = [heading, { text: "Local library · Create ordered copy" },
      { text: `New ${counts.new} · Duplicate ${counts.duplicate}` },
      { text: `Uncertain ${counts.uncertain} · Invalid ${counts.invalid}` }];
    if (!source.complete) {
      const warning = `Partial: ${source.items.length} of ${source.total} · ${source.warning.message}`;
      header.push(...wrap(warning, width).slice(0, Math.max(1, height - header.length - 2))
        .map((text) => ({ text, color: palette.problem })));
    }
    pageSize = Math.max(1, height - header.length - 1);
    const offset = Math.max(0, Math.min(Math.floor(index / pageSize) * pageSize, plan.entries.length - pageSize));
    return [...header, ...plan.entries.slice(offset, offset + pageSize).map((_, i) => ({
      text: `${offset + i === index ? "> " : "  "}${offset + i + 1}. ${label(offset + i)} · ${source.items[offset + i]!.title}`,
      color: offset + i === index ? palette.accent : palette.ink,
    })), ...(plan.entries.length ? [] : [{ text: source.complete ? "Empty playlist." : "No available playlist entries." }]),
    { text: plan.entries.length ? "i Confirm import  Enter Details  Space Choose  Esc Cancel" : "i Confirm import  Esc Cancel", color: palette.muted }];
  }

  function key(name: string): boolean {
    if (stage === "saving") return name === "return" || name === "escape";
    if (stage === "success" && name === "return" && result?.playlistId) { controls.openPlaylist(result.playlistId); return true; }
    if (stage === "invalid" && (name === "return" || name === "escape")) { stage = "review"; return true; }
    if (stage === "stale" && name === "return") { controls.refresh(); return true; }
    if (stage === "error" && name === "return") { void commit(); return true; }
    if (stage === "confirm") {
      if (name === "escape" || (name === "return" && !confirmFocused)) stage = "review";
      else if (name === "up" || name === "down" || name === "tab") confirmFocused = !confirmFocused;
      else if (name === "return") void commit();
      else return false;
      return true;
    }
    if (stage !== "review") return false;
    if (!detail && name === "i") { confirmFocused = false; stage = "confirm"; }
    else if (!detail && name === "space") changeChoice();
    else if (detail && name === "escape") detail = false;
    else if (!detail && name === "return" && plan.entries.length) { detail = true; scroll = 0; }
    else {
      const step = name === "up" ? -1 : name === "down" ? 1 : name === "pageup" ? -pageSize : name === "pagedown" ? pageSize : 0;
      if (!step) return false;
      if (detail) scroll = Math.max(0, Math.min(maxScroll, scroll + step));
      else index = Math.max(0, Math.min(plan.entries.length - 1, index + step));
    }
    return true;
  }

  return { lines, key, stop: () => pending?.abort() };
}
