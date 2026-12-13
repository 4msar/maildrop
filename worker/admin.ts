// Manually triggered cleanup (POST /api/admin/cleanup). Deletes every literal Email Routing
// rule for an inbox address at the mail domain and every inbox: those in the registry and those
// named by a rule. Rules for reserved names (postmaster@, abuse@, ...) are never touched.
// It then wipes every Durable Object of this Worker that holds data, in all of its namespaces
// (inboxes, registry shards, creation limiters), linked to an inbox or not.
//
// Work is done in batches of `limit` so one request stays under the Workers subrequest
// limit; the response says whether anything is left, so call it again until `done` is true.

import { REGISTRY_SHARDS } from "./lib/config";
import { getDoApiConfig, listStoredObjects, type DoBinding, type DoObjectRef } from "./lib/durable-objects";
import { errorFields, log } from "./lib/log";
import { deleteRule, getRoutingConfig, listDomainRules } from "./lib/routing";
import { registryShardFor } from "./registry";
import { checkUsername } from "../shared/username";

const CONCURRENCY = 10;
/** Upper bound on registry entries read per shard; plenty for one batch. */
const REGISTRY_PAGE = 1000;

export interface CleanupReport {
  dryRun: boolean;
  /** False when ZONE_ID / CF_TOKEN are unset, so rules were not looked at. */
  routingConfigured: boolean;
  rules: { found: number; deleted: number; failed: number; skipped: string[]; addresses: string[] };
  inboxes: { found: number; deleted: number; failed: number; usernames: string[] };
  durableObjects: {
    /**
     * False when ACCOUNT_ID / CF_TOKEN are unset: objects cannot be listed, so only the
     * registry shards (whose names are known) are wiped.
     */
    configured: boolean;
    found: number;
    deleted: number;
    failed: number;
    byBinding: Partial<Record<DoBinding, number>>;
  };
  done: boolean;
}

async function inBatches<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    await Promise.all(items.slice(i, i + CONCURRENCY).map(fn));
  }
}

async function wipeObject(env: Env, obj: DoObjectRef): Promise<void> {
  switch (obj.binding) {
    case "INBOX":
      await env.INBOX.get(env.INBOX.idFromString(obj.id)).wipe();
      return;
    case "REGISTRY":
      await env.REGISTRY.get(env.REGISTRY.idFromString(obj.id)).wipe();
      return;
    case "CREATION_LIMITER":
      await env.CREATION_LIMITER.get(env.CREATION_LIMITER.idFromString(obj.id)).wipe();
      return;
  }
}

