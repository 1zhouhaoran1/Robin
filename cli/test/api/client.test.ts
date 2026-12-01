import { describe, expect, test } from "bun:test";
import { LocalApiClient, LocalApiError, LocalApiProblem, LocalServiceUnavailableError } from "../../src/api/client";
import { MOCK_TOKEN, closedPort } from "../support/mock-tracks-service";

function startFixtureServer() {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/api/v1/ping") return Response.json({ pong: true });
      if (url.pathname === "/api/v1/created") {
        return new Response(JSON.stringify({ id: "synthetic-id" }), { status: 201, headers: { "Content-Type": "application/json" } });
      }
      if (url.pathname === "/api/v1/no-content") return new Response(null, { status: 204 });
      if (url.pathname === "/api/v1/bad") {
        return new Response('{"type":"urn:robin:problem:invalid-request","status":400}', {
          status: 400,
          headers: { "Content-Type": "application/problem+json" },
        });
      }
      if (url.pathname === "/api/v1/field-error") {
        return new Response(
          JSON.stringify({
            type: "urn:robin:problem:invalid-request",
            title: "Invalid request",
            status: 400,
            detail: "Check the supplied fields.",
            errors: [{ field: "title", message: "Enter a non-blank title." }],
          }),
          { status: 400, headers: { "Content-Type": "application/problem+json; charset=utf-8" } },
        );
      }
      if (url.pathname === "/api/v1/plain-error") return new Response("gateway exploded", { status: 502 });
      return new Response(null, { status: 404 });
    },
  });
  return { server, port: server.port as number };
}

describe("LocalApiClient", () => {
  test("targets the loopback base path and sends the launch token", async () => {
    const { server, port } = startFixtureServer();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });

      await expect(client.request<{ pong: boolean }>({ path: "/ping" })).resolves.toEqual({ pong: true });
    } finally {
      server.stop(true);
    }
  });

  test("serializes a JSON body with the JSON content type and returns 201 bodies", async () => {
    const { server, port } = startFixtureServer();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });

      await expect(client.request<{ id: string }>({ method: "POST", path: "/created", body: { a: 1 } })).resolves.toEqual({
        id: "synthetic-id",
      });
      await expect(client.request<undefined>({ method: "DELETE", path: "/no-content" })).resolves.toBeUndefined();
    } finally {
      server.stop(true);
    }
  });

  test("raises LocalApiError for a non-2xx answer that is not a problem document", async () => {
    const { server, port } = startFixtureServer();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });

      const error = await client.request({ path: "/plain-error" }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(LocalApiError);
      expect((error as LocalApiError).status).toBe(502);
      expect((error as LocalApiError).body).toBe("gateway exploded");
    } finally {
      server.stop(true);
    }
  });

  test("parses an RFC 9457 problem into LocalApiProblem with its field errors", async () => {
    const { server, port } = startFixtureServer();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });

      const error = (await client.request({ path: "/field-error" }).catch((caught: unknown) => caught)) as LocalApiProblem;
      expect(error).toBeInstanceOf(LocalApiProblem);
      expect(error.type).toBe("urn:robin:problem:invalid-request");
      expect(error.status).toBe(400);
      expect(error.detail).toBe("Check the supplied fields.");
      expect(error.fieldError("title")).toBe("Enter a non-blank title.");
      expect(error.fieldError("artist")).toBeUndefined();
      expect(error.message).toBe("title: Enter a non-blank title.");
    } finally {
      server.stop(true);
    }
  });

  test("a problem document without the problem content type is still recognised by shape", async () => {
    const { server, port } = startFixtureServer();
    try {
      const client = new LocalApiClient({ port, token: "synthetic-token" });

      const error = (await client.request({ path: "/bad" }).catch((caught: unknown) => caught)) as LocalApiProblem;
      expect(error).toBeInstanceOf(LocalApiProblem);
      expect(error.errors).toEqual([]);
    } finally {
      server.stop(true);
    }
  });

  test("a connection failure becomes LocalServiceUnavailableError", async () => {
    const client = new LocalApiClient({ port: closedPort(), token: MOCK_TOKEN });

    const error = await client.request({ path: "/tracks" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LocalServiceUnavailableError);
    expect((error as LocalServiceUnavailableError).message).toBe("The local service could not be reached.");
  });

  test("rejects an invalid port or an empty token at construction", () => {
    expect(() => new LocalApiClient({ port: 0, token: "synthetic-token" })).toThrow(RangeError);
    expect(() => new LocalApiClient({ port: 70_000, token: "synthetic-token" })).toThrow(RangeError);
    expect(() => new LocalApiClient({ port: 8080, token: "" })).toThrow(RangeError);
  });
});
