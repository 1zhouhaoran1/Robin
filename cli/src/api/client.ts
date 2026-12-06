/**
 * HTTP client for the local Robin service.
 *
 * The CLI starts the service on loopback and uses the port assigned at launch.
 * Every request carries the per-launch token as a bearer credential. Request
 * and response types for each operation live next to that operation.
 */

export interface LocalApiClientOptions {
  /** Port the local service reported for this launch. */
  readonly port: number;
  /** Per-launch token the CLI generated and passed to the service. */
  readonly token: string;
}

export interface RequestOptions {
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Path below `/api/v1`, starting with a slash. */
  readonly path: string;
  readonly query?: Record<string, string | number | undefined>;
  readonly body?: unknown;
  readonly signal?: AbortSignal;
}

/** One entry of the `errors` array in a problem response. */
export interface FieldError {
  readonly field: string;
  readonly message: string;
}

/**
 * An error answer in the contract's RFC 9457 shape. `type` is the stable
 * `urn:robin:problem:*` identifier and `errors` names the fields to fix.
 */
export class LocalApiProblem extends Error {
  constructor(
    readonly type: string,
    readonly title: string,
    readonly status: number,
    readonly detail: string,
    readonly errors: readonly FieldError[] = [],
  ) {
    super(errors.length > 0 ? errors.map((error) => `${error.field}: ${error.message}`).join(" ") : detail);
    this.name = "LocalApiProblem";
  }

  fieldError(field: string): string | undefined {
    return this.errors.find((error) => error.field === field)?.message;
  }
}

/** The service could not be reached: it never started, it stopped, or the connection broke. */
export class LocalServiceUnavailableError extends Error {
  constructor(message: string, override readonly cause?: unknown) {
    super(message);
    this.name = "LocalServiceUnavailableError";
  }
}

/** A non-2xx answer that was not a problem document. */
export class LocalApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`The local service answered with HTTP ${status}.`);
    this.name = "LocalApiError";
  }
}

/** Report a failed request without exposing the raw response body. */
export function requestFailureMessage(error: unknown, fallback: string): string {
  if (error instanceof LocalApiProblem || error instanceof LocalServiceUnavailableError || error instanceof LocalApiError) {
    return error.message;
  }
  if (error instanceof Error && error.name === "TimeoutError") return "The request timed out.";
  return fallback;
}

export class LocalApiClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(options: LocalApiClientOptions) {
    if (!Number.isInteger(options.port) || options.port <= 0 || options.port > 65_535) {
      throw new RangeError(`Invalid local service port: ${options.port}`);
    }
    if (options.token.length === 0) {
      throw new RangeError("The local service token must not be empty.");
    }
    this.baseUrl = `http://127.0.0.1:${options.port}/api/v1`;
    this.token = options.token;
  }

  async request<T>(options: RequestOptions): Promise<T> {
    const url = new URL(`${this.baseUrl}${options.path}`);
    for (const [name, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(name, String(value));
      }
    }

    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}` };
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method ?? "GET",
        headers,
        body,
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new LocalServiceUnavailableError("The local service could not be reached.", error);
    }

    if (!response.ok) {
      const text = await response.text();
      const problem = parseProblem(text, response.headers.get("content-type"));
      if (problem) throw problem;
      throw new LocalApiError(response.status, text);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }
}

function parseProblem(body: string, contentType: string | null): LocalApiProblem | undefined {
  if (contentType && !contentType.includes("application/problem+json")) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const record = parsed as Record<string, unknown>;
  if (typeof record.type !== "string" || typeof record.status !== "number") return undefined;
  const errors = Array.isArray(record.errors)
    ? record.errors.flatMap((entry) => {
        if (typeof entry !== "object" || entry === null) return [];
        const { field, message } = entry as Record<string, unknown>;
        return typeof field === "string" && typeof message === "string" ? [{ field, message }] : [];
      })
    : [];
  return new LocalApiProblem(
    record.type,
    typeof record.title === "string" ? record.title : "Error",
    record.status,
    typeof record.detail === "string" ? record.detail : "The local service rejected the request.",
    errors,
  );
}
