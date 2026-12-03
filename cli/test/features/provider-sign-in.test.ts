import { afterEach, expect, test } from "bun:test";
import { LocalApiClient } from "../../src/api/client";
import {
  createProviderSignInApi,
  providerPlaylistTracksPath,
  type ProviderSession,
  type WaitingProviderSession,
} from "../../src/api/provider-sign-in";
import { endProviderSession, signInToProvider } from "../../src/features/platform-sign-in/sign-in-flow";

const PATH = "/api/v1/provider-sessions";
const TOKEN = "test-local-launch-token";
const FIRST = { id: "00000000-0000-4000-8000-000000000001", platform: "netease" } as const;
const SECOND = { ...FIRST, id: "00000000-0000-4000-8000-000000000002" } as const;
const WAITING = {
  ...FIRST,
  status: "waiting-for-scan",
  qr: { content: "https://example.invalid/robin/qr", expiresAt: "2030-01-01T00:00:00Z" },
  pollAfterMs: 4,
} as const satisfies WaitingProviderSession;

let stopServer: (() => void) | undefined;

afterEach(() => {
  stopServer?.();
  stopServer = undefined;
});

function mockSessions(...responses: ProviderSession[]) {
  const requests: string[] = [];
  const startBodies: unknown[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      if (request.headers.get("authorization") !== `Bearer ${TOKEN}`) {
        return new Response(null, { status: 401 });
      }

      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      if (request.method === "POST") startBodies.push(await request.json());

      const session = responses.shift();
      if (!session) return new Response(null, { status: 404 });
      return Response.json(session, { status: request.method === "POST" ? 201 : 200 });
    },
  });
  stopServer = () => { server.stop(true); };
  if (server.port === undefined) throw new Error("Mock service did not bind a port.");

  return {
    api: createProviderSignInApi(new LocalApiClient({ port: server.port, token: TOKEN })),
    requests,
    startBodies,
  };
}

test("reports scan and confirmation, then leaves the authorized session available", async () => {
  const confirmation = { ...WAITING, status: "waiting-for-confirmation" } as const;
  const authorized = { ...FIRST, status: "authorized" } as const;
  const { api, requests, startBodies } = mockSessions(WAITING, confirmation, authorized);
  const seen: WaitingProviderSession[] = [];

  const result = await signInToProvider(api, "netease", {
    signal: new AbortController().signal,
    onWaiting: (session) => { seen.push(session); },
  });

  expect(seen).toEqual([WAITING, confirmation]);
  expect(result).toEqual(authorized);
  expect(startBodies).toEqual([{ platform: "netease" }]);
  expect(requests).toEqual([`POST ${PATH}`, `GET ${PATH}/${FIRST.id}`, `GET ${PATH}/${FIRST.id}`]);

  await endProviderSession(api, result.id);
  expect(requests.at(-1)).toBe(`DELETE ${PATH}/${FIRST.id}`);
});

test("restores saved sign-in without a QR code and clears the credential via its own endpoint", async () => {
  const authorized = { ...FIRST, status: "authorized" } as const;
  const { api, requests } = mockSessions(authorized);
  const signal = new AbortController().signal;

  expect(await signInToProvider(api, "netease", {
    signal,
    onWaiting: () => { throw new Error("Restored sign-in must skip the QR code."); },
  })).toEqual(authorized);

  await api.clearSavedCredential("netease", signal);
  expect(requests).toEqual([`POST ${PATH}`, "DELETE /api/v1/provider-credentials/netease"]);
});

test("ends an expired session and starts a fresh challenge on retry", async () => {
  const expired = { ...FIRST, status: "expired" } as const;
  const retry = { ...WAITING, ...SECOND, qr: { ...WAITING.qr, content: "https://example.invalid/robin/new-qr" } };
  const authorized = { ...SECOND, status: "authorized" } as const;
  const { api, requests } = mockSessions(WAITING, expired, retry, authorized);
  const seen: WaitingProviderSession[] = [];
  const options = {
    signal: new AbortController().signal,
    onWaiting: (session: WaitingProviderSession) => { seen.push(session); },
  };

  expect(await signInToProvider(api, "netease", options)).toEqual(expired);
  expect(await signInToProvider(api, "netease", options)).toEqual(authorized);
  expect(seen).toEqual([WAITING, retry]);
  expect(requests).toEqual([
    `POST ${PATH}`, `GET ${PATH}/${FIRST.id}`, `DELETE ${PATH}/${FIRST.id}`,
    `POST ${PATH}`, `GET ${PATH}/${SECOND.id}`,
  ]);
});

test("cancels a waiting session even after the sign-in signal has been aborted", async () => {
  const { api, requests } = mockSessions(WAITING);
  const abort = new AbortController();

  await expect(signInToProvider(api, "netease", {
    signal: abort.signal,
    onWaiting: () => { abort.abort(); },
  })).rejects.toMatchObject({ name: "AbortError" });
  expect(requests).toEqual([`POST ${PATH}`, `DELETE ${PATH}/${FIRST.id}`]);
});

test("a QQ Music sign-in cannot adopt a Kugou session returned by a poll", async () => {
  const { api, requests, startBodies } = mockSessions(
    { ...WAITING, platform: "qq-music" },
    { ...SECOND, platform: "kugou", status: "authorized" },
  );
  await expect(signInToProvider(api, "qq-music", {
    signal: new AbortController().signal,
    onWaiting: () => {},
  })).rejects.toThrow("different sign-in session");
  expect(startBodies).toEqual([{ platform: "qq-music" }]);
  expect(requests.at(-1)).toBe(`DELETE ${PATH}/${FIRST.id}`);
});

test("a mismatched initial platform is rejected before its challenge is displayed", async () => {
  const { api, requests } = mockSessions({ ...WAITING, platform: "qq-music" });
  await expect(signInToProvider(api, "kugou", {
    signal: new AbortController().signal,
    onWaiting: () => { throw new Error("Unexpected QR display"); },
  })).rejects.toThrow("different platform");
  expect(requests).toEqual([`POST ${PATH}`]);
});

test("opaque playlist IDs stay inside one URL path segment", () => {
  for (const [id, encoded] of [
    ["remote:mix/收藏?part#frag%2F;\\", "remote%3Amix%2F%E6%94%B6%E8%97%8F%3Fpart%23frag%252F%3B%5C"],
    [".", "%2E;"],
    ["..", "%2E%2E;"],
    ["123456", "123456"],
  ] as const) {
    const url = new URL(providerPlaylistTracksPath(FIRST.id, id), "http://localhost");
    expect(url.pathname).toBe("/provider-sessions/" + FIRST.id + "/playlists/" + encoded + "/tracks");
    expect(url.search).toBe("");
    expect(url.hash).toBe("");
  }
});
