import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

async function seedTeams(t) {
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 3, role: 'manager', team: 'accounts' });
  addUser(t.db, { id: 4, role: 'member', team: 'sales' });

  const ins = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id) VALUES (?, ?, ?, ?, ?)',
  );
  const salesLead = ins.run('Sales Lead', 's@x.example', 'hi', 'sales', 4).lastInsertRowid;
  const accountsLead = ins.run('Accounts Lead', 'a@x.example', 'hi', 'accounts', null).lastInsertRowid;
  return { salesLead, accountsLead };
}

test('sales manager only sees sales leads', async () => {
  const t = await startTestServer();
  await seedTeams(t);

  const res = await t.request('/api/leads', { userId: 2 }); // sales manager
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].name, 'Sales Lead');
  await t.close();
});

test('accounts manager only sees accounts leads', async () => {
  const t = await startTestServer();
  await seedTeams(t);

  const res = await t.request('/api/leads', { userId: 3 }); // accounts manager
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].name, 'Accounts Lead');
  await t.close();
});

test('sales manager cannot fetch an accounts lead by id', async () => {
  const t = await startTestServer();
  const { accountsLead } = await seedTeams(t);

  const res = await t.request(`/api/leads/${accountsLead}`, { userId: 2 });
  assert.equal(res.status, 403);
  await t.close();
});

test('sales manager cannot add a note to an accounts lead', async () => {
  const t = await startTestServer();
  const { accountsLead } = await seedTeams(t);

  const res = await t.request(`/api/leads/${accountsLead}/notes`, {
    method: 'POST',
    userId: 2,
    body: { text: 'sneaky note' },
  });
  assert.equal(res.status, 403);
  await t.close();
});

test('admin still sees leads from both teams', async () => {
  const t = await startTestServer();
  await seedTeams(t);

  const res = await t.request('/api/leads', { userId: 1 }); // admin
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 2);
  await t.close();
});