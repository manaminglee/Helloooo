/**
 * Coins / Nuts economy checks — node server/__coinstest.js
 *
 * Covers the money paths fixed on fix/coins-system:
 *  - atomic spend under concurrency, no negative balances
 *  - Razorpay verify reads the order from the provider (tampered body ignored)
 *  - Cashfree verify cannot be replayed, and racing verifies credit once
 *  - gifts pay the recipient's own wallet and refund the sender on failure
 *  - gift-to-all charges only for connected recipients
 */
const assert = require('assert');
const crypto = require('crypto');
const { registerEconomy } = require('./economy');
const { registerPayments } = require('./payments');
const { COIN_PACKAGES, GIFTS } = require('./giftCatalog');

let passed = 0;
const ok = (name) => { passed += 1; console.log(`  ✓ ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mockApp() {
  const routes = {};
  const add = (method) => (path, ...handlers) => { routes[`${method} ${path}`] = handlers[handlers.length - 1]; };
  return { routes, get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE'), use: () => {} };
}
function mockIo() {
  const emitted = [];
  return { emitted, to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }), emit: () => {} };
}
async function call(app, key, body = {}, query = {}) {
  const handler = app.routes[key];
  assert.ok(handler, `route ${key} registered`);
  const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  const req = { body, query, headers: {}, socket: { remoteAddress: '10.0.0.9' }, ip: '10.0.0.9' };
  await handler(req, res);
  return res;
}

/** In-memory voice wallet with the same per-user lock contract as audioIdentity. */
function fakeAudioIdentity(start = {}) {
  const wallets = new Map(Object.entries(start));
  const locks = new Map();
  const lock = (k, fn) => {
    const prev = locks.get(k) || Promise.resolve();
    const next = prev.then(fn, fn);
    locks.set(k, next.then(() => {}, () => {}));
    return next;
  };
  const view = (k) => ({ username: k, coins: wallets.get(k) || 0 });
  const api = {
    wallets,
    failCreditFor: new Set(),
    payments: [],
    async credit(k, amt) {
      return lock(k, async () => {
        if (api.failCreditFor.has(k)) return { ok: false, error: 'wallet offline' };
        await sleep(1);
        wallets.set(k, (wallets.get(k) || 0) + amt);
        return { ok: true, balance: wallets.get(k), identity: view(k) };
      });
    },
    async debit(k, amt) {
      return lock(k, async () => {
        const bal = wallets.get(k) || 0;
        await sleep(1);
        if (bal < amt) return { ok: false, error: 'Not enough Nuts', balance: bal };
        wallets.set(k, bal - amt);
        return { ok: true, balance: bal - amt, identity: view(k) };
      });
    },
    async creditCoinPack(k, coins) {
      const r = await api.credit(k, coins);
      return { ...r, credited: coins, bonus: 0 };
    },
    async recordPayment(p) { api.payments.push(p); },
    async giftXp() { return null; },
  };
  return api;
}

function makeEconomy({ ipBalances = {}, users = new Map(), audioIdentity = null } = {}) {
  const coinUsers = new Map();
  for (const [ip, coins] of Object.entries(ipBalances)) coinUsers.set(ip, { ip, coins, registered: true });
  const getCoinUser = async (ip) => {
    if (!coinUsers.has(ip)) coinUsers.set(ip, { ip, coins: 0 });
    await sleep(1); // yield so unlocked code would interleave
    return coinUsers.get(ip);
  };
  const updateCoinUser = async (ip, patch) => {
    await sleep(1);
    Object.assign(coinUsers.get(ip), patch);
  };
  const io = mockIo();
  const economy = registerEconomy(mockApp(), io, {
    users, getCoinUser, updateCoinUser, supabase: null, saveLocalDb: () => {},
    isAdminRequest: () => false, sanitize: (s) => String(s || ''), audit: () => {},
    getAudioChannel: () => null, rateLimit: () => ({ ok: true }), audioIdentity,
  });
  return { economy, coinUsers, io };
}

async function testAtomicSpend() {
  console.log('\n── atomic spend ──');
  const { economy, coinUsers } = makeEconomy({ ipBalances: { '1.1.1.1': 50 } });
  const results = await Promise.all(Array.from({ length: 10 }, () => economy.debit('1.1.1.1', 25, 'room-boost')));
  assert.strictEqual(results.filter((r) => r.ok).length, 2);
  assert.strictEqual(coinUsers.get('1.1.1.1').coins, 0);
  ok('10 concurrent 25-Nut spends on 50 Nuts: exactly 2 succeed, balance 0');

  const fail = await economy.debit('1.1.1.1', 5, 'screenshare');
  assert.strictEqual(fail.ok, false);
  assert.match(fail.error, /Not enough Nuts/);
  assert.strictEqual(coinUsers.get('1.1.1.1').coins, 0);
  ok('insufficient funds is refused and never goes negative');

  for (const bad of [0, -10, 'abc', NaN]) {
    const r = await economy.debit('1.1.1.1', bad, 'x');
    assert.strictEqual(r.ok, false);
  }
  const neg = await economy.credit('1.1.1.1', -100, 'x');
  assert.strictEqual(neg.ok, false);
  assert.strictEqual(coinUsers.get('1.1.1.1').coins, 0);
  ok('zero / negative / junk amounts are rejected on both debit and credit');
}

async function testWalletRouting() {
  console.log('\n── spends hit the wallet the user sees ──');
  const users = new Map([
    ['sVoice', { ip: '2.2.2.2', nickname: 'Ada', audioIdentity: { username: 'Ada', coins: 40 } }],
    ['sGuest', { ip: '3.3.3.3', nickname: 'Guest' }],
  ]);
  const audio = fakeAudioIdentity({ ada: 40 });
  const { economy, coinUsers } = makeEconomy({ ipBalances: { '2.2.2.2': 100, '3.3.3.3': 30 }, users, audioIdentity: audio });
  const r1 = await economy.wallet.debit(economy.wallet.ctxFromSocket('sVoice', '2.2.2.2'), 25, 'room-boost');
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(audio.wallets.get('ada'), 15);
  assert.strictEqual(coinUsers.get('2.2.2.2').coins, 100);
  ok('signed-in spend debits the voice wallet, not the hidden IP wallet');

  const r2 = await economy.wallet.debit(economy.wallet.ctxFromSocket('sGuest', '3.3.3.3'), 25, 'room-boost');
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(coinUsers.get('3.3.3.3').coins, 5);
  ok('guest spend debits the guest wallet');

  const many = await Promise.all(Array.from({ length: 5 }, () => economy.wallet.debit(economy.wallet.ctxFromSocket('sVoice', '2.2.2.2'), 15, 'x')));
  assert.strictEqual(many.filter((r) => r.ok).length, 1);
  assert.strictEqual(audio.wallets.get('ada'), 0);
  ok('concurrent voice-wallet spends cannot double-spend');
}

async function testGifts() {
  console.log('\n── gifts ──');
  const gift = GIFTS.find((g) => g.cost >= 10) || GIFTS[0];
  const users = new Map([
    ['guestSender', { ip: '4.4.4.4', nickname: 'G' }],
    ['voiceRecipient', { ip: '5.5.5.5', nickname: 'Creator', audioIdentity: { username: 'Cre', coins: 0 } }],
    ['guestRecipient', { ip: '6.6.6.6', nickname: 'R' }],
  ]);
  const audio = fakeAudioIdentity({ cre: 0 });
  const { economy, coinUsers } = makeEconomy({ ipBalances: { '4.4.4.4': gift.cost * 10, '5.5.5.5': 0 }, users, audioIdentity: audio });
  const share = Math.floor(gift.cost * gift.creatorShare);

  const sent = await economy.sendGift({ fromIp: '4.4.4.4', fromSocketId: 'guestSender', toSocketId: 'voiceRecipient', giftId: gift.id });
  assert.strictEqual(sent.ok, true, sent.error);
  assert.strictEqual(coinUsers.get('4.4.4.4').coins, gift.cost * 9);
  assert.strictEqual(audio.wallets.get('cre'), share);
  assert.strictEqual(coinUsers.get('5.5.5.5').coins, 0);
  ok('guest → signed-in gift pays the recipient\'s voice wallet');

  audio.failCreditFor.add('cre');
  const failed = await economy.sendGift({ fromIp: '4.4.4.4', fromSocketId: 'guestSender', toSocketId: 'voiceRecipient', giftId: gift.id });
  assert.strictEqual(failed.ok, false);
  assert.match(failed.error, /returned/);
  assert.strictEqual(coinUsers.get('4.4.4.4').coins, gift.cost * 9);
  ok('recipient credit failure refunds the sender in full');
  audio.failCreditFor.clear();

  const before = coinUsers.get('4.4.4.4').coins;
  const all = await economy.sendGiftToAll({
    fromIp: '4.4.4.4', fromSocketId: 'guestSender', giftId: gift.id,
    targetIds: ['voiceRecipient', 'guestRecipient', 'ghost-left-already'],
  });
  assert.strictEqual(all.ok, true, all.error);
  assert.strictEqual(all.count, 2);
  assert.strictEqual(coinUsers.get('4.4.4.4').coins, before - gift.cost * 2);
  ok('gift-to-all charges only for recipients still connected');

  audio.failCreditFor.add('cre');
  const before2 = coinUsers.get('4.4.4.4').coins;
  const partial = await economy.sendGiftToAll({
    fromIp: '4.4.4.4', fromSocketId: 'guestSender', giftId: gift.id, targetIds: ['voiceRecipient', 'guestRecipient'],
  });
  assert.strictEqual(partial.ok, true);
  assert.strictEqual(partial.refunded, 1);
  assert.strictEqual(coinUsers.get('4.4.4.4').coins, before2 - gift.cost);
  ok('gift-to-all refunds the share of recipients who could not be paid');

  const self = await economy.sendGift({ fromIp: '4.4.4.4', fromSocketId: 'guestSender', toSocketId: 'guestSender', giftId: gift.id });
  assert.strictEqual(self.ok, false);
  const broke = makeEconomy({ ipBalances: { '7.7.7.7': 0 }, users: new Map([['p', { ip: '7.7.7.7' }], ['q', { ip: '8.8.8.8' }]]) });
  const none = await broke.economy.sendGift({ fromIp: '7.7.7.7', fromSocketId: 'p', toSocketId: 'q', giftId: gift.id });
  assert.strictEqual(none.ok, false);
  assert.strictEqual(broke.coinUsers.get('7.7.7.7').coins, 0);
  ok('self-gifts and unaffordable gifts are refused without charging');
}

function paymentsHarness({ orders = {}, cashfree = {} } = {}) {
  const consumed = new Map();
  const persistence = {
    hasConsumedPayment: (ref) => consumed.has(ref),
    markPaymentConsumed: async (ref, meta) => { await sleep(5); consumed.set(ref, meta); },
    grantProSubscription: async () => ({ proUntil: Date.now() + 1 }),
  };
  const audio = fakeAudioIdentity({ ada: 0, mallory: 0 });
  const app = mockApp();
  registerPayments(app, {
    persistence, blockedIps: new Set(), io: mockIo(), users: new Map(), audioIdentity: audio, getMarket: () => null,
    fetchRazorpayOrder: async (id) => orders[id] || null,
    verifyCashfreeOrder: async (id) => { await sleep(5); return cashfree[id] || null; },
  });
  return { app, audio, consumed };
}

async function testRazorpay() {
  console.log('\n── Razorpay verify ──');
  process.env.RAZORPAY_KEY_SECRET = 'coins-test-secret-not-real';
  delete process.env.PAYMENT_TEST_MODE;
  const small = COIN_PACKAGES[0];
  const big = COIN_PACKAGES[COIN_PACKAGES.length - 1];
  const sign = (o, p) => crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${o}|${p}`).digest('hex');
  const { app, audio } = paymentsHarness({
    orders: {
      order_small: { id: 'order_small', amount: small.priceInr * 100, notes: { product: 'coins', packageId: small.id, audioUsername: 'ada' } },
      order_lies: { id: 'order_lies', amount: small.priceInr * 100, notes: { product: 'coins', packageId: big.id, audioUsername: 'ada' } },
    },
  });

  const bad = await call(app, 'POST /api/payment/verify-razorpay', { razorpay_order_id: 'order_small', razorpay_payment_id: 'pay_1', razorpay_signature: 'nope' });
  assert.strictEqual(bad.code, 400);
  assert.strictEqual(audio.wallets.get('ada'), 0);
  ok('bad signature credits nothing');

  const body = {
    razorpay_order_id: 'order_small', razorpay_payment_id: 'pay_1', razorpay_signature: sign('order_small', 'pay_1'),
    packageId: big.id, audioUsername: 'mallory', product: 'coins',
  };
  const first = await call(app, 'POST /api/payment/verify-razorpay', body);
  assert.strictEqual(first.body.ok, true, JSON.stringify(first.body));
  assert.strictEqual(audio.wallets.get('ada'), small.coins);
  assert.strictEqual(audio.wallets.get('mallory'), 0);
  ok('pack and buyer come from the order, not the tampered request body');

  const replay = await call(app, 'POST /api/payment/verify-razorpay', body);
  assert.strictEqual(replay.body.alreadyProcessed, true);
  assert.strictEqual(audio.wallets.get('ada'), small.coins);
  ok('replaying the same payment is a no-op');

  const lies = await call(app, 'POST /api/payment/verify-razorpay', {
    razorpay_order_id: 'order_lies', razorpay_payment_id: 'pay_2', razorpay_signature: sign('order_lies', 'pay_2'),
  });
  assert.strictEqual(lies.code, 400);
  assert.strictEqual(audio.wallets.get('ada'), small.coins);
  ok('order amount must match the package price');

  const { app: app2, audio: audio2 } = paymentsHarness({
    orders: { order_r: { id: 'order_r', amount: small.priceInr * 100, notes: { product: 'coins', packageId: small.id, audioUsername: 'ada' } } },
  });
  const race = { razorpay_order_id: 'order_r', razorpay_payment_id: 'pay_r', razorpay_signature: sign('order_r', 'pay_r') };
  await Promise.all(Array.from({ length: 5 }, () => call(app2, 'POST /api/payment/verify-razorpay', race)));
  assert.strictEqual(audio2.wallets.get('ada'), small.coins);
  ok('5 racing verifies of one payment credit exactly once');
}

