// Inboxes recently opened in this browser, kept in localStorage for the home page list.
// Only the name, address and expiry are stored; the server stays the source of truth, so
// the home page re-checks each entry and drops the ones that expired or were deleted.

import { useCallback, useEffect, useState } from "react";
import type { InboxInfo } from "../../shared/api-types";
import { checkUsername } from "../../shared/username";
import { readJson, writeJson } from "./storage";

const KEY = "maildrop:recent-inboxes";
const MAX_ENTRIES = 10;
/** Same-tab change notification; the `storage` event only fires in other tabs. */
const CHANGE_EVENT = "maildrop:recent-inboxes-changed";

export interface RecentInbox {
  username: string;
  address: string;
  expiresAt: number;
  openedAt: number;
}

function isRecentInbox(v: unknown): v is RecentInbox {
  const r = v as RecentInbox;
  return (
    typeof r === "object" &&
    r !== null &&
    checkUsername(r.username).ok &&
    typeof r.address === "string" &&
    typeof r.expiresAt === "number" &&
    typeof r.openedAt === "number"
  );
}

/** Stored entries that have not passed their expiry, newest first. */
export function listRecentInboxes(now = Date.now()): RecentInbox[] {
  const raw = readJson<unknown>(KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecentInbox)
    .filter((r) => r.expiresAt > now)
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, MAX_ENTRIES);
}

function save(entries: RecentInbox[]): void {
  writeJson(KEY, entries);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Adds or refreshes an inbox. `touch` moves it to the top (an open, not just a heartbeat). */
export function rememberInbox(inbox: InboxInfo, touch = true): void {
  const list = listRecentInboxes();
  const prev = list.find((r) => r.username === inbox.username);
  const entry: RecentInbox = {
    username: inbox.username,
    address: inbox.address,
    expiresAt: inbox.expiresAt,
    openedAt: touch || !prev ? Date.now() : prev.openedAt,
  };
  save([entry, ...list.filter((r) => r.username !== inbox.username)].slice(0, MAX_ENTRIES));
}

export function forgetInbox(username: string): void {
  const list = listRecentInboxes();
  if (list.some((r) => r.username === username)) save(list.filter((r) => r.username !== username));
}

function snapshot() {
  const now = Date.now();
  return { list: listRecentInboxes(now), now };
}

/**
 * Live view of the stored list, updated on changes from this tab and other tabs. `now` is
 * the time the list was read, for rendering time-left without calling Date.now in render.
 */
export function useRecentInboxes(): { list: RecentInbox[]; now: number } {
  const [state, setState] = useState(snapshot);
  const reload = useCallback(() => setState(snapshot()), []);
  useEffect(() => {
    // Drops entries that pass their expiry while the page stays open.
    const timer = window.setInterval(reload, 60_000);
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === KEY) reload();
    };
    window.addEventListener(CHANGE_EVENT, reload);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(CHANGE_EVENT, reload);
      window.removeEventListener("storage", onStorage);
    };
  }, [reload]);
  return state;
}
