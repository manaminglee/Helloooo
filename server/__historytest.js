/**
 * Nuts history read model — node server/__historytest.js
 */
const assert = require('assert');
const { createCoinHistory } = require('./coinHistory');

let passed = 0;
const ok = (name) => { passed += 1; console.log(`  ✓ ${name}`); };

function fakeSupabase({ rows = [], error = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const q = { table, filters: [] };
      const chain = {
        select() { return chain; },
        eq(col, v) { q.filters.push(['eq', col, v]); return chain; },
        order() { return chain; },
        limit(n) { q.limit = n; return chain; },
        lt(col, v) { q.filters.push(['lt', col, v]); return chain; },
        then(resolve) { calls.push(q); resolve(error ? { data: null, error } : { data: rows, error: null }); },
      };
      return chain;
    },
  };
}

(async () => {
  console.log('\n── Nuts history ──');
  {
    const localDb = {};
    let saves = 0;
    const h = createCoinHistory({ localDb, saveLocalDb: () => { saves += 1; }, perWallet: 5 });
    h.record('audio:ada', { delta: 30, reason: 'daily_claim', balanceAfter: 55, meta: { streak: 2, ip: '1.2.3.4', toSocketId: 'abc' } });
    h.record('audio:ada', { delta: 0, reason: 'gift_xp', balanceAfter: 55 });
    h.record('audio:ada', { delta: -5, reason: 'spend_3d-emoji', balanceAfter: 50 });
    h.record('ip:9.9.9.9', { delta: 40, reason: 'activity_reward_3m', balanceAfter: 40 });
    const page = await h.list('audio:ada');
    assert.deepStrictEqual(page.entries.map((e) => e.delta), [-5, 30]);
    assert.strictEqual(page.entries[1].meta.streak, 2);
    assert.strictEqual(page.entries[1].meta.ip, undefined);
    assert.strictEqual(page.entries[1].meta.toSocketId, undefined);
    ok('newest first, zero-delta bookkeeping hidden, ip / socket ids never exposed');

    const guest = await h.list('ip:9.9.9.9');
    assert.strictEqual(guest.entries.length, 1);
    assert.strictEqual((await h.list('ip:8.8.8.8')).entries.length, 0);
    ok('wallets are kept apart');

    for (let i = 0; i < 10; i += 1) h.record('audio:bob', { delta: i + 1, reason: 'daily_claim', balanceAfter: i });
    const bob = await h.list('audio:bob', { limit: 3 });
    assert.strictEqual(bob.entries.length, 3);
    assert.ok(bob.nextCursor);
    assert.strictEqual((await h.list('audio:bob', { limit: 100 })).entries.length, 5);
    ok('ring is capped per wallet and pages carry a cursor');

    await new Promise((r) => setTimeout(r, 1100));
    assert.ok(saves >= 1);
    assert.ok(Array.isArray(localDb.coin_history['audio:ada']));
    const reloaded = createCoinHistory({ localDb, saveLocalDb: () => {} });
    assert.strictEqual((await reloaded.list('audio:ada')).entries.length, 2);
    ok('without Supabase, history persists to the local DB and reloads');
  }

  {
    const rows = [
      { id: 'u2', delta: -50, reason: 'spend_screenshare', balance_after: 10, meta: { ip: 'x' }, created_at: '2026-11-30T10:00:00Z' },
      { id: 'u1', delta: 0, reason: 'gift_xp', balance_after: 60, meta: {}, created_at: '2026-11-30T09:00:00Z' },
      { id: 'u0', delta: 60, reason: 'coin_pack_taster', balance_after: 60, meta: { packageId: 'taster' }, created_at: '2026-11-30T08:00:00Z' },
    ];
    const sb = fakeSupabase({ rows });
    const h = createCoinHistory({ supabase: sb });
    const page = await h.list('audio:ada', { before: '2026-12-01T00:00:00Z' });
    assert.strictEqual(page.source, 'ledger');
    assert.deepStrictEqual(page.entries.map((e) => e.id), ['u2', 'u0']);
    assert.strictEqual(page.entries[0].meta.ip, undefined);
    assert.strictEqual(sb.calls[0].table, 'mm_audio_coin_ledger');
    assert.deepStrictEqual(sb.calls[0].filters[0], ['eq', 'username_key', 'ada']);
    assert.strictEqual(sb.calls[0].filters[1][0], 'lt');
    await h.list('ip:1.2.3.4');
    assert.strictEqual(sb.calls[1].table, 'coin_ledger');
    assert.deepStrictEqual(sb.calls[1].filters[0], ['eq', 'ip', '1.2.3.4']);
    ok('with Supabase, reads the existing ledgers for the right wallet');
  }

  {
    const sb = fakeSupabase({ error: { message: 'relation "mm_audio_coin_ledger" does not exist' } });
    const h = createCoinHistory({ supabase: sb });
    h.record('audio:ada', { delta: 30, reason: 'daily_claim', balanceAfter: 30 });
    const warn = console.warn; console.warn = () => {};
    const page = await h.list('audio:ada');
    console.warn = warn;
    assert.strictEqual(page.source, 'memory-fallback');
    assert.strictEqual(page.entries.length, 1);
    ok('a missing / failing ledger table degrades to recent memory instead of erroring');
  }

  console.log(`\n${passed} history checks passed\n`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
