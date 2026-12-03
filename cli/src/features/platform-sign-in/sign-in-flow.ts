import { setTimeout as delay } from "node:timers/promises";
import type {
  MusicPlatform,
  ProviderSignInApi,
  ProviderSignInResult,
  WaitingProviderSession,
} from "../../api/provider-sign-in";

interface SignInOptions {
  readonly signal: AbortSignal;
  readonly onWaiting: (session: WaitingProviderSession) => void;
}

/**
 * Report each waiting state and honor the server's next poll interval. The caller
 * owns the authorized session and can use it until it calls endProviderSession.
 */
export async function signInToProvider(
  api: ProviderSignInApi,
  platform: MusicPlatform,
  { signal, onWaiting }: SignInOptions,
): Promise<ProviderSignInResult> {
  let session = await api.start(platform, signal);
  if (session.platform !== platform) throw new Error("The service started a session for a different platform.");
  const id = session.id;
  let keepSession = false;

  try {
    for (;;) {
      signal.throwIfAborted();
      switch (session.status) {
        case "authorized":
          keepSession = true;
          return session;
        case "expired":
        case "failed":
          return session;
        case "waiting-for-scan":
        case "waiting-for-confirmation":
          if (!session.qr?.content || !Number.isSafeInteger(session.pollAfterMs) || session.pollAfterMs <= 0) {
            throw new Error("The service did not return a usable sign-in challenge.");
          }
          onWaiting(session);
          await delay(session.pollAfterMs, undefined, { signal });
          session = await api.poll(id, signal);
          if (session.id !== id || session.platform !== platform) {
            throw new Error("The service returned a different sign-in session.");
          }
          break;
        default:
          throw new Error("The service returned an unknown sign-in status.");
      }
    }
  } finally {
    if (!keepSession) await endProviderSession(api, id);
  }
}

export async function endProviderSession(api: ProviderSignInApi, id: string): Promise<void> {
  try {
    await api.cancel(id, AbortSignal.timeout(1_500));
  } catch {
    // If the service is unavailable, its session will also be discarded on exit.
  }
}
