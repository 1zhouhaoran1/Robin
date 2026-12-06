import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing";
import { LocalApiClient } from "../../src/api/client";
import { createPlaylistsApi } from "../../src/api/playlists";
import { createProviderPlaylistsApi } from "../../src/api/provider-playlists";
import { createProviderSignInApi } from "../../src/api/provider-sign-in";
import { createTracksApi } from "../../src/api/tracks";
import { resolveJava, resolveServerJar, startLocalService } from "../../src/runtime/local-service";
import { mountLibraryApp } from "../../src/tui/app";

export async function withLibrary(
  database: string, visit: (client: LocalApiClient) => Promise<void>, jar = resolveServerJar(),
) {
  const service = await startLocalService({
    launchCommand: [resolveJava(), "-jar", jar!, "--robin.library-path=" + database],
  });
  try {
    await visit(new LocalApiClient(service));
  } finally {
    await service.stop();
  }
}

export async function showsFrame(setup: TestRendererSetup, text: string) {
  const deadline = performance.now() + 8000;
  do {
    await setup.flush();
    if (setup.captureCharFrame().includes(text)) return;
    await Bun.sleep(20);
  } while (performance.now() < deadline);
  throw new Error("Missing " + text + "\n" + setup.captureCharFrame());
}

export async function withScreen(client: LocalApiClient, visit: (setup: TestRendererSetup) => Promise<void>) {
  await using setup = await createTestRenderer({ width: 100, height: 28 });
  const app = mountLibraryApp(setup.renderer, createTracksApi(client), {
    playlists: createPlaylistsApi(client), providerSignIn: createProviderSignInApi(client),
    providerPlaylists: createProviderPlaylistsApi(client), reduceMotion: true,
  });
  try {
    await visit(setup);
  } finally {
    app.destroy();
  }
}
