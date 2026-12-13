import type { MessageSummary } from "../../shared/api-types";
import { formatDateTime, formatRelative, senderName } from "../lib/format";
import { Avatar } from "./Avatar";
import { CopyButton } from "./CopyButton";
import { MailIcon, PaperclipIcon } from "./icons";

interface Props {
  messages: MessageSummary[];
  unreadIds: ReadonlySet<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  now: number;
  address: string;
}

export function MessageList({ messages, unreadIds, selectedId, onSelect, now, address }: Props) {
  if (messages.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
        <span className="relative grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-400">
          <MailIcon className="size-6" />
          <span className="absolute -top-1 -right-1 size-3 rounded-full bg-brand-500 ring-4 ring-white dark:ring-slate-900" />
        </span>
        <p className="mt-4 font-semibold">Waiting for incoming mail</p>
        <p className="mt-1 max-w-xs text-sm text-pretty text-slate-500 dark:text-slate-400">
          New messages appear here automatically. Send something to this address to try it.
        </p>
        <div className="mt-5 flex max-w-full items-center gap-2 rounded-xl bg-slate-50 py-1.5 pr-1.5 pl-3 ring-1 ring-slate-200 ring-inset dark:bg-slate-950 dark:ring-slate-800">
          <span className="truncate font-mono text-sm">{address}</span>
          <CopyButton text={address} className="py-1.5" />
        </div>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Messages">
      {messages.map((m) => {
        const active = m.id === selectedId;
        const unread = unreadIds.has(m.id);
        const name = senderName(m.from);
        return (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => onSelect(m.id)}
              aria-current={active ? "true" : undefined}
              className={`relative flex w-full gap-3 px-4 py-3 text-left transition-colors duration-150 focus-visible:-outline-offset-2 ${
                active ? "bg-brand-50 dark:bg-brand-500/10" : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
              }`}
            >
              {active && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-brand-600" />}
              <Avatar name={name} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className={`truncate text-sm ${unread ? "font-bold" : "font-medium text-slate-700 dark:text-slate-300"}`}>
                    {name}
                  </span>
                  <time
                    className={`shrink-0 text-xs tabular-nums ${unread ? "font-semibold text-brand-700 dark:text-brand-400" : "text-slate-500 dark:text-slate-400"}`}
                    dateTime={new Date(m.receivedAt).toISOString()}
                    title={formatDateTime(m.receivedAt)}
                  >
                    {formatRelative(m.receivedAt, now)}
                  </time>
                </span>
                <span className="mt-0.5 flex items-center gap-1.5">
                  <span className={`truncate text-sm ${unread ? "font-semibold" : "text-slate-700 dark:text-slate-300"}`}>
                    {m.subject || "(no subject)"}
                  </span>
                  {m.attachmentCount > 0 && (
                    <PaperclipIcon className="size-3.5 shrink-0 text-slate-400" aria-label="Has attachments" />
                  )}
                  {unread && <span className="ml-auto size-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}
                </span>
                {m.preview && (
                  <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">{m.preview}</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
