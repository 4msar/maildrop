// HTTP API (Hono). Static assets are served by Workers Static Assets; only /api/* reaches
// this app (see assets.run_worker_first in wrangler.jsonc).

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { ApiError, ApiErrorCode, ConfigResponse } from "../shared/api-types";
import { CREATE_WINDOW_MS, HEARTBEAT_INTERVAL_MS, INBOX_TTL_MS, allowedOrigins, getLimits, mailDomain } from "./lib/config";
import { isValidMessageId, parseAttachmentIndex } from "./lib/ids";
import { errorFields, log } from "./lib/log";
import { extractAttachment } from "./lib/mime";
import { turnstileKeys, verifyTurnstile } from "./lib/turnstile";
import { checkUsername, randomUsername } from "../shared/username";
import type { InboxFailure } from "./inbox";
import { runAdminCleanup } from "./admin";

type AppEnv = { Bindings: Env; Variables: { username: string } };

export const app = new Hono<AppEnv>().basePath("/api");

const INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

function fail(c: Context<AppEnv>, status: 400 | 401 | 403 | 404 | 410 | 413 | 429 | 500 | 503, error: ApiErrorCode, message: string) {
  return c.json<ApiError>({ error, message }, status);
}

function failFromInbox(c: Context<AppEnv>, reason: InboxFailure) {
  if (reason === "expired") return fail(c, 410, "inbox_expired", "This inbox has expired.");
  if (reason === "not_found") return fail(c, 404, "not_found", "Not found.");
  return fail(c, 500, "internal_error", "Something went wrong.");
}

/** Mail domain for this request (MAIL_DOMAIN, SITE_URL's host, or the request's host). */
function domainFor(c: Context<AppEnv>): string {
  return mailDomain(c.env, new URL(c.req.url).hostname);
}

function isAllowedOrigin(c: Context<AppEnv>, origin: string | undefined): origin is string {
  return !!origin && allowedOrigins(c.env, new URL(c.req.url).origin).has(origin);
}

function clientKey(c: Context<AppEnv>): string {
  // Anonymous service: the client IP is the only available key. Shared IPs (NAT, VPN)
  // share a budget; the limits below are set generously for that reason.
  return c.req.header("cf-connecting-ip") ?? "unknown";
}

/**
 * Hourly creation limit for this client's IP. A TLS fingerprint identifies client software, not
 * a person, so it never blocks by itself: it only lowers the per-IP limit while unusually many
 * IPs create inboxes with the same one. Missing in local development.
 */
async function creationLimit(c: Context<AppEnv>): Promise<number> {
  const { maxInboxesPerHour, maxInboxesPerHourSharedTls, sharedTlsIpThreshold } = getLimits(c.env);
  const fingerprint = c.req.raw.cf?.tlsClientExtensionsSha1;
  if (typeof fingerprint !== "string" || !fingerprint) return maxInboxesPerHour;
  const ips = await c.env.CREATION_LIMITER.getByName(`tls:${fingerprint}`).countIps(clientKey(c), CREATE_WINDOW_MS);
  if (ips < sharedTlsIpThreshold) return maxInboxesPerHour;
  log("warn", "creation.shared_tls", { fingerprint, ips });
  return Math.min(maxInboxesPerHour, maxInboxesPerHourSharedTls);
}

// ---------------------------------------------------------------- middleware

app.use(
  "*",
  cors({
    origin: (origin, c) => (isAllowedOrigin(c, origin) ? origin : null),
    allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Accept"],
    maxAge: 86400,
  }),
);

app.use("*", async (c, next) => {
  const started = Date.now();
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Frame-Options", "DENY");
  if (!c.res.headers.has("Content-Security-Policy")) {
    c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  }
  if (c.res.status >= 500) {
    log("error", "http.error", { method: c.req.method, route: c.req.routePath, status: c.res.status, ms: Date.now() - started });
  }
});

app.use("*", async (c, next) => {
  const { success } = await c.env.API_LIMITER.limit({ key: clientKey(c) });
  if (!success) return fail(c, 429, "rate_limited", "Too many requests. Slow down a little.");
  await next();
});

app.use("/inboxes/:username/*", async (c, next) => {
  const check = checkUsername(c.req.param("username"));
  if (!check.ok) return fail(c, 400, check.reason, "Invalid inbox name.");
  // Route parameters are compared case-insensitively; storage always uses the normalized form.
  c.set("username", check.username);
  await next();
});

app.onError((err, c) => {
  log("error", "http.unhandled", { method: c.req.method, route: c.req.routePath, ...errorFields(err) });
  return fail(c, 500, "internal_error", "Something went wrong.");
});

app.notFound((c) => fail(c, 404, "not_found", "Not found."));

// ---------------------------------------------------------------- routes

app.get("/health", (c) => c.json({ ok: true }));

