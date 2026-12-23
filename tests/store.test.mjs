import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// The store needs a pill, localStorage and a Worker. All three are fakes here:
// nothing reaches the network.
const pill = { dataset: {} };
globalThis.document = { getElementById: () => pill };
globalThis.localStorage = {
  data: { protocol_password: 'test-only' },
  getItem(k) { return this.data[k] ?? null; },
  setItem(k, v) { this.data[k] = v; },
  removeItem(k) { delete this.data[k]; }
};

let server; // behaves like the Worker: a write with a stale sha gets a 409
globalThis.fetch = async (_url, opts = {}) => {
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  if (opts.method !== 'POST') return reply(200, { state: server.state, sha: `sha${server.rev}` });
  if (server.reject) return reply(server.reject, { error: 'rejected' });
  const body = JSON.parse(opts.body);
  if (server.alwaysStale || body.sha !== `sha${server.rev}`) { server.conflicts++; return reply(409, { stale: true }); }
  server.state = body.state;
  server.posts.push(body);
  return reply(200, { sha: `sha${++server.rev}` });
};
const otherDeviceSaves = change => { server.state = structuredClone(server.state); change(server.state); server.rev++; };

const { Store } = await import('../js/store.js');
const tick = i => [st => { if (!st.ticks.includes(i)) st.ticks.push(i); }, `Tick: ${i}`];
const idle = async () => { let c; do { c = Store._saveChain; await c; } while (c !== Store._saveChain); };

beforeEach(async () => {
  clearTimeout(Store.saveTimer);
  console.error = () => {};
  localStorage.data.protocol_password = 'test-only';
  server = { state: { ticks: [], weight: 60 }, rev: 0, posts: [], conflicts: 0 };
  // A page load starts with nothing pending.
  for (const k of ['pending', 'pendingMsgs']) if (k in Store) Store[k] = [];
  Store.dirty = false;
  await Store.load();
});

test('normal save: ticks batch into one commit, latest action as the subject', async () => {
  Store.update(...tick(0));
  Store.update(...tick(1));
  assert.equal(server.posts.length, 0);
  Store.update(st => { st.weight = 62.5; }, 'Update weight', { flush: true });
  await idle();
  assert.deepEqual(server.posts, [{ state: { ticks: [0, 1], weight: 62.5 }, sha: 'sha0', message: 'Update weight\n\n- Tick: 0\n- Tick: 1' }]);
  assert.equal(Store.dirty, false);
  assert.equal(pill.dataset.status, 'synced');
});

test('normal save: a change made during a save goes out in the next one', async () => {
  Store.update(...tick(0), { flush: true });
  await Promise.resolve();
  Store.update(...tick(1), { flush: true });
  await idle();
  assert.deepEqual(server.posts.map(p => [p.message, p.sha, p.state.ticks]), [['Tick: 0', 'sha0', [0]], ['Tick: 1', 'sha1', [0, 1]]]);
});

test('normal save: a failed save keeps its changes for the next one', async () => {
  server.reject = 500;
  Store.update(...tick(0), { flush: true });
  await idle();
  assert.equal(pill.dataset.status, 'error');
  assert.equal(Store.dirty, true);
  server.reject = null;
  Store.update(...tick(1), { flush: true });
  await idle();
  assert.deepEqual(server.posts.map(p => p.message), ['Tick: 1\n\n- Tick: 0']);
});

test('409: pending changes are replayed on the newer state and saved', async () => {
  Store.update(...tick(0));
  Store.update(...tick(1));
  otherDeviceSaves(st => { st.weight = 65; st.ticks.push(5); });
  await Store.save();
  await idle();
  assert.deepEqual(server.state, { ticks: [5, 0, 1], weight: 65 });
  assert.equal(server.posts[0].message, 'Tick: 1\n\n- Tick: 0');
  assert.deepEqual(Store.state, server.state);
  assert.equal(Store.dirty, false);
  assert.equal(pill.dataset.status, 'synced');
});

test('409 every time: one retry, then an error, with the changes kept', async () => {
  server.alwaysStale = true;
  Store.update(...tick(0), { flush: true });
  await idle();
  assert.equal(server.conflicts, 2);
  assert.equal(pill.dataset.status, 'error');
  assert.equal(Store.dirty, true);
  server.alwaysStale = false;
  await Store.save();
  assert.deepEqual(server.state.ticks, [0]);
});

test('409 while the reload fails: the changes are kept', async () => {
  Store.update(...tick(0));
  otherDeviceSaves(st => { st.weight = 65; });
  const online = globalThis.fetch;
  globalThis.fetch = (url, opts) => opts?.method === 'POST' ? online(url, opts) : Promise.reject(new TypeError('offline'));
  await Store.save();
  globalThis.fetch = online;
  assert.equal(pill.dataset.status, 'error');
  await Store.save();
  assert.deepEqual(server.state, { ticks: [0], weight: 65 });
});

test('rejected password: reconnecting keeps the changes', async () => {
  server.reject = 401;
  Store.update(...tick(0), { flush: true });
  await idle();
  server.reject = null;
  Store.savePassword('right');
  await Store.load();
  assert.deepEqual(Store.state.ticks, [0]);
  assert.equal(pill.dataset.status, 'pending');
  await Store.save();
  assert.deepEqual(server.state.ticks, [0]);
});

test('three quick saves make no empty commit', async () => {
  for (const i of [0, 1, 2]) Store.update(...tick(i), { flush: true });
  await idle();
  assert.deepEqual(server.state.ticks, [0, 1, 2]);
  assert.ok(server.posts.every(p => p.message !== 'Update state'), JSON.stringify(server.posts.map(p => p.message)));
});

test('refresh picks up what another device saved', async () => {
  otherDeviceSaves(s => s.ticks.push(7));
  await Store.refresh();
  assert.deepEqual(Store.state.ticks, [7]);
  Store.update(...tick(1), { flush: true });
  await idle();
  assert.deepEqual(server.state.ticks, [7, 1]);
  assert.equal(server.conflicts, 0);
});

test('a change made while refreshing is kept and saved', async () => {
  otherDeviceSaves(s => s.ticks.push(7));
  const refreshing = Store.refresh();
  Store.update(...tick(1), { flush: true });
  await refreshing;
  await idle();
  assert.deepEqual(server.state.ticks, [7, 1]);
});

test('refresh retries a failed save instead of dropping it', async () => {
  server.reject = 500;
  Store.update(...tick(1), { flush: true });
  await idle();
  server.reject = 0;
  await Store.refresh();
  assert.deepEqual(server.state.ticks, [1]);
  assert.equal(Store.dirty, false);
});
