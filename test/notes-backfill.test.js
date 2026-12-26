import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, migrate } from '../server/db.js';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'server', 'migrations');

test('migration 005 backfills notes.content from notes.body', () => {
  const db = openDb(':memory:');

  // Create the migration tracking table the way migrate() does.
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');

  // Apply 001, 002, 003 manually to simulate production before the fix.
  for (const file of ['001_init.sql', '002_notes.sql', '003_notes_content.sql']) {
    db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)')
      .run(file, new Date().toISOString());
  }

  // Insert data the way production had it: users, a lead, and notes with body only.
  db.prepare("INSERT INTO users (id, name, email, role, team) VALUES (1, 'U', 'u@x.example', 'admin', 'sales')").run();
  const leadId = db.prepare(
    "INSERT INTO leads (name, email, message, team) VALUES ('L', 'l@x.example', 'hi', 'sales')",
  ).run().lastInsertRowid;
  db.prepare('INSERT INTO notes (lead_id, author_id, body) VALUES (?, ?, ?)')
    .run(leadId, 1, 'first note');
  db.prepare('INSERT INTO notes (lead_id, author_id, body) VALUES (?, ?, ?)')
    .run(leadId, 1, 'second note');

  // Confirm the bug: after 003 ran, content is NULL for all notes.
  const before = db.prepare('SELECT content FROM notes ORDER BY id').all();
  assert.ok(before.every((n) => n.content === null), 'all content should be NULL before 005');

  // Now run the remaining migrations (004 + 005).
  migrate(db);

  // Confirm the fix: content is now backfilled from body.
  const after = db.prepare('SELECT body, content FROM notes ORDER BY id').all();
  assert.equal(after.length, 2);
  assert.equal(after[0].content, 'first note');
  assert.equal(after[1].content, 'second note');

  db.close();
});

test('migration 005 is safe to run on a db with no notes', () => {
  const db = openDb(':memory:');
  migrate(db);
  assert.doesNotThrow(() => {
    db.prepare('SELECT COUNT(*) AS n FROM notes').get();
  });
  db.close();
});