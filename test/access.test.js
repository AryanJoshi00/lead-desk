import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

async function setup() {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 3, role: 'manager', team: 'accounts' });
  const post = (team) =>
    t.request('/api/leads', { method: 'POST', body: { name: `${team} lead`, email: 'x@mail.example', message: 'Hi', team } });
  const sales = (await post('sales')).body.id;
  const accounts = (await post('accounts')).body.id;
  return { t, sales, accounts };
}

test('a manager only lists leads from their own team', async () => {
  const { t, sales, accounts } = await setup();
  try {
    const res = await t.request('/api/leads', { userId: 3 });
    assert.deepEqual(res.body.map((l) => l.id), [accounts]);
    const admin = await t.request('/api/leads', { userId: 1 });
    assert.equal(admin.body.length, 2, 'admins still see every team');
    assert.ok(sales);
  } finally {
    await t.close();
  }
});

test("a manager cannot open another team's lead by id", async () => {
  const { t, sales, accounts } = await setup();
  try {
    assert.equal((await t.request(`/api/leads/${sales}`, { userId: 3 })).status, 404);
    assert.equal((await t.request(`/api/leads/${accounts}`, { userId: 3 })).status, 200);
  } finally {
    await t.close();
  }
});

test("a manager cannot add a note to another team's lead", async () => {
  const { t, sales } = await setup();
  try {
    const res = await t.request(`/api/leads/${sales}/notes`, { method: 'POST', userId: 3, body: { text: 'hi' } });
    assert.equal(res.status, 404);
  } finally {
    await t.close();
  }
});
