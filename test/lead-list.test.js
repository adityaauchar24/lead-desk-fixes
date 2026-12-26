import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';

async function startServer(db) {
  const app = createApp({ db, mailer: { send: async () => {} } });
  const server = app.listen(0);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base };
}

test('leads list uses a constant number of queries (no N+1)', async () => {
  const db = openDb(':memory:');
  migrate(db);

  db.prepare("INSERT INTO users (id, name, email, role, team) VALUES (1, 'Owner', 'o@x.example', 'member', 'sales')").run();
  db.prepare("INSERT INTO users (id, name, email, role, team) VALUES (2, 'Admin', 'a@x.example', 'admin', 'sales')").run();

  const leadIns = db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id) VALUES (?, ?, ?, ?, ?)',
  );
  const noteIns = db.prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)');

  // 50 leads, each with 2 notes.
  for (let i = 0; i < 50; i++) {
    const leadId = leadIns.run(`Lead ${i}`, `l${i}@x.example`, 'hi', 'sales', 1).lastInsertRowid;
    noteIns.run(leadId, 1, 'n1', 'n1');
    noteIns.run(leadId, 1, 'n2', 'n2');
  }

  // Count how many prepared statements are executed.
  const originalPrepare = db.prepare.bind(db);
  let prepareCalls = 0;
  db.prepare = (sql) => {
    prepareCalls++;
    return originalPrepare(sql);
  };

  const { server, base } = await startServer(db);
  try {
    const res = await fetch(`${base}/api/leads`, { headers: { 'x-user-id': '2' } });
    assert.equal(res.status, 200);
    const rows = await res.json();
    assert.equal(rows.length, 50);

    // One for the user lookup in requireUser, one for the leads query.
    // Old code would call prepare 1 + 50*2 = 101 times.
    assert.ok(prepareCalls <= 3, `expected a constant number of queries, got ${prepareCalls}`);
  } finally {
    server.close();
    db.close();
  }
});