app.get("/config", (c) => {
  const limits = getLimits(c.env);
  return c.json<ConfigResponse>({
    domain: domainFor(c),
    ttlHours: INBOX_TTL_MS / 3_600_000,
    heartbeatIntervalMinutes: HEARTBEAT_INTERVAL_MS / 60_000,
    maxMessageBytes: limits.maxMessageBytes,
    turnstileSiteKey: turnstileKeys(c.env)?.siteKey ?? null,
  });
});

/**
 * Create or open an inbox. Body: { "username"?: string, "turnstileToken"?: string }. Omit
 * username for a random one. The token is required when Turnstile is configured.
 */
/**
 * Inbox creation is only for the website: browsers always send Origin on POST, so a missing
 * or foreign Origin means the request did not come from an allowed page.
 */
app.post("/inboxes", async (c, next) => {
  if (!isAllowedOrigin(c, c.req.header("origin")) || c.req.header("sec-fetch-site") === "cross-site") {
    return fail(c, 403, "forbidden", "Inboxes can only be created from the website.");
  }
  await next();
});

app.post("/inboxes", bodyLimit({ maxSize: 4096, onError: (c) => fail(c, 413, "bad_request", "Body too large.") }), async (c) => {
  const { success } = await c.env.CREATE_LIMITER.limit({ key: clientKey(c) });
  if (!success) return fail(c, 429, "rate_limited", "Too many inboxes created. Try again in a minute.");

  let body: { username?: unknown; turnstileToken?: unknown } = {};
  if (c.req.header("content-type")?.includes("application/json")) {
    try {
      body = (await c.req.json()) ?? {};
    } catch {
      return fail(c, 400, "bad_request", "Invalid JSON body.");
    }
  }

  let username: string;
  if (body.username === undefined || body.username === null || body.username === "") {
    username = randomUsername();
  } else {
    const check = checkUsername(body.username);
    if (!check.ok) {
      return fail(
        c,
        400,
        check.reason,
        check.reason === "reserved_username"
          ? "That name is reserved. Please choose another."
          : "Use 3-32 characters: lowercase letters, digits, and single '.', '_' or '-' between them.",
      );
    }
    username = check.username;
  }

  const turnstile = turnstileKeys(c.env);
  if (turnstile) {
    const result = await verifyTurnstile(turnstile.secret, body.turnstileToken, c.req.header("cf-connecting-ip"));
    if (result === "rejected") return fail(c, 403, "challenge_failed", "The security check failed. Please try again.");
    if (result === "unavailable") {
      return fail(c, 503, "challenge_unavailable", "The security check is unavailable. Try again in a moment.");
    }
  }

  const stub = c.env.INBOX.getByName(username);

  // Hourly creation limit per client. Opening an inbox that already exists does not count.
  const existing = await stub.getInbox(username, domainFor(c));
  if (!existing.ok) {
    const max = await creationLimit(c);
    const quota = await c.env.CREATION_LIMITER.getByName(clientKey(c)).consume(max, CREATE_WINDOW_MS);
    if (!quota.ok) {
      const minutes = Math.max(1, Math.ceil(quota.retryAfterMs / 60_000));
      c.header("Retry-After", String(Math.ceil(quota.retryAfterMs / 1000)));
      return fail(
        c,
        429,
        "rate_limited",
        `You can create ${max} inbox${max === 1 ? "" : "es"} per hour. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      );
    }
  }

  const inbox = await stub.initialize(username, domainFor(c));
  // Creates the address's Email Routing rule when ZONE_ID and CF_TOKEN are set; otherwise
  // the inbox is just opened and reports "not_configured".
  const res = await stub.ensureRouting(username, domainFor(c));
  return c.json({ inbox, routing: res.ok ? res.routing : "not_configured" }, 200);
});

app.get("/inboxes/:username", async (c) => {
  const username = c.get("username");
  const res = await c.env.INBOX.getByName(username).getInbox(username, domainFor(c));
  return res.ok ? c.json({ inbox: res.inbox }) : failFromInbox(c, res.reason);
});

app.post("/inboxes/:username/heartbeat", async (c) => {
  const username = c.get("username");
  const res = await c.env.INBOX.getByName(username).heartbeat(username, domainFor(c));
  return res.ok ? c.json({ inbox: res.inbox }) : failFromInbox(c, res.reason);
});

/** Delete the inbox, its messages and its Email Routing rule. */
app.delete("/inboxes/:username", async (c) => {
  const username = c.get("username");
  const res = await c.env.INBOX.getByName(username).deleteInbox(username);
  return res.ok ? c.json({ deleted: true }) : failFromInbox(c, res.reason);
});

app.get("/inboxes/:username/routing", async (c) => {
  const username = c.get("username");
  const res = await c.env.INBOX.getByName(username).routingStatus(username);
  return res.ok ? c.json({ routing: res.routing }) : failFromInbox(c, res.reason);
});

app.get("/inboxes/:username/messages", async (c) => {
  const username = c.get("username");
  const res = await c.env.INBOX.getByName(username).listEmails(username, domainFor(c));
  return res.ok ? c.json({ inbox: res.inbox, messages: res.messages }) : failFromInbox(c, res.reason);
});

app.get("/inboxes/:username/messages/:id", async (c) => {
  const username = c.get("username");
  const id = c.req.param("id");
  if (!isValidMessageId(id)) return fail(c, 400, "invalid_message_id", "Invalid message id.");
  const res = await c.env.INBOX.getByName(username).getEmail(username, id);
  return res.ok ? c.json({ message: res.message }) : failFromInbox(c, res.reason);
});

app.delete("/inboxes/:username/messages/:id", async (c) => {
  const username = c.get("username");
  const id = c.req.param("id");
  if (!isValidMessageId(id)) return fail(c, 400, "invalid_message_id", "Invalid message id.");
  const res = await c.env.INBOX.getByName(username).deleteEmail(username, id);
  return res.ok ? c.json({ deleted: true }) : failFromInbox(c, res.reason);
});

/** Constant-time comparison, so the admin token cannot be guessed byte by byte. */
async function tokenMatches(given: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/**
 * Admin: delete every inbox and every literal routing rule for the mail domain.
 * Requires `Authorization: Bearer <ADMIN_TOKEN>`; returns 404 when ADMIN_TOKEN is unset.
 * `?dry_run=1` only reports what would be deleted. `?limit=N` (1-500, default 40) caps the
 * rules, inboxes and Durable Objects handled per call; repeat until the response has
 * `"done": true`. Every Durable Object of this Worker that holds data is wiped too, linked to
 * an inbox or not; listing them needs ACCOUNT_ID, and CF_TOKEN with Workers Scripts > Read.
 */
app.post("/admin/cleanup", async (c) => {
  const expected = c.env.ADMIN_TOKEN?.trim();
  if (!expected) return fail(c, 404, "not_found", "Not found.");
  const given = c.req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
  if (!(await tokenMatches(given, expected))) return fail(c, 401, "unauthorized", "Invalid admin token.");

  const limitParam = c.req.query("limit");
  const limit = limitParam === undefined ? 40 : Number(limitParam);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    return fail(c, 400, "bad_request", "limit must be an integer from 1 to 500.");
  }
  const dryRun = ["1", "true"].includes(c.req.query("dry_run") ?? "");
  try {
    return c.json(
      await runAdminCleanup(c.env, { dryRun, limit, domain: domainFor(c) }),
    );
  } catch (err) {
    log("error", "admin.cleanup_failed", errorFields(err));
    return fail(c, 500, "internal_error", err instanceof Error ? err.message : "Cleanup failed.");
  }
});

/** Download the original message as .eml. Always served as a download, never rendered. */
app.get("/inboxes/:username/messages/:id/raw", async (c) => {
  const username = c.get("username");
  const id = c.req.param("id");
  if (!isValidMessageId(id)) return fail(c, 400, "invalid_message_id", "Invalid message id.");
  const res = await c.env.INBOX.getByName(username).getRawEmail(username, id);
  if (!res.ok) return failFromInbox(c, res.reason);
  return new Response(res.raw, {
    headers: {
      "Content-Type": "message/rfc822",
      "Content-Disposition": `attachment; filename="${id}.eml"`,
      "Content-Length": String(res.size),
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});

/**
 * Download an attachment by its index in the parsed message. Storage paths are never
 * exposed: the attachment is re-extracted from the stored raw message on demand.
 * `?inline=1` serves raster images (png/jpeg/gif/webp) inline for previews; everything
 * else is always an octet-stream download.
 */
app.get("/inboxes/:username/messages/:id/attachments/:index", async (c) => {
  const username = c.get("username");
  const id = c.req.param("id");
  const index = parseAttachmentIndex(c.req.param("index"));
  if (!isValidMessageId(id)) return fail(c, 400, "invalid_message_id", "Invalid message id.");
  if (index === null) return fail(c, 400, "invalid_attachment", "Invalid attachment index.");

  const res = await c.env.INBOX.getByName(username).getRawEmail(username, id);
  if (!res.ok) return failFromInbox(c, res.reason);
  const att = await extractAttachment(res.raw, index);
  if (!att) return fail(c, 404, "not_found", "Attachment not found.");

  const inline = c.req.query("inline") === "1" && INLINE_IMAGE_TYPES.has(att.info.mimeType);
  const encoded = encodeURIComponent(att.info.filename);
  const asciiName = att.info.filename.replace(/[^\x20-\x7e]/g, "_");
  return new Response(att.content, {
    headers: {
      "Content-Type": inline ? att.info.mimeType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encoded}`,
      "Content-Length": String(att.content.byteLength),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      // Allow the sandboxed (opaque-origin) HTML preview iframe to load inline images.
      ...(inline ? { "Cross-Origin-Resource-Policy": "cross-origin" } : {}),
    },
  });
});
