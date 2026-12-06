import { LocalApiClient, LocalApiError, LocalApiProblem, LocalServiceUnavailableError } from "../../api/client";
import { createProviderPlaylistsApi } from "../../api/provider-playlists";
import { createProviderSignInApi, providerNames, type MusicPlatform, type ProviderSignInApi } from "../../api/provider-sign-in";
import { startLocalService } from "../../runtime/local-service";
import { endProviderSession, signInToProvider } from "./sign-in-flow";
import { renderTerminalQr } from "./terminal-qr";

export function providerUsage(platform: MusicPlatform): string {
  return [
    `  robin ${platform} playlists`,
    `  robin ${platform} tracks <playlist-id>`,
    `  robin ${platform} logout`,
  ].join("\n");
}

export async function runProviderCommand(platform: MusicPlatform, args: readonly string[]): Promise<number> {
  const name = providerNames[platform];
  const [action, playlistId = ""] = args;
  const validAction = (action === "playlists" || action === "logout") && args.length === 1;
  const validId = platform === "netease" ? /^[1-9][0-9]{0,19}$/.test(playlistId) : playlistId.length > 0;
  const validTracks = action === "tracks" && args.length === 2 && validId;
  if (!validAction && !validTracks) {
    if (action === "tracks") {
      process.stderr.write(`The tracks command needs one playlist ID. Use an ID from the ${platform} playlists command.\n`);
    } else {
      process.stderr.write(`Choose a ${name} command from the list below.\n`);
    }
    process.stderr.write(providerUsage(platform) + "\n");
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
        const playlistApi = createProviderPlaylistsApi(api);
        if (action === "playlists") {
          const playlists = await playlistApi.list(id, signal);
          process.stdout.write(JSON.stringify(playlists, null, 2) + "\n");
          return 0;
        }
        const tracks = await playlistApi.tracks(id, playlistId, signal);
        process.stdout.write(JSON.stringify(tracks, null, 2) + "\n");
        if (!tracks.complete) {
          process.stderr.write((tracks.warning?.message ?? "The playlist read is incomplete.") + " Run the command again to retry the read.\n");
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
    process.stderr.write(errorMessage(error, platform) + "\n");
    return 1;
  }
}

async function signIn(api: ProviderSignInApi, platform: MusicPlatform, signal: AbortSignal): Promise<string> {
  const name = providerNames[platform];
  let shownQr: string | undefined;
  let shownStatus: string | undefined;
  const result = await signInToProvider(api, platform, {
    signal,
    onWaiting(session) {
      if (!process.stderr.isTTY) throw new Error(`The ${name} QR code needs an interactive terminal. Run the command again with stderr attached to the terminal.`);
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
  if (result.failureCode === "credential-store-error") {
    throw new Error("Robin could not save the sign-in. Check write access to the local credential directory and run the command again.");
  }
  if (result.failureCode === "provider-error") throw new Error(`${name} could not complete sign-in. Run the command again to retry.`);
  throw new Error(`${name} did not authorize sign-in. Run the command again and approve the request in the app.`);
}

function errorMessage(error: unknown, platform: MusicPlatform): string {
  // User cancellation returns exit 130 before this point. Both fetch and the
  // sign-in polling delay can be interrupted by the command deadline.
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return "The platform request timed out. Run the command again to retry.";
  }
  if (error instanceof LocalServiceUnavailableError) {
    return "Robin lost contact with the local service. Run the command again to restart it.";
  }
  if (error instanceof LocalApiProblem) {
    switch (error.type) {
      case "urn:robin:problem:playlist-not-found":
        return `${error.message} Use an ID from the ${platform} playlists command.`;
      case "urn:robin:problem:provider-session-not-found":
      case "urn:robin:problem:provider-sign-in-required":
        return "The platform session ended. Run the command again to sign in.";
      case "urn:robin:problem:provider-not-enabled":
        return `${providerNames[platform]} is unavailable in this build. Choose another music platform.`;
      case "urn:robin:problem:invalid-request":
        return "The service rejected the request. Use --help to check the command arguments.";
      default:
        return `${error.message} Run the command again to retry.`;
    }
  }
  if (error instanceof LocalApiError) return `${error.message} Run the command again to retry.`;
  return error instanceof Error ? error.message : "The music platform request failed. Run the command again to retry.";
}
