import { LocalApiClient, LocalApiProblem } from "../../api/client";
import { createProviderSignInApi, providerPlaylistTracksPath, type MusicPlatform, type ProviderSignInApi } from "../../api/provider-sign-in";
import { startLocalService } from "../../runtime/local-service";
import { endProviderSession, signInToProvider } from "./sign-in-flow";
import { renderTerminalQr } from "./terminal-qr";

type PlaylistTracks = {
  items: unknown[];
  total: number;
  complete: boolean;
  warning?: { message: string } | null;
};

const names: Record<MusicPlatform, string> = {
  netease: "NetEase Cloud Music",
  "qq-music": "QQ Music",
  kugou: "Kugou Music",
};

export function providerUsage(platform: MusicPlatform): string {
  return [
    `  robin ${platform} playlists`,
    `  robin ${platform} tracks <playlist-id>`,
    `  robin ${platform} logout`,
  ].join("\n");
}

export async function runProviderCommand(platform: MusicPlatform, args: readonly string[]): Promise<number> {
  const name = names[platform];
  const [action, playlistId = ""] = args;
  const validAction = (action === "playlists" || action === "logout") && args.length === 1;
  const validId = platform === "netease" ? /^[1-9][0-9]{0,19}$/.test(playlistId) : playlistId.length > 0;
  const validTracks = action === "tracks" && args.length === 2 && validId;
  if (!validAction && !validTracks) {
    process.stderr.write("Usage:\n" + providerUsage(platform) + "\n");
    return 2;
  }

  const abort = new AbortController();
  try {
    const service = await startLocalService();
    const stop = () => abort.abort();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      const api = new LocalApiClient({ port: service.port, token: service.token });
      const signInApi = createProviderSignInApi(api);
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(300_000)]);
      if (action === "logout") {
        await signInApi.clearSavedCredential(platform, signal);
        process.stderr.write(`Cleared the saved ${name} sign-in.\n`);
        return 0;
      }

      const id = await signIn(signInApi, platform, signal);
      try {
        const path = "/provider-sessions/" + encodeURIComponent(id) + "/playlists";
        if (action === "playlists") {
          const playlists = await api.request<{ items: unknown[] }>({ path, signal });
          process.stdout.write(JSON.stringify(playlists, null, 2) + "\n");
          return 0;
        }
        const tracks = await api.request<PlaylistTracks>({ path: providerPlaylistTracksPath(id, playlistId), signal });
        process.stdout.write(JSON.stringify(tracks, null, 2) + "\n");
        if (!tracks.complete) {
          process.stderr.write((tracks.warning?.message ?? "The playlist read is incomplete.") + "\n");
          return 1;
        }
        return 0;
      } finally {
        await endProviderSession(signInApi, id);
      }
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      await service.stop();
    }
  } catch (error) {
    if (abort.signal.aborted) return 130;
    process.stderr.write(errorMessage(error) + "\n");
    return 1;
  }
}

async function signIn(api: ProviderSignInApi, platform: MusicPlatform, signal: AbortSignal): Promise<string> {
  const name = names[platform];
  let shownQr: string | undefined;
  let shownStatus: string | undefined;
  const result = await signInToProvider(api, platform, {
    signal,
    onWaiting(session) {
      if (!process.stderr.isTTY) throw new Error(`Open a terminal to sign in to ${name} with a QR code.`);
      if (session.qr.content !== shownQr) {
        process.stderr.write(renderTerminalQr(session.qr.content, process.stderr.columns, process.stderr.rows) + "\n");
        shownQr = session.qr.content;
      }
      if (session.status !== shownStatus) {
        const message = session.status === "waiting-for-confirmation"
          ? `Confirm the sign-in in the ${name} app.`
          : `Scan the code with the ${name} app.`;
        process.stderr.write(message + "\n");
        shownStatus = session.status;
      }
    },
  });
  if (result.status === "authorized") return result.id;
  if (result.status === "expired") throw new Error("The QR code expired. Run the command again for a new code.");
  if (result.failureCode === "credential-store-error") throw new Error("Robin could not save the local sign-in.");
  throw new Error(`${name} did not authorize the sign-in.`);
}

function errorMessage(error: unknown): string {
  if (error instanceof LocalApiProblem) return error.detail;
  return error instanceof Error ? error.message : "The music platform request failed.";
}
