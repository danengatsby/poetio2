import { CONFIRM_HOURS, REQUEST_KEEP_HOURS, DELETE_OLD_REQUESTS, REDACT_EXPIRED_REQUESTS } from '../lib/retention.ts';

export function cleanRequests(db, now = Date.now()) {
  db.prepare(DELETE_OLD_REQUESTS).run(now - REQUEST_KEEP_HOURS * 3600000);
  db.prepare(REDACT_EXPIRED_REQUESTS).run(now - CONFIRM_HOURS * 3600000);
}
