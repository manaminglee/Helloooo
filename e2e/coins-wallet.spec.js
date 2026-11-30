/**
 * Socket-level Nuts spends: the server charges the wallet the user sees,
 * answers with an ack, refuses when short, and never double-spends.
 */
const { test, expect } = require('@playwright/test');
const { io } = require('socket.io-client');

const apiOrigin = `http://127.0.0.1:${process.env.HELLOOOO_API_PORT || '3000'}`;

function uniqueName() {
  return `Nut${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}

async function connectSignedIn(token) {
  const socket = io(apiOrigin, { transports: ['websocket'], forceNew: true });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  const attached = await new Promise((resolve) => socket.emit('audio-identity:attach', { token }, resolve));
  expect(attached.ok).toBeTruthy();
  return socket;
}

const spend = (socket, reason) => new Promise((resolve) => socket.emit('spend-coins', { reason }, resolve));

test.describe('Nuts spends over the socket', () => {
  test('signed-in spend charges the voice wallet and refuses when short', async ({ request }) => {
    const reg = await request.post(`${apiOrigin}/api/audio-identity/register`, { data: { username: uniqueName(), pin: '7392' } });
    const body = await reg.json();
    expect(body.ok).toBeTruthy();
    const start = body.identity.coins;
    expect(start).toBeGreaterThanOrEqual(5);

    const socket = await connectSignedIn(body.token);
    try {
      const pushed = new Promise((resolve) => socket.on('coins-updated', (d) => { if (d?.audio) resolve(d); }));
      const first = await spend(socket, '3d-emoji'); // server price: 5
      expect(first.ok).toBe(true);
      expect(first.charged).toBe(5);
      expect(first.balance).toBe(start - 5);
      expect((await pushed).coins).toBe(start - 5);

      const me = await (await request.get(`${apiOrigin}/api/audio-identity/me`, { headers: { 'x-audio-session': body.token } })).json();
      expect(me.identity.coins).toBe(start - 5);

      if (start - 5 < 50) {
        const second = await spend(socket, 'screenshare'); // server price: 50
        expect(second.ok).toBe(false);
        expect(String(second.error)).toMatch(/Not enough Nuts/);
        const after = await (await request.get(`${apiOrigin}/api/audio-identity/me`, { headers: { 'x-audio-session': body.token } })).json();
        expect(after.identity.coins).toBe(start - 5);
      }

      const unknown = await spend(socket, 'free-money');
      expect(unknown.ok).toBe(false);

      // The spend shows up in this wallet's history, and only there.
      const hist = await (await request.get(`${apiOrigin}/api/wallet/history`, { headers: { 'x-audio-session': body.token } })).json();
      expect(hist.ok).toBe(true);
      expect(hist.wallet).toBe('voice');
      expect(hist.balance).toBe(start - 5);
      const row = hist.entries.find((e) => e.reason === 'spend_3d-emoji');
      expect(row?.delta).toBe(-5);
      expect(row?.balanceAfter).toBe(start - 5);
      expect(hist.entries.some((e) => e.reason === 'registration_bonus')).toBe(true);

      const expired = await request.get(`${apiOrigin}/api/wallet/history`, { headers: { 'x-audio-session': 'not-a-real-session' } });
      expect(expired.status()).toBe(401);
    } finally {
      socket.close();
    }
  });

  test('parallel spends on one wallet cannot double-spend', async ({ request }) => {
    const reg = await request.post(`${apiOrigin}/api/audio-identity/register`, { data: { username: uniqueName(), pin: '7392' } });
    const body = await reg.json();
    const start = body.identity.coins;
    const socket = await connectSignedIn(body.token);
    try {
      const tries = Math.floor(start / 5) + 3;
      const results = await Promise.all(Array.from({ length: tries }, () => spend(socket, '3d-emoji')));
      const wins = results.filter((r) => r.ok).length;
      expect(wins).toBe(Math.floor(start / 5));
      const me = await (await request.get(`${apiOrigin}/api/audio-identity/me`, { headers: { 'x-audio-session': body.token } })).json();
      expect(me.identity.coins).toBe(start - wins * 5);
      expect(me.identity.coins).toBeGreaterThanOrEqual(0);
    } finally {
      socket.close();
    }
  });
});
