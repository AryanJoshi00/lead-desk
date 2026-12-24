import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

const form = { name: 'Tapper', email: 'tapper@mail.example', message: 'Hi', submission_id: 'form-load-1' };
const submit = (t, body = form) => t.request('/api/leads', { method: 'POST', body });
const count = (t, table) => t.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('tapping Send twice creates one lead and sends one thank-you email', async () => {
  const t = await startTestServer();
  try {
    const [first, second] = await Promise.all([submit(t), submit(t)]);
    assert.equal(first.body.id, second.body.id, 'both taps get the same lead id');
    assert.equal(count(t, 'leads'), 1);
    assert.equal(count(t, 'outbox'), 1);
  } finally {
    await t.close();
  }
});

test('a retry after the first request finished is also ignored', async () => {
  const t = await startTestServer();
  try {
    assert.equal((await submit(t)).status, 201);
    assert.equal((await submit(t)).status, 200);
    assert.equal(count(t, 'leads'), 1);
    assert.equal(count(t, 'outbox'), 1);
  } finally {
    await t.close();
  }
});

test('different submissions are kept separate', async () => {
  const t = await startTestServer();
  try {
    await submit(t);
    await submit(t, { ...form, submission_id: 'form-load-2' });
    assert.equal(count(t, 'leads'), 2);
    assert.equal(count(t, 'outbox'), 2);
  } finally {
    await t.close();
  }
});
