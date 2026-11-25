// Optional secrets/vars that are not declared in wrangler.jsonc, so `wrangler types` does
// not generate them. Set them with `wrangler secret put` (or in .dev.vars locally).

interface Env {
    /** Domain inboxes receive mail at. Defaults to the host of SITE_URL, then the request host. */
    MAIL_DOMAIN?: string;
    /** Public origin for canonical/Open Graph URLs, e.g. "https://mail.example.com". Defaults to the request origin. */
    SITE_URL?: string;
    /** Zone that receives mail. With CF_TOKEN, enables per-address Email Routing rules. */
    ZONE_ID?: string;
    /** API token with "Zone > Email Routing Rules > Edit" on ZONE_ID. */
    CF_TOKEN?: string;
    /** Worker that routing rules send mail to. Defaults to "maildrop". */
    EMAIL_WORKER_NAME?: string;
    /** Bearer token for POST /api/admin/cleanup. The route is disabled (404) when unset. */
    ADMIN_TOKEN?: string;
    /** Comma-separated, verified Email Routing destination addresses for ORPHANED_EMAIL_ACTION=forward. */
    FORWARD_TO?: string;
    /** Turnstile secret for TURNSTILE_SITE_KEY. When set, creating a new inbox needs a Turnstile token. */
    TURNSTILE_SECRET?: string;
    /** Comma-separated hostnames a Turnstile token may come from. Defaults to the request's hostname. */
    TURNSTILE_HOSTNAMES?: string;
}
