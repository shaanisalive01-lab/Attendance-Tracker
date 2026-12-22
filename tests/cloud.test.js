import test from 'node:test';
import assert from 'node:assert/strict';
import { syncDecision, isConfigured } from '../js/cloud.js';

const d = (o) => syncDecision({ remoteAt: null, syncedAt: null, localChanged: false, hasLocal: false, ...o });

test('a new account takes the data already on the phone', () => {
  assert.equal(d({ hasLocal: true }), 'push');
});

test('an empty phone and an empty account do nothing', () => {
  assert.equal(d({}), 'none');
});

test('a new phone downloads the account data', () => {
  assert.equal(d({ remoteAt: 't1' }), 'pull');
});

test('signing in where both sides already hold different data asks first', () => {
  assert.equal(d({ remoteAt: 't1', hasLocal: true, localChanged: true }), 'conflict');
});

test('only the phone changed: upload', () => {
  assert.equal(d({ remoteAt: 't1', syncedAt: 't1', hasLocal: true, localChanged: true }), 'push');
});

test('only the account changed: download', () => {
  assert.equal(d({ remoteAt: 't2', syncedAt: 't1', hasLocal: true }), 'pull');
});

test('both changed: ask', () => {
  assert.equal(d({ remoteAt: 't2', syncedAt: 't1', hasLocal: true, localChanged: true }), 'conflict');
});

test('nothing changed: nothing to do', () => {
  assert.equal(d({ remoteAt: 't1', syncedAt: 't1', hasLocal: true }), 'none');
});

test('the database is off until a real project address and public key are filled in', () => {
  assert.equal(isConfigured({ url: '', anonKey: '' }), false);
  assert.equal(isConfigured({ url: 'https://abcd.supabase.co', anonKey: 'x'.repeat(40) }), true);
  assert.equal(isConfigured({ url: 'http://evil.example', anonKey: 'x'.repeat(40) }), false);
});

test('a secret server key is refused', () => {
  assert.equal(isConfigured({ url: 'https://abcd.supabase.co', anonKey: 'sb_secret_' + 'x'.repeat(40) }), false);
});

test('a different person signing in on this phone is asked before any data moves', () => {
  assert.equal(d({ otherUser: true, hasLocal: true }), 'conflict');
  assert.equal(d({ otherUser: true, remoteAt: 't1' }), 'pull');
});

import { createCloud } from '../js/cloud.js';

test('the client signs in, sends the user token, and refuses to overwrite a newer copy', async () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    const body = url.includes('/auth/') ? { access_token: 'tok', refresh_token: 'ref', expires_in: 3600, user: { id: 'u1', email: 'a@b.test' } } : [];
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  const c = createCloud({ url: 'https://abcd.supabase.co', anonKey: 'k'.repeat(40) }, storage);

  await c.signIn('a@b.test', 'password123');
  await assert.rejects(c.push({ x: 1 }, '2026-12-22T10:00:00+00:00'), /Another device saved first/);

  assert.equal(c.user().id, 'u1');
  assert.equal(seen[1].init.method, 'PATCH');
  assert.equal(seen[1].init.headers.Authorization, 'Bearer tok');
  assert.match(seen[1].url, /updated_at=eq\.2026-12-22T10%3A00%3A00%2B00%3A00/);
});
