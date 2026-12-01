import { describe, expect, test } from "bun:test";
import { LocalApiClient, LocalApiError } from "../../src/api/client";

interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | null;
  readonly contentType: string | null;
  readonly body: string | null;
}

function startMockService() {
  const requests: RecordedRequest[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      requests.push({
        method: request.method,
        path: url.pathname + url.search,
        authorization: request.headers.get("authorization"),
        contentType: request.headers.get("content-type"),
        body: request.method === "GET" ? null : await request.text(),
      });

      if (url.pathname === "/api/v1/ping") {
        return Response.json({ pong: true });
      }
      if (url.pathname === "/api/v1/created") {
        return new Response(JSON.stringify({ id: "synthetic-id" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.pathname === "/api/v1/no-content") {
        return new Response(null, { status: 204 });
      }
      if (url.pathname === "/api/v1/bad") {
        return new Response('{"type":"urn:robin:problem:invalid-request","status":400}', {
          status: 400,
          headers: { "Content-Type": "application/problem+json" },
        });
      }
      return new Response(null, { status: 404 });
    },
  });
  return { server, port: server.port as number, requests };
}

describe("LocalApiClient", () => {
  test("targets the loopback base path and sends the launch token", async () => {
    const { server, port, requests } = startMockService();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });

      await expect(client.request<{ pong: boolean }>({ path: "/ping" })).resolves.toEqual({ pong: true });

      expect(requests).toHaveLength(1);
      expect(requests[0]?.path).toBe("/api/v1/ping");
      expect(requests[0]?.authorization).toBe("Bearer synthetic-token");
    } finally {
      server.stop(true);
    }
  });

  test("appends defined query parameters and skips undefined ones", async () => {
    const { server, port, requests } = startMockService();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });
      await client.request({ path: "/ping", query: { limit: 10, offset: 0, cursor: undefined } });

      expect(requests[0]?.path).toBe("/api/v1/ping?limit=10&offset=0");
    } finally {
      server.stop(true);
    }
  });

  test("serializes a JSON body with the JSON content type", async () => {
    const { server, port, requests } = startMockService();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });
      await client.request<{ id: string }>({
        method: "POST",
        path: "/created",
        body: { title: "Midnight Walk", artist: "North Harbor" },
      });

      expect(requests[0]?.method).toBe("POST");
      expect(requests[0]?.contentType).toBe("application/json");
      expect(JSON.parse(requests[0]?.body ?? "")).toEqual({ title: "Midnight Walk", artist: "North Harbor" });
    } finally {
      server.stop(true);
    }
  });

  test("returns the parsed body for a 201 response and undefined for 204", async () => {
    const { server, port } = startMockService();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });

      await expect(client.request<{ id: string }>({ method: "POST", path: "/created", body: {} })).resolves.toEqual({
        id: "synthetic-id",
      });
      await expect(client.request<undefined>({ method: "DELETE", path: "/no-content" })).resolves.toBeUndefined();
    } finally {
      server.stop(true);
    }
  });

  test("raises LocalApiError with the status and raw body for non-2xx answers", async () => {
    const { server, port } = startMockService();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });

      const error = await client.request({ path: "/bad" }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(LocalApiError);
      expect((error as LocalApiError).status).toBe(400);
      expect((error as LocalApiError).body).toContain("urn:robin:problem:invalid-request");
    } finally {
      server.stop(true);
    }
  });

  test("rejects an invalid port or an empty token at construction", () => {
    expect(() => new LocalApiClient({ port: 0, token: "synthetic-token" })).toThrow(RangeError);
    expect(() => new LocalApiClient({ port: 70_000, token: "synthetic-token" })).toThrow(RangeError);
    expect(() => new LocalApiClient({ port: 8080, token: "" })).toThrow(RangeError);
  });
});
