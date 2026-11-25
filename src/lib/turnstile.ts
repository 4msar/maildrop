// Cloudflare Turnstile: fetches a single-use token for creating an inbox. The widget runs in
// a floating container that only becomes visible if the visitor must interact with it.

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export const TURNSTILE_ACTION = "create_inbox";

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      appearance: "interaction-only";
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
    },
  ): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile unavailable")));
    script.onerror = () => {
      scriptPromise = null;
      script.remove();
      reject(new Error("Turnstile failed to load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** Runs a Turnstile challenge and resolves with a fresh, single-use token. */
export async function getTurnstileToken(siteKey: string): Promise<string> {
  const turnstile = await loadScript();
  const container = document.createElement("div");
  container.className = "fixed bottom-4 left-1/2 z-50 -translate-x-1/2";
  document.body.appendChild(container);

  return new Promise<string>((resolve, reject) => {
    let widgetId: string | undefined;
    const done = (fn: () => void) => {
      if (widgetId !== undefined) turnstile.remove(widgetId);
      container.remove();
      fn();
    };
    const failed = () => done(() => reject(new Error("Verification failed")));
    widgetId = turnstile.render(container, {
      sitekey: siteKey,
      action: TURNSTILE_ACTION,
      appearance: "interaction-only",
      callback: (token) => done(() => resolve(token)),
      "error-callback": failed,
      "expired-callback": failed,
      "timeout-callback": failed,
    });
  });
}
