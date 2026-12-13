const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-'));
process.env.ACCESS_TOKEN = 'test-token';
const { app } = require('../server');

let base, server;
test.before(() => new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

const call = (p, opts = {}, token = 'test-token') => fetch(base + p, {
  ...opts, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
});

test('rejects requests without a valid token', async () => {
  assert.strictEqual((await call('/api/vehicles', {}, 'wrong')).status, 401);
});

test('requires consent', async () => {
  const r = await call('/api/vehicles', { method: 'POST', body: JSON.stringify({ plate: 'KA01AB1234', name: 'A' }) });
  assert.strictEqual(r.status, 400);
});

test('register, look up (any formatting), delete', async () => {
  const owner = { plate: 'ka 01 ab 1234', name: 'Asha Rao', phone: '+91 98765 43210', email: 'asha@example.com', consent: true };
  assert.strictEqual((await call('/api/vehicles', { method: 'POST', body: JSON.stringify(owner) })).status, 201);
  const r = await call('/api/lookup/KA-01-AB-1234');
  assert.strictEqual(r.status, 200);
  const v = await r.json();
  assert.strictEqual(v.name, 'Asha Rao');
  assert.strictEqual(v.email, 'asha@example.com');
  assert.strictEqual((await call('/api/vehicles/KA01AB1234', { method: 'DELETE' })).status, 204);
  assert.strictEqual((await call('/api/lookup/KA01AB1234')).status, 404);
});
