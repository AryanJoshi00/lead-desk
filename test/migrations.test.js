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

test('migration 005 succeeds on a database that already has duplicate submissions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  try {
    for (const f of ['001_init.sql', '002_notes.sql', '003_notes_content.sql', '004_backfill_note_content.sql']) {
      copyFileSync(join(MIGRATIONS, f), join(dir, f));
    }
    const db = openDb(':memory:');
    migrate(db, dir);
    const insert = db.prepare("INSERT INTO leads (name, email, message, submission_id) VALUES ('L', 'l@mail.example', 'Hi', 'dup')");
    insert.run();
    insert.run();

    migrate(db);

    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 2, 'no leads are deleted');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM leads WHERE submission_id = 'dup'").get().n, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
