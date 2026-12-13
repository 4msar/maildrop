import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { checkUsername } from "../../shared/username";
import { useInbox } from "../hooks/useInbox";
import { useMailAlerts } from "../hooks/useMailAlerts";
import { formatDuration, formatRelative } from "../lib/format";
import { navigate } from "../lib/router";
import { CopyButton } from "./CopyButton";
import { AlertIcon, BellIcon, BellOffIcon, ClockIcon, EyeIcon, InboxIcon, MailIcon, PlusIcon, RefreshIcon, TrashIcon, VolumeIcon, VolumeOffIcon } from "./icons";
import { MessageList } from "./MessageList";
import { MessageView } from "./MessageView";
import { RoutingBadge } from "./RoutingBadge";

function DeleteInboxConfirm({
  address,
  messageCount,
  onCancel,
  onConfirm,
}: {
  address: string;
  messageCount: number;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete this inbox.");
      setBusy(false);
    }
  }

  return (
    <div
      role="alertdialog"
      aria-labelledby="delete-inbox-title"
      aria-describedby="delete-inbox-desc"
      className="fade-in mt-4 rounded-xl bg-red-50 p-4 ring-1 ring-red-200 ring-inset dark:bg-red-950/30 dark:ring-red-900/60"
    >
      <p id="delete-inbox-title" className="text-sm font-semibold text-red-800 dark:text-red-200">
        Delete this inbox?
      </p>
      <p id="delete-inbox-desc" className="mt-1 text-sm text-red-700 dark:text-red-300">
        <span className="font-medium break-all">{address}</span>
        {messageCount > 0 ? ` and its ${messageCount} message${messageCount === 1 ? "" : "s"}` : ""} will be
        removed permanently, and new mail to it will bounce. Anyone can open this address again later as an empty
        inbox.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={confirm}
          disabled={busy}
          className="btn bg-red-600 text-white hover:bg-red-700"
        >
          {busy ? "Deleting…" : "Delete inbox"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          autoFocus
          className="btn btn-secondary"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function CenteredCard({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-md px-4 py-20 text-center">
      <div className="enter surface p-8">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          {icon}
        </span>
        <h1 className="mt-4 text-xl font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function InboxPage({ username, domain }: { username: string; domain: string }) {
  const valid = checkUsername(username);
  if (!valid.ok) {
    return (
      <CenteredCard title="That address isn't valid" icon={<AlertIcon className="size-5" />}>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          {valid.reason === "reserved_username" ? "This name is reserved." : "Inbox names use 3-32 lowercase letters, digits, '.', '_' or '-'."}
        </p>
        <button type="button" onClick={() => navigate("/")} className="btn btn-primary mt-6">
          Choose another address
        </button>
      </CenteredCard>
    );
  }
  return <ReopenableInbox key={valid.username} username={valid.username} domain={domain} />;
}

function ReopenableInbox({ username, domain }: { username: string; domain: string }) {
  // Bumping the key remounts the inbox, which opens it again with fresh state.
  const [attempt, setAttempt] = useState(0);
  return <Inbox key={attempt} username={username} domain={domain} reopen={() => setAttempt((a) => a + 1)} />;
}

function Inbox({ username, domain, reopen }: { username: string; domain: string; reopen: () => void }) {
  const inbox = useInbox(username);
  const [selectedId, setSelectedIdState] = useState<string | null>(() => {
    const m = new URLSearchParams(window.location.search).get("m");
    return m && /^[0-9a-z]{26}$/.test(m) ? m : null;
  });
  // Mirror the selected message in ?m= so a message can be linked to directly.
  const setSelectedId = (id: string | null) => {
    setSelectedIdState(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("m", id);
    else url.searchParams.delete("m");
    window.history.replaceState(null, "", url);
  };
  const now = useNow(30_000);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [reconfiguring, setReconfiguring] = useState(false);
  const address = inbox.inbox?.address ?? `${username}@${domain}`;
  const alerts = useMailAlerts({
    username,
    messages: inbox.messages,
    ready: inbox.status === "ready",
    onOpenMessage: setSelectedId,
  });
  const { markRead, unreadCount } = alerts;

  useEffect(() => {
    if (selectedId) markRead(selectedId);
  }, [selectedId, markRead]);

  useEffect(() => {
    document.title = `${unreadCount > 0 ? `(${unreadCount}) ` : ""}${address} · Maildrop`;
    return () => {
      document.title = "Maildrop · Disposable email, instantly";
    };
  }, [address, unreadCount]);

  if (inbox.status === "expired") {
    return (
      <CenteredCard title="This inbox has expired" icon={<ClockIcon className="size-5" />}>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          No one visited <span className="font-mono font-medium break-all">{address}</span> for 24 hours, so it and its
          messages were deleted. You can open it again as a fresh, empty inbox.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <button
            type="button"
            onClick={reopen}
            className="btn btn-primary"
          >
            Reopen this address
          </button>
          <button type="button" onClick={() => navigate("/")} className="btn btn-secondary">
            New address
          </button>
        </div>
      </CenteredCard>
    );
  }

  if (inbox.status === "error") {
    return (
      <CenteredCard title="Couldn't open this inbox" icon={<AlertIcon className="size-5" />}>
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{inbox.error}</p>
        <button type="button" onClick={reopen} className="btn btn-primary mt-6">
          Try again
        </button>
      </CenteredCard>
    );
  }

  const expiresIn = inbox.inbox ? inbox.inbox.expiresAt - now : null;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6">
      <section className="enter surface p-4 sm:p-5" aria-label="Inbox address">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="hidden size-11 shrink-0 place-items-center rounded-xl bg-brand-600 text-white shadow-sm sm:grid">
              <MailIcon className="size-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">Your inbox</p>
                {inbox.routing && <RoutingBadge status={inbox.routing} />}
                {inbox.routing === "not_configured" && (
                  <button
                    type="button"
                    disabled={reconfiguring}
                    onClick={async () => {
                      setReconfiguring(true);
                      await inbox.reconfigureRouting();
                      setReconfiguring(false);
                    }}
                    title="Create the Email Routing rule for this address (and the inbox, if missing)"
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-brand-600/30 ring-inset hover:bg-brand-50 disabled:opacity-60 dark:text-brand-300 dark:ring-brand-500/40 dark:hover:bg-brand-800/30"
                  >
                    <RefreshIcon className={`size-3 ${reconfiguring ? "animate-spin" : ""}`} />
                    {reconfiguring ? "Reconfiguring…" : "Reconfigure"}
                  </button>
                )}
              </div>
              <p className="mt-0.5 font-mono text-lg font-semibold break-all sm:text-xl">{address}</p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <CopyButton text={address} />
            <button type="button" onClick={() => navigate("/")} className="btn btn-secondary">
              <PlusIcon className="size-4" />
              New
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={!inbox.inbox || confirmingDelete}
              aria-label="Delete inbox"
              title="Delete inbox"
              className="btn btn-danger"
            >
              <TrashIcon className="size-4" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          </div>
        </div>
        {confirmingDelete && (
          <DeleteInboxConfirm
            address={address}
            messageCount={inbox.messages.length}
            onCancel={() => setConfirmingDelete(false)}
            onConfirm={async () => {
              await inbox.deleteInbox();
              navigate("/");
            }}
          />
        )}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <span className="chip" title="Visiting keeps the inbox alive">
            <ClockIcon className="size-3.5" />
            {expiresIn !== null ? `Kept alive while open · otherwise deleted in ${formatDuration(expiresIn)}` : "Opening inbox…"}
          </span>
          <span className="chip">
            <EyeIcon className="size-3.5" />
            Public: anyone with this address can read it
          </span>
        </div>
      </section>

      {inbox.error && (
        <p role="alert" className="fade-in mt-4 flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/60">
          <AlertIcon className="size-4 shrink-0" />
          {inbox.error} Retrying automatically.
        </p>
      )}

      <div className="enter surface mt-4 grid grid-cols-1 overflow-hidden lg:h-[calc(100dvh-16rem)] lg:min-h-[32rem] lg:grid-cols-[22rem_1fr]" style={{ "--i": 1 } as CSSProperties}>
        <section className={`min-w-0 min-h-0 flex-col border-slate-100 lg:border-r dark:border-slate-800 ${selectedId ? "hidden lg:flex" : "flex"}`}>
          <div className="flex items-center justify-between border-b border-slate-100 py-1.5 pr-2 pl-4 dark:border-slate-800">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              Messages
              {inbox.messages.length > 0 && (
                <span className="font-normal text-slate-500 tabular-nums dark:text-slate-400">{inbox.messages.length}</span>
              )}
              {unreadCount > 0 && (
                <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                  {unreadCount} new
                </span>
              )}
            </h2>
            <div className="flex items-center gap-0.5">
              {alerts.permission !== "unsupported" && (
                <button
                  type="button"
                  onClick={() => void alerts.toggleNotify()}
                  disabled={alerts.permission === "denied"}
                  aria-pressed={alerts.notify}
                  aria-label={alerts.notify ? "Turn off desktop notifications" : "Turn on desktop notifications"}
                  title={
                    alerts.permission === "denied"
                      ? "Notifications are blocked for this site in your browser settings"
                      : alerts.notify
                        ? "Desktop notifications on"
                        : "Notify me about new mail"
                  }
                  className={`btn-icon ${alerts.notify ? "text-brand-600 dark:text-brand-400" : ""}`}
                >
                  {alerts.notify ? <BellIcon className="size-4" /> : <BellOffIcon className="size-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={alerts.toggleSound}
                aria-pressed={alerts.sound}
                aria-label={alerts.sound ? "Mute new mail sound" : "Play a sound for new mail"}
                title={alerts.sound ? "Sound on" : "Sound off"}
                className={`btn-icon ${alerts.sound ? "text-brand-600 dark:text-brand-400" : ""}`}
              >
                {alerts.sound ? <VolumeIcon className="size-4" /> : <VolumeOffIcon className="size-4" />}
              </button>
              <button
                type="button"
                onClick={() => void inbox.refresh()}
                aria-label="Refresh messages"
                className="btn-icon"
                title={inbox.lastUpdated ? `Refresh · updated ${formatRelative(inbox.lastUpdated, now)}` : "Refresh"}
              >
                <RefreshIcon className={`size-4 ${inbox.refreshing ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {inbox.status === "loading" ? (
              <ul className="animate-pulse divide-y divide-slate-100 dark:divide-slate-800" aria-busy="true" aria-label="Loading messages">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="flex gap-3 px-4 py-4">
                    <div className="size-10 shrink-0 rounded-full bg-slate-200 dark:bg-slate-800" />
                    <div className="flex-1 space-y-2 pt-1">
                      <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-800" />
                      <div className="h-3 w-3/4 rounded bg-slate-100 dark:bg-slate-800/60" />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <MessageList
                messages={inbox.messages}
                unreadIds={alerts.unreadIds}
                selectedId={selectedId}
                onSelect={setSelectedId}
                now={now}
                address={address}
              />
            )}
          </div>
        </section>

        <section className={`min-w-0 min-h-0 ${selectedId ? "block" : "hidden lg:block"}`}>
          {selectedId ? (
            <MessageView
              key={selectedId}
              username={username}
              messageId={selectedId}
              onBack={() => setSelectedId(null)}
              onDeleted={(id) => {
                inbox.removeMessage(id);
                setSelectedId(null);
              }}
              onGone={inbox.onGone}
            />
          ) : (
            <div className="hidden h-full flex-col items-center justify-center gap-3 bg-slate-50/60 p-10 text-center lg:flex dark:bg-slate-950/30">
              <span className="grid size-12 place-items-center rounded-full bg-white text-slate-400 shadow-[0_0_0_1px_rgb(15_23_42/0.07)] dark:bg-slate-900 dark:text-slate-500 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.07)]">
                <InboxIcon className="size-5" />
              </span>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {inbox.messages.length > 0 ? "Select a message to read it." : "Messages you receive will open here."}
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
