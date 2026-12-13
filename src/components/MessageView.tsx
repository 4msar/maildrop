import { useCallback, useEffect, useState } from "react";
import type { MessageDetail } from "../../shared/api-types";
import { ApiRequestError, api } from "../lib/api";
import { formatBytes, formatDateTime, senderAddress, senderName } from "../lib/format";
import { Avatar } from "./Avatar";
import { HtmlPreview } from "./HtmlPreview";
import { ArrowLeftIcon, ChevronDownIcon, DownloadIcon, PaperclipIcon, TrashIcon } from "./icons";

type Tab = "html" | "text" | "headers";

const PREVIEWABLE_IMAGES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

interface Props {
  username: string;
  messageId: string;
  onBack: () => void;
  onDeleted: (id: string) => void;
  onGone: () => void;
}

export function MessageView({ username, messageId, onBack, onDeleted, onGone }: Props) {
  const [message, setMessage] = useState<MessageDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("html");
  const [deleting, setDeleting] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    // The component is keyed by message id, so state starts fresh for each message.
    let cancelled = false;
    api
      .getMessage(username, messageId)
      .then(({ message }) => {
        if (cancelled) return;
        setMessage(message);
        setTab(message.html ? "html" : "text");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiRequestError && err.status === 410) return onGone();
        setError(err instanceof Error ? err.message : "Could not load this message.");
      });
    return () => {
      cancelled = true;
    };
  }, [username, messageId, onGone]);

  const attachmentUrl = useCallback(
    (index: number) => api.attachmentUrl(username, messageId, index, true),
    [username, messageId],
  );

  async function remove() {
    setDeleting(true);
    try {
      await api.deleteMessage(username, messageId);
      onDeleted(messageId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete this message.");
      setDeleting(false);
    }
  }

  const backButton = (
    <button
      type="button"
      onClick={onBack}
      aria-label="Back to inbox"
      title="Back to inbox"
      className="btn-icon lg:hidden"
    >
      <ArrowLeftIcon className="size-4" />
    </button>
  );

  if (error) {
    return (
      <div className="p-6">
        {backButton}
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700 ring-1 ring-red-200 ring-inset dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900/60">
          {error}
        </p>
      </div>
    );
  }

  if (!message) {
    return (
      <div className="animate-pulse space-y-4 p-6" aria-busy="true" aria-label="Loading message">
        <div className="h-6 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-full bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="h-64 rounded bg-slate-100 dark:bg-slate-800/60" />
      </div>
    );
  }

  const tabs: Array<{ id: Tab; label: string; show: boolean }> = [
    { id: "html", label: "HTML", show: message.html !== null },
    { id: "text", label: "Text", show: true },
    { id: "headers", label: "Headers", show: true },
  ];

  return (
    <article className="flex h-full flex-col">
      <header className="border-b border-slate-100 px-3 pt-3 pb-3 sm:px-5 sm:pt-4 dark:border-slate-800">
        <div className="flex items-start gap-2">
          {backButton}
          <h2 className="min-w-0 flex-1 pt-1 text-lg font-semibold text-balance break-words sm:text-xl">
            {message.subject || "(no subject)"}
          </h2>
          <div className="flex shrink-0 gap-1.5">
            <a href={api.rawUrl(username, messageId)} download title="Download .eml" aria-label="Download .eml" className="btn btn-secondary px-2.5 sm:px-3">
              <DownloadIcon className="size-4" />
              <span className="hidden sm:inline">.eml</span>
            </a>
            <button
              type="button"
              onClick={remove}
              disabled={deleting}
              aria-label="Delete message"
              title="Delete message"
              className="btn btn-danger px-2.5 sm:px-3"
            >
              <TrashIcon className="size-4" />
              <span className="hidden sm:inline">{deleting ? "Deleting…" : "Delete"}</span>
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-3">
          <Avatar name={senderName(message.from)} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="min-w-0 truncate text-sm">
                <span className="font-semibold">{senderName(message.from)}</span>{" "}
                <span className="text-slate-500 dark:text-slate-400">&lt;{senderAddress(message.from)}&gt;</span>
              </p>
              <time className="shrink-0 text-xs text-slate-500 tabular-nums dark:text-slate-400" dateTime={new Date(message.receivedAt).toISOString()}>
                {formatDateTime(message.receivedAt)}
              </time>
            </div>
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              aria-expanded={showDetails}
              aria-controls="message-details"
              className="group -ml-1 mt-0.5 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              {showDetails ? "Hide details" : "Show details"}
              <ChevronDownIcon className={`size-3.5 transition-transform duration-200 ${showDetails ? "rotate-180" : ""}`} />
            </button>
          </div>
        </div>

        {showDetails && (
          <dl id="message-details" className="fade-in mt-2 grid sm:ml-13 grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950/60">
            <dt className="text-slate-500 dark:text-slate-400">From</dt>
            <dd className="break-all">{message.from}</dd>
            {message.to && (
              <>
                <dt className="text-slate-500 dark:text-slate-400">To</dt>
                <dd className="break-all">{message.to}</dd>
              </>
            )}
            {message.cc && (
              <>
                <dt className="text-slate-500 dark:text-slate-400">Cc</dt>
                <dd className="break-all">{message.cc}</dd>
              </>
            )}
            <dt className="text-slate-500 dark:text-slate-400">Received</dt>
            <dd>{formatDateTime(message.receivedAt)}</dd>
          </dl>
        )}

        {message.attachments.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2 sm:ml-13" aria-label="Attachments">
            {message.attachments.map((a) => (
              <li key={a.index}>
                <a
                  href={api.attachmentUrl(username, messageId, a.index)}
                  download={a.filename}
                  className="flex max-w-xs items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-sm shadow-[0_0_0_1px_rgb(15_23_42/0.1)] transition-shadow duration-150 hover:shadow-[0_0_0_1px_var(--color-brand-500)] dark:bg-slate-800/60 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.1)]"
                >
                  {PREVIEWABLE_IMAGES.has(a.mimeType) ? (
                    <img src={api.attachmentUrl(username, messageId, a.index, true)} alt="" className="size-7 rounded object-cover" loading="lazy" />
                  ) : (
                    <PaperclipIcon className="size-4 shrink-0 text-slate-400" />
                  )}
                  <span className="truncate">{a.filename}</span>
                  <span className="shrink-0 text-xs text-slate-500 tabular-nums">{formatBytes(a.size)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}

        {message.malformed && (
          <p className="mt-3 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/60">
            This message could not be parsed. Download the .eml file to inspect it.
          </p>
        )}
      </header>

      <div role="tablist" aria-label="Message format" className="flex gap-1 border-b border-slate-100 px-3 py-2 sm:px-5 dark:border-slate-800">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3 py-1 text-sm font-medium transition-colors duration-150 ${
                tab === t.id
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto" role="tabpanel">
        {tab === "html" && message.html !== null && (
          <HtmlPreview html={message.html} attachments={message.attachments} attachmentUrl={attachmentUrl} />
        )}
        {tab === "text" &&
          (message.text ? (
            // React escapes text content, so this is always rendered as plain text.
            <pre className="p-4 font-sans text-sm leading-relaxed whitespace-pre-wrap break-words sm:p-6">{message.text}</pre>
          ) : (
            <p className="p-6 text-sm text-slate-500">This message has no plain-text part.</p>
          ))}
        {tab === "headers" && (
          <table className="w-full text-left font-mono text-xs">
            <tbody>
              {message.headers.map((h, i) => (
                <tr key={i} className="border-b border-slate-100 align-top even:bg-slate-50/60 dark:border-slate-800 dark:even:bg-slate-950/40">
                  <th className="py-1.5 pr-3 pl-4 font-semibold whitespace-nowrap text-slate-600 sm:pl-5 dark:text-slate-300">{h.key}</th>
                  <td className="py-1.5 pr-4 break-all">{h.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(message.textTruncated || message.htmlTruncated) && (
          <p className="p-4 text-xs text-slate-500">
            This message body was truncated for display. Download the .eml file for the full content.
          </p>
        )}
      </div>
    </article>
  );
}
