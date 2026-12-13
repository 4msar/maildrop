// CreationLimiter: per-client sliding-window counter for inbox creation. One object per client
// key (IP). The Workers rate limiting binding only supports 10 s or 60 s periods, so the
// hourly limit lives here instead. A single object serializes its calls, so check-and-record
// is atomic.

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
      return { ok: false, retryAfterMs: Math.max(0, rows[0].at + windowMs - now) };
    }
    sql.exec(`INSERT INTO hits (at) VALUES (?)`, now);
    // Delete the object's storage once the window has passed with no new hits.
    await this.ctx.storage.setAlarm(now + windowMs);
    return { ok: true, remaining: max - rows.length - 1 };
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
