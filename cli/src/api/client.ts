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

    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body,
      signal: options.signal,
    });

    if (!response.ok) {
      throw new LocalApiError(response.status, await response.text());
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }
}

/** A non-2xx answer from the local service. Mapping to problem details arrives with #8. */
export class LocalApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`The local service answered with HTTP ${status}.`);
    this.name = "LocalApiError";
  }
}
