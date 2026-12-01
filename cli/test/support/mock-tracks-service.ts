import type { Track, TrackPage } from "../../src/api/tracks";

/**
 * An in-memory stand-in for the Kotlin service that follows the track contract from
 * `openapi/robin-v1.yaml`: bearer auth, field validation with field errors, newest-first
 * paging and RFC 9457 problem responses. Used by tests with synthetic data only.
 */

export const MOCK_TOKEN = "test-token";

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly query: string;
  readonly authorization: string | null;
  readonly body: string | null;
}

export interface MockTracksService {
  readonly port: number;
  readonly requests: RecordedRequest[];
  readonly tracks: Track[];
  /** When set, the next request answers with this status instead of the normal behaviour. */
  nextStatus: number | null;
  stop(): void;
}

/** Starts the mock service; pass a port to bring it back where a previous one stopped. */
export function startMockTracksService(port: number = 0): MockTracksService {
  const requests: RecordedRequest[] = [];
  const tracks: Track[] = [];
  let sequence = 0;
  let nextStatus: number | null = null;

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const url = new URL(request.url);
      const body = request.method === "GET" ? null : await request.text();
      requests.push({
        method: request.method,
        path: url.pathname,
        query: url.searchParams.toString(),
        authorization: request.headers.get("authorization"),
        body,
      });

      if (nextStatus !== null) {
        const status = nextStatus;
        nextStatus = null;
        return problem(status, "urn:robin:problem:internal-error", "Internal error", "Robin could not complete the request.");
      }
      if (request.headers.get("authorization") !== `Bearer ${MOCK_TOKEN}`) {
        return new Response(
          JSON.stringify({ type: "urn:robin:problem:unauthorized", title: "Unauthorized", status: 401, detail: "Use the token generated for this Robin session." }),
          { status: 401, headers: { "Content-Type": "application/problem+json", "WWW-Authenticate": "Bearer" } },
        );
      }
      if (url.pathname !== "/api/v1/tracks") {
        return problem(404, "urn:robin:problem:not-found", "Not found", "The requested resource does not exist.");
      }
      if (request.method === "POST") {
        if (!request.headers.get("content-type")?.startsWith("application/json")) {
          return problem(415, "urn:robin:problem:unsupported-media-type", "Unsupported media type", "Send the request body as application/json.");
        }
        let input: unknown;
        try {
          input = JSON.parse(body ?? "");
        } catch {
          return problem(400, "urn:robin:problem:invalid-request", "Invalid request", "The request body must be valid JSON.");
        }
        const errors = validate(input);
        if (errors.length > 0) return invalidRequest(errors);

        sequence += 1;
        const track: Track = {
          id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
          title: (input as { title: string }).title.trim(),
          artist: (input as { artist: string }).artist.trim(),
          favorite: false,
          createdAt: new Date(Date.UTC(2026, 11, 1, 10, 15, sequence)).toISOString(),
        };
        tracks.unshift(track);
        return Response.json(track, { status: 201 });
      }
      if (request.method === "GET") {
        const limit = url.searchParams.get("limit");
        const offset = url.searchParams.get("offset");
        const errors: { field: string; message: string }[] = [];
        const limitValue = limit === null ? 50 : Number(limit);
        const offsetValue = offset === null ? 0 : Number(offset);
        if (limit !== null && (!/^\d+$/.test(limit) || limitValue < 1 || limitValue > 100)) {
          errors.push({ field: "limit", message: "Choose a value from 1 to 100." });
        }
        if (offset !== null && (!/^\d+$/.test(offset))) {
          errors.push({ field: "offset", message: "Choose a value of 0 or more." });
        }
        if (errors.length > 0) return invalidRequest(errors);
        const page: TrackPage = {
          items: tracks.slice(offsetValue, offsetValue + limitValue),
          limit: limitValue,
          offset: offsetValue,
          total: tracks.length,
        };
        return Response.json(page);
      }
      return problem(405, "urn:robin:problem:method-not-allowed", "Method not allowed", "Use GET or POST.");
    },
  });

  return {
    port: server.port as number,
    requests,
    tracks,
    get nextStatus() {
      return nextStatus;
    },
    set nextStatus(value: number | null) {
      nextStatus = value;
    },
    stop: () => server.stop(true),
  };
}

/** A loopback port that nothing listens on, to provoke a connection failure. */
export function closedPort(): number {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = server.port as number;
  server.stop(true);
  return port;
}

function validate(input: unknown): { field: string; message: string }[] {
  const errors: { field: string; message: string }[] = [];
  if (typeof input !== "object" || input === null) {
    return [{ field: "body", message: "Send a JSON object." }];
  }
  for (const field of ["title", "artist"] as const) {
    const value = (input as Record<string, unknown>)[field];
    if (typeof value !== "string" || value.trim().length === 0) {
      errors.push({ field, message: `Enter a non-blank ${field}.` });
    } else if (value.length > 200) {
      errors.push({ field, message: "Use at most 200 characters." });
    }
  }
  for (const key of Object.keys(input)) {
    if (key !== "title" && key !== "artist") errors.push({ field: key, message: "Remove this unknown field." });
  }
  return errors;
}

function invalidRequest(errors: { field: string; message: string }[]): Response {
  return Response.json(
    { type: "urn:robin:problem:invalid-request", title: "Invalid request", status: 400, detail: "Check the supplied fields.", errors },
    { status: 400, headers: { "Content-Type": "application/problem+json" } },
  );
}

function problem(status: number, type: string, title: string, detail: string): Response {
  return new Response(JSON.stringify({ type, title, status, detail }), {
    status,
    headers: { "Content-Type": "application/problem+json" },
  });
}
