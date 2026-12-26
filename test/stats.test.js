import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { once } from 'node:events';

async function startServer(db) {
  const app = createApp({ db, mailer: { send: async () => {} } });
  const server = app.listen(0);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base };
}

test('leadsToday is computed from the database, not from memory', async () => {
  const db = openDb(':memory:');
  migrate(db);

  // Insert 3 leads that were created "today" in IST.
  const now = new Date();
  const istNow = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const ymd = istNow.toISOString().slice(0, 10);
  const createdAt = new Date(`${ymd}T12:00:00.000+05:30`).toISOString();
  const ins = db.prepare(
    'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  for (let i = 0; i < 3; i++) {
    ins.run(`Test ${i}`, `t${i}@x.example`, 'hello', 'sales', createdAt);
  }

  const { server, base } = await startServer(db);
  try {
    // Create a second app instance that shares the same db.
    // With the old in-memory counter, the new instance would report 0.
    const res = await fetch(`${base}/api/stats`);
    const body = await res.json();
    assert.equal(body.leadsToday, 3);
  } finally {
    server.close();
    db.close();
  }
});

test('leadsToday ignores leads from yesterday', async () => {
  const db = openDb(':memory:');
  migrate(db);

  const now = new Date();
  const istNow = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const ymd = istNow.toISOString().slice(0, 10);
  const yesterday = new Date(`${ymd}T12:00:00.000+05:30`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);

  db.prepare(
    'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run('Old', 'old@x.example', 'old', 'sales', yesterday.toISOString());

  const { server, base } = await startServer(db);
  try {
    const res = await fetch(`${base}/api/stats`);
    const body = await res.json();
    assert.equal(body.leadsToday, 0);
  } finally {
    server.close();
    db.close();
  }
});