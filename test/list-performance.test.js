import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

function addLeads(db, n) {
  const insert = db.prepare("INSERT INTO leads (name, email, message, owner_id) VALUES (?, ?, 'Hi', 1)");
  for (let i = 0; i < n; i++) insert.run(`Lead ${i}`, `lead${i}@mail.example`);
}

// Every query is a ~10 ms network round trip in production, so the number of
// queries per request must not grow with the number of leads.
async function queriesForList(leadCount) {
  const t = await startTestServer();
  try {
    addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
    addLeads(t.db, leadCount);
    let queries = 0;
    const prepare = t.db.prepare.bind(t.db);
    t.db.prepare = (sql) => {
      queries += 1;
      return prepare(sql);
    };
    const res = await t.request('/api/leads', { userId: 1 });
    assert.equal(res.body.length, leadCount);
    assert.equal(res.body[0].owner_name, 'User 1');
    return queries;
  } finally {
    await t.close();
  }
}

test('listing leads uses the same number of queries however many leads there are', async () => {
  const few = await queriesForList(5);
  const many = await queriesForList(60);
  assert.equal(many, few);
});
