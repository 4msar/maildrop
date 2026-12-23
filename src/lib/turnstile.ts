import { TURNSTILE_ACTION } from "../../shared/api-types";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TIMEOUT_MS = 30_000;

interface Turnstile {
  render(container: HTMLElement, options: Record<string, unknown>): string | undefined;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      loading = null; // Let the next attempt load it again.
      script.remove();
      reject(new Error("Could not load the security check. Disable any content blocker for this site and try again."));
    };
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}

/** Runs a challenge and returns its single-use token. The widget is visible only if it needs a click. */
export async function getTurnstileToken(siteKey: string): Promise<string> {
  const turnstile = await loadTurnstile();
  const container = document.createElement("div");
  container.className = "fixed inset-x-0 bottom-6 z-50 flex justify-center";
  document.body.append(container);

  let widgetId: string | undefined;
  let timer: number | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new Error("The security check failed. Please try again."));
      const startTimer = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(fail, TIMEOUT_MS);
      };
      startTimer();
      widgetId = turnstile.render(container, {
        sitekey: siteKey,
        action: TURNSTILE_ACTION,
        appearance: "interaction-only",
        retry: "never",
        callback: resolve,
        "error-callback": fail,
        "timeout-callback": fail,
        "unsupported-callback": () => reject(new Error("This browser is not supported by the security check.")),
        // No deadline while the visitor is solving it; Turnstile has its own timeout.
        "before-interactive-callback": () => window.clearTimeout(timer),
        "after-interactive-callback": startTimer,
      });
    });
  } finally {
    window.clearTimeout(timer);
    if (widgetId) turnstile.remove(widgetId);
    container.remove();
  }
}
