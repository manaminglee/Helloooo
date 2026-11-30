/**
 * DM gift idempotency — node server/__dmtest.js
 */
const assert = require('assert');
const { registerDmChat } = require('./dmChat');
const { GIFTS } = require('./giftCatalog');

let passed = 0;
const ok = (name) => { passed += 1; console.log(`  ✓ ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function harness(start = { ada: 1000000, bob: 0 }) {
  const wallets = new Map(Object.entries(start));
  let chain = Promise.resolve();
  const locked = (fn) => { const next = chain.then(fn, fn); chain = next.then(() => {}, () => {}); return next; };
  const audioIdentity = {
    wallets,
    debits: 0,
    getByUsername: (k) => (wallets.has(k) ? { username: k } : null),
    getSession: () => null,
    debit: (k, amt) => locked(async () => {
      audioIdentity.debits += 1;
      await sleep(3);
      const bal = wallets.get(k) || 0;
      if (bal < amt) return { ok: false, error: 'Not enough Nuts' };
      wallets.set(k, bal - amt);
      return { ok: true, balance: bal - amt };
    }),
    credit: (k, amt) => locked(async () => { wallets.set(k, (wallets.get(k) || 0) + amt); return { ok: true, balance: wallets.get(k) }; }),
    giftXp: async () => null,
  };
  const emitted = [];
  const io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
  const app = { get() {}, post() {}, put() {}, patch() {}, delete() {}, use() {} };
  const dm = registerDmChat(app, io, {
    supabase: null, localDb: {}, saveLocalDb: () => {}, audioIdentity,
    getCreatorForRequest: async () => ({}), sanitize: (s) => s, audit: () => {}, users: new Map(),
  });
  return { dm, audioIdentity, emitted };
}

(async () => {
  console.log('\n── DM gift idempotency ──');
  const gift = GIFTS.find((g) => g.cost <= 100) || GIFTS[0];
  const base = { senderKeyRaw: 'audio:ada', toKeyRaw: 'audio:bob', kind: 'gift', giftId: gift.id };

  {
    const { dm, audioIdentity, emitted } = harness();
    const id = 'req_abcdef123456';
    const results = await Promise.all(Array.from({ length: 5 }, () => dm.sendMessage({ ...base, requestId: id })));
    assert.ok(results.every((r) => r.ok));
    // Live catalog price (admin overrides can differ from the static list).
    const cost = 1000000 - audioIdentity.wallets.get('ada');
    assert.ok(cost > 0);
    assert.strictEqual(audioIdentity.debits, 1);
    assert.strictEqual(new Set(results.map((r) => r.message.id)).size, 1);
    assert.strictEqual(results.filter((r) => r.duplicate).length, 4);
    assert.strictEqual(emitted.filter((e) => e.ev === 'dm:message').length, 1);
    ok('5 racing sends with one requestId charge once, post one message');

    const later = await dm.sendMessage({ ...base, requestId: id });
    assert.strictEqual(later.duplicate, true);
    assert.strictEqual(audioIdentity.wallets.get('ada'), 1000000 - cost);
    ok('a later retry with the same requestId returns the first result');

    const other = await dm.sendMessage({ ...base, requestId: 'req_second_tap_99' });
    assert.strictEqual(other.ok, true);
    assert.strictEqual(audioIdentity.wallets.get('ada'), 1000000 - cost * 2);
    ok('a new requestId is a new gift');

    const bob = await dm.sendMessage({ senderKeyRaw: 'audio:bob', toKeyRaw: 'audio:ada', kind: 'text', text: 'hi', requestId: id });
    assert.strictEqual(bob.ok, true);
    assert.notStrictEqual(bob.message.id, results[0].message.id);
    ok('request ids are scoped per sender');
  }

  {
    const { dm, audioIdentity } = harness({ ada: 0, bob: 0 });
    const id = 'req_broke_000001';
    const first = await dm.sendMessage({ ...base, requestId: id });
    assert.strictEqual(first.ok, false);
    audioIdentity.wallets.set('ada', first.needed);
    const retry = await dm.sendMessage({ ...base, requestId: id });
    assert.strictEqual(retry.ok, true);
    assert.strictEqual(audioIdentity.wallets.get('ada'), 0);
    ok('a failed send (not enough Nuts) can be retried with the same id after topping up');
  }

  {
    const { dm, audioIdentity } = harness();
    const bad = await dm.sendMessage({ ...base, requestId: 'x' });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(audioIdentity.debits, 0);
    const legacy = await dm.sendMessage({ ...base });
    assert.strictEqual(legacy.ok, true);
    ok('malformed requestId is refused without charging; legacy sends without one still work');
  }

  console.log(`\n${passed} DM checks passed\n`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
