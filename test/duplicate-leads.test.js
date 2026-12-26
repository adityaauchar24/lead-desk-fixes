import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

test('same submission_id twice creates one lead and one thank-you email', async () => {
  const t = await startTestServer();
  const body = {
    name: 'Double Tap',
    email: 'double@x.example',
    message: 'Hello',
    submission_id: 'sub-123',
  };

  const first = await t.request('/api/leads', { method: 'POST', body });
  const second = await t.request('/api/leads', { method: 'POST', body });

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.id, first.body.id);

  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);

  await t.close();
});

test('different submission_ids create different leads', async () => {
  const t = await startTestServer();
  const base = { name: 'A', email: 'a@x.example', message: 'Hi' };

  const first = await t.request('/api/leads', { method: 'POST', body: { ...base, submission_id: 'sub-1' } });
  const second = await t.request('/api/leads', { method: 'POST', body: { ...base, submission_id: 'sub-2' } });

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notEqual(first.body.id, second.body.id);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 2);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 2);

  await t.close();
});

test('submissions without a submission_id still work', async () => {
  const t = await startTestServer();
  const body = { name: 'No Id', email: 'noid@x.example', message: 'Hi' };

  const first = await t.request('/api/leads', { method: 'POST', body });
  const second = await t.request('/api/leads', { method: 'POST', body });

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 2);

  await t.close();
});