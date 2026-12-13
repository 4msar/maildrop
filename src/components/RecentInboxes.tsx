import { useEffect, useRef } from "react";
import { ApiRequestError, api } from "../lib/api";
import { formatDuration, formatRelative } from "../lib/format";
import { forgetInbox, rememberInbox, useRecentInboxes } from "../lib/recentInboxes";
import { navigate } from "../lib/router";
import { ClockIcon, MailIcon } from "./icons";

/** Inboxes opened in this browser that still exist on the server. */
export function RecentInboxes() {
  const { list: recent, now } = useRecentInboxes();
  const checked = useRef(new Set<string>());

  // Check each stored inbox once against the server: drop the ones that expired or were
  // deleted (possibly from another device), and refresh the expiry of the rest. A plain read
  // is used, not a heartbeat, so viewing the home page does not keep inboxes alive.
  useEffect(() => {
    for (const r of recent) {
      if (checked.current.has(r.username)) continue;
      checked.current.add(r.username);
      api.getInbox(r.username).then(
        ({ inbox }) => rememberInbox(inbox, false),
        (err) => {
          if (err instanceof ApiRequestError && err.isGone) forgetInbox(r.username);
          // Other errors (network, rate limit): keep the entry.
        },
      );
    }
  }, [recent]);

  if (recent.length === 0) return null;

  return (
    <section aria-labelledby="recent-heading" className="mt-8">
      <h2 id="recent-heading" className="mb-3 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
        Your recent inboxes
      </h2>
      <ul className="surface divide-y divide-slate-100 overflow-hidden dark:divide-slate-800">
        {recent.map((r) => (
          <li key={r.username}>
            <a
              href={`/inbox/${r.username}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                navigate(`/inbox/${r.username}`);
              }}
              className="group flex items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-slate-50 focus-visible:-outline-offset-2 dark:hover:bg-slate-800/60"
            >
              <MailIcon className="size-4 shrink-0 text-brand-600" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-sm font-medium">{r.address}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Opened {formatRelative(r.openedAt, now)}
                </span>
              </span>
              <span
                className="flex shrink-0 items-center gap-1 text-xs text-slate-500 dark:text-slate-400"
                title="Time left before this inbox is deleted"
              >
                <ClockIcon className="size-3.5" />
                {formatDuration(r.expiresAt - now)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
