/**
 * Regression: on production the navbar Nuts balance flipped between unrelated
 * wallets (200.1K / 0) after claiming. Render's edge gives every connection a
 * different proxy hop, so the IP-keyed guest wallet changed per request.
 * Here a rotating X-Forwarded-For hop simulates that edge while
 * CF-Connecting-IP carries the real visitor, like Cloudflare does.
 */
const { test, expect } = require('@playwright/test');
const { io } = require('socket.io-client');

const API = `http://127.0.0.1:${process.env.HELLOOOO_API_PORT || '3000'}`;
const randIp = () => `198.18.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;
let hop = 0;
const proxyHop = () => `172.71.${(hop += 1) % 250}.${(hop * 7) % 250}`;

test('guest wallet is the same for every request and the socket, before and after a claim', async ({ request }) => {
  const visitor = randIp();
  const h = () => ({ 'cf-connecting-ip': visitor, 'x-forwarded-for': proxyHop() });

  const first = await (await request.get(`${API}/api/user/coins`, { headers: h() })).json();
  const claim = await request.post(`${API}/api/user/claim`, { headers: h() });
  expect(claim.ok()).toBeTruthy();
  const claimed = await claim.json();
  expect(claimed.wallet).toBe('guest');
  expect(claimed.coins).toBe(first.coins + claimed.payout);

  for (let i = 0; i < 6; i += 1) {
    const now = await (await request.get(`${API}/api/user/coins`, { headers: h() })).json();
    expect(now.coins).toBe(claimed.coins);
    expect(now.canClaim).toBe(false);
  }

  // The socket (heartbeat-driven coins-updated) must report the same wallet.
  const socket = io(API, { transports: ['websocket'], extraHeaders: h(), reconnection: false });
  try {
    const pushed = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('no coins-updated')), 10000);
      socket.on('coins-updated', (d) => { if (d && d.coins !== undefined) { clearTimeout(t); resolve(d.coins); } });
      socket.on('connect', () => socket.emit('accumulate-activity', { seconds: 20 }));
    });
    expect(pushed).toBe(claimed.coins);
  } finally {
    socket.close();
  }
});

test('navbar balance stays put after a claim across refetches and socket pushes', async ({ browser }) => {
  test.setTimeout(90_000);
  const visitor = randIp();
  const ctx = await browser.newContext();
  // The dev proxy turns this cookie into CF-Connecting-IP (HTTP and the
  // websocket handshake); REST calls also get a rotating proxy hop.
  await ctx.addCookies([{ name: 'hl_test_cf', value: visitor, url: test.info().project.use.baseURL || 'http://127.0.0.1:5173' }]);
  await ctx.route('**/api/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': proxyHop() } }));
  await ctx.addInitScript(() => {
    sessionStorage.setItem('wc_age', '1');
    sessionStorage.setItem('wc_bot', '1');
    try { localStorage.setItem('mm_pwa_dismissed', '1'); } catch { /* ignore */ }
  });
  const page = await ctx.newPage();
  await page.goto('/');
  const badge = page.locator('button[aria-label$=" Nuts"]').locator('visible=true').first();
  await expect(badge).toBeVisible({ timeout: 20000 });
  const before = Number((await badge.getAttribute('aria-label')).replace(/\D/g, ''));

  await badge.click();
  const claimBtn = page.getByRole('button', { name: /Claim/ }).first();
  await expect(claimBtn).toBeVisible();
  const claimRes = page.waitForResponse((r) => r.url().includes('/api/user/claim'));
  await claimBtn.click();
  const claimed = await (await claimRes).json();
  const expected = claimed.coins;
  expect(expected).toBeGreaterThan(before);
  await expect(badge).toHaveAttribute('aria-label', `${expected} Nuts`);

  // 35 s covers the 30 s REST resync and at least one 20 s activity heartbeat.
  const seen = new Set();
  for (let i = 0; i < 35; i += 1) {
    seen.add(await badge.getAttribute('aria-label'));
    await page.waitForTimeout(1000);
  }
  expect([...seen]).toEqual([`${expected} Nuts`]);
  await ctx.close();
});