async function testCashfree() {
  console.log('\n── Cashfree verify ──');
  delete process.env.PAYMENT_TEST_MODE;
  const pack = COIN_PACKAGES[0];
  const { app, audio, consumed } = paymentsHarness({ cashfree: { cf_1: { packageId: pack.id, audioUsername: 'ada' } } });

  const missing = await call(app, 'POST /api/payment/coins/verify', { packageId: pack.id, audioUsername: 'ada' });
  assert.strictEqual(missing.code, 400);
  ok('orderId is required outside test mode');

  const unpaid = await call(app, 'POST /api/payment/coins/verify', { orderId: 'cf_unpaid', audioUsername: 'ada' });
  assert.strictEqual(unpaid.code, 400);
  assert.strictEqual(audio.wallets.get('ada'), 0);
  ok('unpaid order credits nothing');

  const r1 = await call(app, 'POST /api/payment/coins/verify', { orderId: 'cf_1', audioUsername: 'ada' });
  assert.strictEqual(r1.body.ok, true, JSON.stringify(r1.body));
  assert.ok(consumed.has('cashfree:cf_1'));
  // The old bug: the replay check used a different key than the one stored.
  const r2 = await call(app, 'POST /api/payment/coins/verify', { orderId: 'cf_1', audioUsername: 'ada' });
  const r3 = await call(app, 'POST /api/payment/coins/verify', { orderId: 'cf_1', audioUsername: 'someone-else' });
  assert.strictEqual(r2.body.alreadyProcessed, true);
  assert.strictEqual(r3.body.alreadyProcessed, true);
  assert.strictEqual(audio.wallets.get('ada'), pack.coins);
  ok('a paid order is credited once, whoever replays it');

  const { app: app2, audio: audio2 } = paymentsHarness({ cashfree: { cf_r: { packageId: pack.id, audioUsername: 'ada' } } });
  await Promise.all(Array.from({ length: 5 }, () => call(app2, 'POST /api/payment/coins/verify', { orderId: 'cf_r' })));
  assert.strictEqual(audio2.wallets.get('ada'), pack.coins);
  ok('5 racing verifies of one Cashfree order credit exactly once');

  process.env.PAYMENT_TEST_MODE = 'true';
  const { app: app3, audio: audio3 } = paymentsHarness();
  const t = { testConfirm: true, orderId: 'sim_1', packageId: pack.id, audioUsername: 'ada' };
  await Promise.all([call(app3, 'POST /api/payment/coins/verify', t), call(app3, 'POST /api/payment/coins/verify', t)]);
  await call(app3, 'POST /api/payment/coins/verify', t);
  assert.strictEqual(audio3.wallets.get('ada'), pack.coins);
  ok('test-mode confirm is idempotent too');
  delete process.env.PAYMENT_TEST_MODE;
}

(async () => {
  await testAtomicSpend();
  await testWalletRouting();
  await testGifts();
  await testRazorpay();
  await testCashfree();
  console.log(`\n${passed} coins checks passed\n`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
