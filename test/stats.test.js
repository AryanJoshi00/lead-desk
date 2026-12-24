import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

test('leads today is the same on every API instance sharing the database', async () => {
  const a = await startTestServer();
  const b = await startTestServer({ db: a.db }); // another copy of the API
  try {
    await a.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
    assert.equal((await a.request('/api/stats')).body.leadsToday, 1);
    assert.equal((await b.request('/api/stats')).body.leadsToday, 1);
  } finally {
    await a.close();
    await b.close();
  }
});

test('leads today ignores leads from earlier days', async () => {
  const t = await startTestServer();
  t.db
    .prepare("INSERT INTO leads (name, email, message, created_at) VALUES ('Old', 'o@mail.example', 'Hi', '2020-01-01T10:00:00.000Z')")
    .run();
  try {
    assert.equal((await t.request('/api/stats')).body.leadsToday, 0);
  } finally {
    await t.close();
  }
});
