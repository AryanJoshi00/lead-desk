// The server's own timezone must not change what "yesterday" means for the digest.
process.env.TZ = 'UTC';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { createMailer } from '../server/lib/mailer.js';
import { runDigest } from '../server/lib/digest.js';

function addLead(db, name, createdAt) {
  db.prepare('INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)').run(
    name,
    `${name}@mail.example`,
    'Hello',
    createdAt,
  );
}

test('digest for 9 AM IST covers the whole of yesterday in IST', async () => {
  const db = openDb(':memory:');
  migrate(db);
  // Timestamps are stored in UTC. IST is UTC+5:30.
  addLead(db, 'before', '2026-03-08T18:20:00.000Z'); // 8 Mar 23:50 IST, too early
  addLead(db, 'just-after-midnight', '2026-03-08T18:40:00.000Z'); // 9 Mar 00:10 IST
  addLead(db, 'late-night', '2026-03-09T18:20:00.000Z'); // 9 Mar 23:50 IST
  addLead(db, 'after', '2026-03-09T18:40:00.000Z'); // 10 Mar 00:10 IST, too late

  const now = new Date('2026-03-10T03:30:00.000Z'); // 10 Mar 09:00 IST
  const result = await runDigest(db, createMailer(db, { delayMs: 0 }), now);

  assert.equal(result.date, '2026-03-09');
  assert.deepEqual(result.leads.map((l) => l.name), ['just-after-midnight', 'late-night']);
});
