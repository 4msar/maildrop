import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        // Generous limits so the suite is not throttled by its own requests.
        ratelimits: {
          API_LIMITER: { namespace_id: "91001", simple: { limit: 10000, period: 60 } },
          CREATE_LIMITER: { namespace_id: "91002", simple: { limit: 1000, period: 60 } },
        },
        bindings: {
          MAIL_DOMAIN: "mail.example.com",
          MAX_MESSAGE_BYTES: "1048576",
          MAX_MESSAGES_PER_INBOX: "5",
          // The suite creates many inboxes from one "IP"; the hourly limit has its own test.
          MAX_INBOXES_PER_HOUR: "1000",
          // Never call the real Cloudflare API from tests, even when .dev.vars has credentials.
          ZONE_ID: "",
          CF_TOKEN: "",
          // Turnstile has its own tests, with a fake siteverify.
          TURNSTILE_SITE_KEY: "",
          TURNSTILE_SECRET_KEY: "",
          ADMIN_TOKEN: "test-admin-token",
          ORPHANED_EMAIL_ACTION: "reject",
          FORWARD_TO: "",
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
  },
});
