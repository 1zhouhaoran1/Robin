import type { LocalApiClient } from "./client";

export type MusicPlatform = "netease" | "qq-music" | "kugou";

interface ProviderSessionIdentity {
  readonly id: string;
  readonly platform: MusicPlatform;
}

export interface WaitingProviderSession extends ProviderSessionIdentity {
  readonly status: "waiting-for-scan" | "waiting-for-confirmation";
  readonly qr: { readonly content: string; readonly expiresAt: string };
  readonly pollAfterMs: number;
}

export type ProviderSignInResult = ProviderSessionIdentity & (
  | { readonly status: "authorized" }
  | { readonly status: "expired" }
  | {
      readonly status: "failed";
      readonly failureCode: "authorization-rejected" | "provider-error" | "credential-store-error";
    }
);

export type ProviderSession = WaitingProviderSession | ProviderSignInResult;

export interface ProviderSignInApi {
  start(platform: MusicPlatform, signal: AbortSignal): Promise<ProviderSession>;
  poll(id: string, signal: AbortSignal): Promise<ProviderSession>;
  cancel(id: string, signal: AbortSignal): Promise<void>;
  clearSavedCredential(platform: MusicPlatform, signal: AbortSignal): Promise<void>;
}

const SESSIONS = "/provider-sessions";

/** The service owns credentials. The client works with session IDs and status only. */
export function createProviderSignInApi(client: LocalApiClient): ProviderSignInApi {
  return {
    start: (platform, signal) =>
      client.request<ProviderSession>({ method: "POST", path: SESSIONS, body: { platform }, signal }),
    poll: (id, signal) => client.request<ProviderSession>({ path: SESSIONS + "/" + encodeURIComponent(id), signal }),
    cancel: (id, signal) =>
      client.request<void>({ method: "DELETE", path: SESSIONS + "/" + encodeURIComponent(id), signal }),
    clearSavedCredential: (platform, signal) =>
      client.request<void>({ method: "DELETE", path: "/provider-credentials/" + platform, signal }),
  };
}
