import { useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { checkUsername } from "../../shared/username";
import { api } from "../lib/api";
import { navigate } from "../lib/router";
import { ArrowRightIcon, ClockIcon, EyeIcon, MailIcon, ShieldIcon, ShuffleIcon } from "./icons";
import { RecentInboxes } from "./RecentInboxes";

const stagger = (i: number) => ({ "--i": i }) as CSSProperties;

const SAMPLE_MESSAGES = [
  { from: "Acme Cloud", subject: "Your verification code is 482 913", time: "now", unread: true },
  { from: "Northwind", subject: "Confirm your email address", time: "2 min", unread: true },
  { from: "Contoso News", subject: "Welcome aboard — here's what's next", time: "5 min", unread: false },
];

const FEATURES: { icon: ReactNode; title: string; body: string }[] = [
  {
    icon: <EyeIcon className="size-4" />,
    title: "Public by design",
    body: "Anyone who knows an address can read it. Never use it for anything private.",
  },
  {
    icon: <ClockIcon className="size-4" />,
    title: "Auto-expiring",
    body: "Kept alive while open. Deleted after 24 hours without a visit.",
  },
  {
    icon: <ShieldIcon className="size-4" />,
    title: "Safe preview",
    body: "HTML is sanitized and sandboxed; remote images are blocked by default.",
  },
];

export function HomePage({ domain }: { domain: string }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"custom" | "random" | null>(null);

  async function openRandom() {
    setBusy("random");
    setError(null);
    try {
      const { inbox } = await api.openInbox();
      navigate(`/inbox/${inbox.username}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create an inbox.");
      setBusy(null);
    }
  }

  function openCustom(e: FormEvent) {
    e.preventDefault();
    const check = checkUsername(name);
    if (!check.ok) {
      setError(
        check.reason === "reserved_username"
          ? "That name is reserved. Please choose another."
          : "Use 3-32 characters: lowercase letters, digits, and single . _ or - between them.",
      );
      return;
    }
    setBusy("custom");
    // The inbox page opens (and creates) the inbox and handles server-side errors.
    navigate(`/inbox/${check.username}`);
  }

  return (
    <main className="relative isolate overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-[radial-gradient(60%_60%_at_50%_0%,color-mix(in_oklch,var(--color-brand-500)_14%,transparent),transparent)] dark:bg-[radial-gradient(60%_60%_at_50%_0%,color-mix(in_oklch,var(--color-brand-500)_18%,transparent),transparent)]"
      />

      <div className="mx-auto grid max-w-6xl gap-12 px-4 pt-14 pb-16 sm:pt-20 lg:grid-cols-[1.1fr_1fr] lg:items-start lg:gap-16">
        <section>
          <p
            className="enter inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-[0_0_0_1px_rgb(15_23_42/0.08)] dark:bg-slate-900 dark:text-slate-300 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
            style={stagger(0)}
          >
            <span className="size-1.5 rounded-full bg-brand-500" />
            No signup · Deleted 24h after you leave
          </p>

          <h1
            className="enter mt-5 text-4xl font-bold tracking-tight text-balance sm:text-5xl lg:text-6xl"
            style={stagger(1)}
          >
            Disposable email,{" "}
            <span className="bg-linear-to-r/oklch from-brand-600 to-cyan-500 bg-clip-text text-transparent">
              instantly
            </span>
            .
          </h1>

          <p className="enter mt-4 max-w-lg text-lg text-pretty text-slate-600 dark:text-slate-400" style={stagger(2)}>
            A throwaway inbox for sign-ups, testing and one-time codes. Messages show up live, no account needed.
          </p>

          <div
            className="enter mt-8 rounded-2xl bg-white p-2 shadow-[0_0_0_1px_rgb(15_23_42/0.06),0_1px_2px_-1px_rgb(15_23_42/0.06),0_8px_24px_-8px_rgb(15_23_42/0.12)] dark:bg-slate-900 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
            style={stagger(3)}
          >
            <form onSubmit={openCustom} noValidate>
              <label htmlFor="username" className="sr-only">
                Inbox name
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex min-w-0 flex-1 items-center rounded-xl bg-slate-50 ring-brand-500/30 transition-shadow focus-within:ring-2 dark:bg-slate-950">
                  <input
                    id="username"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setError(null);
                    }}
                    placeholder="pick-a-name"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={32}
                    aria-invalid={error !== null}
                    aria-describedby={error ? "username-error" : undefined}
                    className="min-w-0 flex-1 bg-transparent py-3.5 pl-4 font-mono text-[15px] outline-none placeholder:text-slate-400"
                  />
                  <span className="truncate pr-4 font-mono text-[15px] text-slate-400">@{domain}</span>
                </div>
                <button
                  type="submit"
                  disabled={busy !== null || name.trim() === ""}
                  className="press group inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3.5 pr-4 pl-5 font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  {busy === "custom" ? "Opening…" : "Open inbox"}
                  <ArrowRightIcon className="nudge size-4" />
                </button>
              </div>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-3 pb-1">
              <span className="text-sm text-slate-500 dark:text-slate-400">No name in mind?</span>
              <button
                type="button"
                onClick={openRandom}
                disabled={busy !== null}
                className="press inline-flex items-center gap-2 rounded-lg bg-brand-600 py-2 pr-3.5 pl-3 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
              >
                <ShuffleIcon className="size-4" />
                {busy === "random" ? "Creating…" : "Generate a random address"}
              </button>
            </div>
          </div>

          {error && (
            <p id="username-error" role="alert" className="alert-in mt-3 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="enter" style={stagger(4)}>
            <RecentInboxes />
          </div>
        </section>

        <InboxPreview domain={domain} />
      </div>

      <section aria-label="How maildrop works" className="mx-auto max-w-6xl px-4 pb-20">
        <ul className="grid gap-px overflow-hidden rounded-2xl bg-slate-200 sm:grid-cols-3 dark:bg-slate-800">
          {FEATURES.map((f, i) => (
            <li key={f.title} className="enter bg-white p-6 dark:bg-slate-900" style={stagger(5 + i)}>
              <span className="grid size-8 place-items-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-500">
                {f.icon}
              </span>
              <h2 className="mt-4 font-semibold">{f.title}</h2>
              <p className="mt-1 text-sm text-pretty text-slate-600 dark:text-slate-400">{f.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function InboxPreview({ domain }: { domain: string }) {
  return (
    <figure
      aria-label="Example of an inbox receiving messages"
      className="enter hidden overflow-hidden rounded-2xl bg-white shadow-[0_0_0_1px_rgb(15_23_42/0.06),0_1px_2px_-1px_rgb(15_23_42/0.06),0_24px_48px_-16px_rgb(15_23_42/0.18)] lg:block dark:bg-slate-900 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
      style={stagger(3)}
    >
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <span className="grid size-8 place-items-center rounded-lg bg-brand-600 text-white">
          <MailIcon className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-mono text-sm font-medium">hello@{domain}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Waiting for mail · updates live</p>
        </div>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {SAMPLE_MESSAGES.map((m, i) => (
          <li key={m.subject} className="arrive flex items-start gap-3 px-5 py-4" style={stagger(i)}>
            <span
              className={`mt-1.5 size-2 shrink-0 rounded-full ${m.unread ? "bg-brand-500" : "bg-transparent"}`}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <p className={`truncate text-sm ${m.unread ? "font-semibold" : "text-slate-600 dark:text-slate-400"}`}>
                  {m.from}
                </p>
                <span className="shrink-0 text-xs text-slate-400">{m.time}</span>
              </div>
              <p className="mt-0.5 truncate text-sm text-slate-600 dark:text-slate-400">{m.subject}</p>
            </div>
          </li>
        ))}
      </ul>
      <figcaption className="bg-slate-50 px-5 py-3 text-xs text-slate-500 dark:bg-slate-950/50 dark:text-slate-400">
        Example only. Your inbox starts empty.
      </figcaption>
    </figure>
  );
}