export async function runAdminCleanup(
  env: Env,
  opts: { dryRun: boolean; limit: number; domain: string },
): Promise<CleanupReport> {
  const { domain } = opts;
  const cfg = getRoutingConfig(env);

  // Rules: only literal addresses whose local part is a valid, non-reserved inbox name.
  const rules: Array<{ id: string; address: string; username: string }> = [];
  const skipped: string[] = [];
  if (cfg) {
    for (const rule of await listDomainRules(cfg, domain)) {
      const check = checkUsername(rule.address.slice(0, rule.address.lastIndexOf("@")));
      if (check.ok) rules.push({ id: rule.id, address: rule.address, username: check.username });
      else skipped.push(rule.address);
    }
  }

  // Inboxes: everything the registry tracks, plus inboxes named by a rule.
  const usernames = new Set(rules.map((r) => r.username));
  for (let shard = 0; shard < REGISTRY_SHARDS; shard++) {
    for (const u of await env.REGISTRY.getByName(`shard-${shard}`).list("", REGISTRY_PAGE)) usernames.add(u);
  }
  const allInboxes = [...usernames].sort();

  const ruleBatch = rules.slice(0, opts.limit);
  const inboxBatch = allInboxes.slice(0, opts.limit);
  const report: CleanupReport = {
    dryRun: opts.dryRun,
    routingConfigured: cfg !== null,
    rules: { found: rules.length, deleted: 0, failed: 0, skipped, addresses: ruleBatch.map((r) => r.address) },
    inboxes: { found: allInboxes.length, deleted: 0, failed: 0, usernames: inboxBatch },
    durableObjects: { configured: false, found: 0, deleted: 0, failed: 0, byBinding: {} },
    done: rules.length <= opts.limit && allInboxes.length <= opts.limit,
  };
  if (opts.dryRun) {
    await cleanupDurableObjects(env, opts, report, report.done);
    return report;
  }

  // Rules first, so no new mail is routed to an inbox while it is being wiped.
  await inBatches(ruleBatch, async (rule) => {
    try {
      await deleteRule(cfg!, rule.id);
      report.rules.deleted++;
    } catch (err) {
      report.rules.failed++;
      log("error", "admin.rule_delete_failed", errorFields(err));
    }
  });

  await inBatches(inboxBatch, async (username) => {
    try {
      await env.INBOX.getByName(username).wipe();
      // purge() untracks existing inboxes; this also drops entries for missing ones.
      await env.REGISTRY.getByName(registryShardFor(username)).untrack(username);
      report.inboxes.deleted++;
    } catch (err) {
      report.inboxes.failed++;
      log("error", "admin.inbox_wipe_failed", errorFields(err));
    }
  });

  report.done = report.done && report.rules.failed === 0 && report.inboxes.failed === 0;
  await cleanupDurableObjects(env, opts, report, report.done);
  log("info", "admin.cleanup", {
    rulesDeleted: report.rules.deleted,
    rulesFailed: report.rules.failed,
    inboxesDeleted: report.inboxes.deleted,
    inboxesFailed: report.inboxes.failed,
    durableObjectsDeleted: report.durableObjects.deleted,
    durableObjectsFailed: report.durableObjects.failed,
    done: report.done,
  });
  return report;
}

/** Without the Durable Objects API, registry shards are the only objects whose names are known. */
async function nonEmptyRegistryShards(env: Env): Promise<DoObjectRef[]> {
  const out: DoObjectRef[] = [];
  for (let shard = 0; shard < REGISTRY_SHARDS; shard++) {
    const name = `shard-${shard}`;
    if ((await env.REGISTRY.getByName(name).list("", 1)).length > 0) {
      out.push({ binding: "REGISTRY", id: env.REGISTRY.idFromName(name).toString() });
    }
  }
  return out;
}

/** Registry shards go last: until the inbox step is done, they list the inboxes still to wipe. */
const WIPE_ORDER: Record<DoBinding, number> = { INBOX: 0, CREATION_LIMITER: 1, REGISTRY: 2 };

/**
 * Runs after the inbox step, so it only sees objects that step did not reach. Registry shards
 * are only wiped once `inboxesDone` is true, so a later batch can still find its inboxes.
 */
async function cleanupDurableObjects(
  env: Env,
  opts: { dryRun: boolean; limit: number },
  report: CleanupReport,
  inboxesDone: boolean,
): Promise<void> {
  const cfg = getDoApiConfig(env);
  const listed = cfg ? await listStoredObjects(cfg) : await nonEmptyRegistryShards(env);
  const objects = (inboxesDone ? listed : listed.filter((o) => o.binding !== "REGISTRY")).sort(
    (a, b) => WIPE_ORDER[a.binding] - WIPE_ORDER[b.binding],
  );
  const batch = objects.slice(0, opts.limit);
  const byBinding: Partial<Record<DoBinding, number>> = {};
  for (const obj of objects) byBinding[obj.binding] = (byBinding[obj.binding] ?? 0) + 1;
  const summary = { configured: cfg !== null, found: objects.length, deleted: 0, failed: 0, byBinding };
  report.durableObjects = summary;
  report.done = report.done && objects.length <= opts.limit;
  if (opts.dryRun) return;

  await inBatches(batch, async (obj) => {
    try {
      await wipeObject(env, obj);
      summary.deleted++;
    } catch (err) {
      summary.failed++;
      log("error", "admin.do_wipe_failed", { binding: obj.binding, ...errorFields(err) });
    }
  });
  report.done = report.done && summary.failed === 0;
}
