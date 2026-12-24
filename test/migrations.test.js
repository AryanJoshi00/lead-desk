import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, migrate } from '../server/db.js';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'server', 'migrations');

test('notes written before migration 003 keep their text in the content column', () => {
  // Reproduce production: the database was at 002 and already held notes.
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  try {
    for (const f of ['001_init.sql', '002_notes.sql']) copyFileSync(join(MIGRATIONS, f), join(dir, f));
    const db = openDb(':memory:');
    migrate(db, dir);
    db.exec("INSERT INTO users (id, name, email, role, team) VALUES (1, 'U', 'u@mail.example', 'admin', 'sales')");
    db.exec("INSERT INTO leads (id, name, email, message) VALUES (1, 'L', 'l@mail.example', 'Hi')");
    db.exec("INSERT INTO notes (lead_id, author_id, body) VALUES (1, 1, 'Called, waiting on a reply')");

    migrate(db); // now apply every remaining migration

    const note = db.prepare('SELECT content FROM notes').get();
    assert.equal(note.content, 'Called, waiting on a reply');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
