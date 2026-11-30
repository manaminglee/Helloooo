/**
 * Client IP behind Cloudflare/Render — the guest Nuts wallet, claim cooldown,
 * bans and rate limits are keyed by it, so it must be the same value for
 * every request and socket of one visitor, whatever proxy hop carried it.
 */
const assert = require('assert');
const { httpClientIp, socketClientIp, trustCloudflareHeader } = require('./clientIp');

let passed = 0;
const ok = (m) => { passed += 1; console.log(`  ✓ ${m}`); };
function withEnv(env, fn) {
  const prev = {};
  for (const k of Object.keys(env)) { prev[k] = process.env[k]; if (env[k] == null) delete process.env[k]; else process.env[k] = env[k]; }
  try { fn(); } finally { for (const k of Object.keys(prev)) { if (prev[k] == null) delete process.env[k]; else process.env[k] = prev[k]; } }
}
const req = (xffResolved, cf) => ({ ip: xffResolved, headers: cf ? { 'cf-connecting-ip': cf } : {} });
const sock = (xff, cf) => ({ handshake: { address: '10.0.0.1', headers: { ...(xff ? { 'x-forwarded-for': xff } : {}), ...(cf ? { 'cf-connecting-ip': cf } : {}) } } });

withEnv({ RENDER: 'true', TRUST_CF_CONNECTING_IP: null }, () => {
  assert.strictEqual(trustCloudflareHeader(), true);
  // Render's edge hands each connection a different proxy hop.
  const ips = ['172.71.1.10', '172.71.9.33', '162.158.4.2'].map((hop) => httpClientIp(req(hop, '203.0.113.7')));
  assert.deepStrictEqual(new Set(ips), new Set(['203.0.113.7']));
  ok('on Render, every HTTP request of one visitor resolves to CF-Connecting-IP');
  const sid = socketClientIp(sock('198.51.100.1, 172.71.1.10', '203.0.113.7'));
  assert.strictEqual(sid, '203.0.113.7');
  ok('the socket handshake resolves to the same IP as HTTP');
  assert.strictEqual(httpClientIp(req('172.71.1.10', 'not-an-ip')), '172.71.1.10');
  assert.strictEqual(httpClientIp(req('172.71.1.10', '')), '172.71.1.10');
  ok('a missing or malformed CF header falls back to the proxy chain');
  assert.strictEqual(httpClientIp(req('172.71.1.10', '::ffff:203.0.113.7')), '203.0.113.7');
  ok('IPv4-mapped CF values are normalized');
});

withEnv({ RENDER: null, TRUST_CF_CONNECTING_IP: null }, () => {
  assert.strictEqual(httpClientIp(req('203.0.113.9', '6.6.6.6')), '203.0.113.9');
  assert.strictEqual(socketClientIp(sock('203.0.113.9', '6.6.6.6')), '203.0.113.9');
  ok('off Cloudflare the header is ignored, so a direct client cannot forge it');
});

withEnv({ RENDER: 'true', TRUST_CF_CONNECTING_IP: '0' }, () => {
  assert.strictEqual(httpClientIp(req('203.0.113.9', '6.6.6.6')), '203.0.113.9');
  ok('TRUST_CF_CONNECTING_IP=0 opts out even on Render');
});

console.log(`\n${passed} client-ip checks passed`);
