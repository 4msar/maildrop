// CreationLimiter: per-client sliding-window counter for inbox creation. One object per client
// key (IP). The Workers rate limiting binding only supports 10 s or 60 s periods, so the
// hourly limit lives here instead. A single object serializes its calls, so check-and-record
// is atomic. Objects named "tls:<fingerprint>" instead track which IPs share a TLS fingerprint.

import { DurableObject } from "cloudflare:workers";

export type ConsumeResult = { ok: true; remaining: number } | { ok: false; retryAfterMs: number };

export class CreationLimiter extends DurableObject<Env> {
  /** Records one creation if fewer than `max` happened in the last `windowMs`. */
  async consume(max: number, windowMs: number): Promise<ConsumeResult> {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    // Created here, not in the constructor: alarm() may have wiped storage since then.
    sql.exec(`CREATE TABLE IF NOT EXISTS hits (at INTEGER NOT NULL)`);
    sql.exec(`DELETE FROM hits WHERE at <= ?`, now - windowMs);
    const rows = sql.exec<{ at: number }>(`SELECT at FROM hits ORDER BY at`).toArray();
    if (rows.length >= max) {
      return { ok: false, retryAfterMs: Math.max(0, rows[rows.length - max].at + windowMs - now) };
    }
    sql.exec(`INSERT INTO hits (at) VALUES (?)`, now);
    // Delete the object's storage once the window has passed with no new hits.
    await this.ctx.storage.setAlarm(now + windowMs);
    return { ok: true, remaining: max - rows.length - 1 };
  }

  /** Records `ip` and returns how many different IPs were recorded in the last `windowMs`. */
  async countIps(ip: string, windowMs: number): Promise<number> {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS ips (ip TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
    sql.exec(`DELETE FROM ips WHERE at <= ?`, now - windowMs);
    sql.exec(`INSERT INTO ips (ip, at) VALUES (?, ?) ON CONFLICT (ip) DO UPDATE SET at = excluded.at`, ip, now);
    await this.ctx.storage.setAlarm(now + windowMs);
    return sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ips`).one().n;
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  /** Admin cleanup: forgets this client's recent creations. */
  async wipe(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
