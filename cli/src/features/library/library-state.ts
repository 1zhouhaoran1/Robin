import { LocalApiProblem, LocalServiceUnavailableError } from "../../api/client";
import type { ListeningHistoryApi } from "../../api/listening-history";
import type { Track, TracksApi } from "../../api/tracks";

/** What the library view shows. Rendered by the screen; owned here so it can be tested without a terminal. */
export interface LibrarySnapshot {
  readonly tracks: readonly Track[];
  readonly total: number;
  readonly offset: number;
  readonly loading: boolean;
  /** The applied search text; empty means the whole library. */
  readonly query: string;
  /** Human-readable failure, or null. Shown prominently. */
  readonly problem: string | null;
  /** Last successful action, or null. */
  readonly notice: string | null;
}

export type TrackActionResult =
  | { readonly ok: true; readonly track: Track }
  | { readonly ok: false; readonly error: unknown };

/** Kept as the name for the create action's result; every track action answers in this shape. */
export type AddTrackResult = TrackActionResult;

export type DeleteTrackResult = { readonly ok: true } | { readonly ok: false; readonly error: unknown };

const PAGE_SIZE = 50;
const EMPTY: LibrarySnapshot = { tracks: [], total: 0, offset: 0, loading: false, query: "", problem: null, notice: null };

/**
 * View state and business rules for the library. Validation is left to the service,
 * which is the single source of truth for the contract; failures are turned into
 * messages that name the field to fix.
 */
export class LibraryController {
  private state: LibrarySnapshot = EMPTY;
  private refreshId = 0;
  private readonly listeners = new Set<() => void>();

  constructor(readonly tracks: TracksApi, onChange?: () => void) {
    if (onChange) this.listeners.add(onChange);
  }

  get snapshot(): LibrarySnapshot {
    return this.state;
  }

  /** Runs `listener` after every change. Returns a function that unsubscribes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(patch: Partial<LibrarySnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  async refresh(offset = this.state.offset): Promise<void> {
    const refreshId = ++this.refreshId;
    const query = this.state.query;
    const load = (pageOffset: number) => this.tracks.listTracks({
      limit: PAGE_SIZE,
      offset: pageOffset,
      q: query || undefined,
    });
    this.set({ loading: true, problem: null });
    try {
      let page = await load(offset);
      if (refreshId !== this.refreshId) return;
      if (offset > 0 && offset >= page.total) {
        // The previous last page can disappear after deleting its final track.
        const lastOffset = Math.max(0, Math.floor((page.total - 1) / PAGE_SIZE) * PAGE_SIZE);
        page = await load(lastOffset);
      }
      if (refreshId === this.refreshId) {
        this.set({ tracks: page.items, total: page.total, offset: page.offset, loading: false });
      }
    } catch (error) {
      if (refreshId === this.refreshId) {
        this.set({ loading: false, problem: describeError(error) });
      }
    }
  }

  async movePage(direction: -1 | 1): Promise<void> {
    const offset = this.state.offset + direction * PAGE_SIZE;
    if (this.state.loading || offset < 0 || offset >= this.state.total) return;
    await this.refresh(offset);
  }

  /** Applies a search (trimmed) and reloads from the first page. */
  async search(query: string): Promise<void> {
    this.set({ query: query.trim(), tracks: [], total: 0, offset: 0, notice: null });
    await this.refresh();
  }

  async addTrack(input: { readonly title: string; readonly artist: string }): Promise<AddTrackResult> {
    this.set({ notice: null, problem: null });
    try {
      const track = await this.tracks.createTrack(input);
      this.set({ notice: `Added "${track.title}" by ${track.artist}.` });
      await this.refresh();
      return { ok: true, track };
    } catch (error) {
      this.set({ problem: describeError(error) });
      return { ok: false, error };
    }
  }

  async updateTrack(id: string, input: { readonly title: string; readonly artist: string }): Promise<TrackActionResult> {
    this.set({ notice: null, problem: null });
    try {
      const track = await this.tracks.updateTrack(id, input);
      this.set({ notice: `Saved "${track.title}" by ${track.artist}.` });
      await this.refresh();
      return { ok: true, track };
    } catch (error) {
      this.set({ problem: describeError(error) });
      return { ok: false, error };
    }
  }

  async deleteTrack(id: string): Promise<DeleteTrackResult> {
    this.set({ notice: null, problem: null });
    const title = this.state.tracks.find((track) => track.id === id)?.title;
    try {
      await this.tracks.deleteTrack(id);
      this.set({ notice: title === undefined ? "Deleted the track." : `Deleted "${title}".` });
      await this.refresh();
      return { ok: true };
    } catch (error) {
      this.set({ problem: describeError(error) });
      return { ok: false, error };
    }
  }

  async confirmMerge(keep: string, remove: string, version: string): Promise<void> {
    this.dismissMessages();
    try {
      const track = await this.tracks.confirmMerge(keep, remove, version);
      this.set({ notice: `Merged tracks. Kept "${track.title}" by ${track.artist}.` });
    } catch (error) {
      await this.refresh();
      this.set({ problem: describeError(error) });
      return;
    }
    await this.refresh();
  }

  async toggleFavorite(track: Track): Promise<TrackActionResult> {
    this.set({ notice: null, problem: null });
    try {
      const updated = await this.tracks.setFavorite(track.id, !track.favorite);
      this.set({
        notice: updated.favorite ? `Marked "${updated.title}" as a favorite.` : `Removed "${updated.title}" from favorites.`,
      });
      await this.refresh();
      return { ok: true, track: updated };
    } catch (error) {
      this.set({ problem: describeError(error) });
      return { ok: false, error };
    }
  }

  async recordListen(history: ListeningHistoryApi, trackId: string): Promise<void> {
    this.set({ notice: null, problem: null });
    try {
      const event = await history.recordListen(trackId);
      this.set({ notice: `Recorded a listen for "${event.title}" by ${event.artist}.` });
    } catch (error) {
      this.set({ problem: describeError(error) });
    }
  }

  dismissMessages(): void {
    this.set({ notice: null, problem: null });
  }
}

/** Maps any failure from the local API to one sentence the user can act on. */
export function describeError(error: unknown): string {
  if (error instanceof LocalServiceUnavailableError) {
    return "Robin's local service is not responding. It may have stopped; press r to retry or restart Robin.";
  }
  if (error instanceof LocalApiProblem) {
    return error.errors.length > 0
      ? error.errors.map((entry) => `${entry.field}: ${entry.message}`).join(" ")
      : error.detail;
  }
  if (error instanceof Error && error.message) return `Something went wrong: ${error.message}`;
  return "Something went wrong.";
}
