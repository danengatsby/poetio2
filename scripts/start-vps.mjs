import { cleanRequests } from './retention.mjs';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { VISIT_CLEANUP_SQL, VISIT_IP_RETENTION_DAYS } from '../lib/visits.ts';
import { resolve } from 'node:path';
import { startProdServer } from 'vinext/server/prod-server';

// Administration needs the owner's address from the server configuration (lib/access.ts).
if (!process.env.POETIO_OWNER_EMAIL?.trim())
  console.warn('POETIO_OWNER_EMAIL is not set: administration is closed until it is added to /etc/poetio/runtime.env.');

const { server } = await startProdServer({
  host: '127.0.0.1',
  port: Number(process.env.POETIO_PORT || 4106),
  outDir: resolve(process.env.POETIO_BUILD_DIR || 'dist'),
});

// Run even when nobody visits the site. The connection stays open for the life of the server:
// while one is open, SQLite keeps poetio.sqlite3-wal and -shm in place. The order-mail job
// (deploy/poetio-order-mail.service) opens the database read-only in a sandbox and cannot create
// them, so it failed after every restart until the first visit opened the site's own, lazy
// connection (server/vps-env.ts).
const databaseFile = resolve(process.env.POETIO_DATA_DIR || '/var/lib/poetio', 'poetio.sqlite3');
let db;
function cleanVisits() {
  try {
    if (!db) {
      if (!existsSync(databaseFile)) return;
      db = new DatabaseSync(databaseFile);
      db.exec('PRAGMA busy_timeout=5000');
    }
    const cutoff = Date.now() - VISIT_IP_RETENTION_DAYS * 86400000;
    db.prepare(VISIT_CLEANUP_SQL).run(cutoff);
    db.prepare('DELETE FROM reading_events WHERE created_at < ?').run(cutoff);
    db.prepare('DELETE FROM checkout_counts WHERE created_at < ?').run(cutoff - 86400000);
  } catch (error) {
    console.error('Visit retention cleanup failed', error);
  }
}
function expireRequests() {
  try {
    if (db) cleanRequests(db);
    db?.prepare('DELETE FROM reader_sessions WHERE expires_at <= ?').run(Date.now());
  } catch (error) {
    console.error('Order retention cleanup failed', error);
  }
}
cleanVisits();
expireRequests();
setInterval(expireRequests, 5 * 60_000).unref();
setInterval(cleanVisits, 24 * 3600000).unref();

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
