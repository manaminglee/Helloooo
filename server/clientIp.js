/**
 * Client IP derivation.
 *
 * X-Forwarded-For is attacker-controlled. A client may send its own value and
 * the proxy appends the real peer, so the LEFTMOST entry is whatever the client
 * claimed and the trustworthy one sits TRUST_PROXY_HOPS from the right. Reading
 * the leftmost entry lets anyone forge their IP and evade IP bans, rate limits
 * and IP-keyed sessions.
 *
 * Express already resolves this correctly from its `trust proxy` setting, so
 * HTTP paths defer to req.ip. Socket.IO handshakes have no equivalent and are
 * computed here from the same hop count.
 *
 * Behind Cloudflare (every Render service is), the hop count is not stable:
 * Render's edge appends one of many proxy addresses, so "N from the right"
 * lands on a proxy IP that changes from one connection to the next. Every
 * IP-keyed thing (guest Nuts wallet, claim cooldown, bans, rate limits) then
 * hops between shared proxy buckets — the navbar balance flipped between
 * unrelated wallets (e.g. 200.1K and 0) every refresh. Cloudflare sets
 * CF-Connecting-IP to the real client and overwrites any client-sent value,
 * so it is the authoritative source there. It is only trusted when the
 * server knows it sits behind Cloudflare (Render sets RENDER=true; or
 * TRUST_CF_CONNECTING_IP=1), otherwise a direct client could forge it.
 */
const net = require('net');

const TRUST_PROXY_HOPS = Math.max(1, Number(process.env.TRUST_PROXY_HOPS || 1) || 1);

function normalizeIp(ip) {
  const raw = String(ip || '').trim();
  if (!raw) return '';
  const bare = raw.startsWith('::ffff:') ? raw.slice('::ffff:'.length) : raw;
  return bare === '::1' ? '127.0.0.1' : bare;
}

function trustCloudflareHeader() {
  const flag = String(process.env.TRUST_CF_CONNECTING_IP || '').trim().toLowerCase();
  if (flag) return flag === '1' || flag === 'true' || flag === 'yes';
  return String(process.env.RENDER || '').trim().toLowerCase() === 'true';
}

/** CF-Connecting-IP when we are behind Cloudflare and it holds a real IP. */
function cloudflareIp(headers) {
  if (!headers || !trustCloudflareHeader()) return '';
  const raw = String(headers['cf-connecting-ip'] || '').trim();
  const ip = normalizeIp(raw);
  return ip && net.isIP(ip) ? ip : '';
}

/** Real client IP for an Express request. */
function httpClientIp(req) {
  const cf = cloudflareIp(req?.headers);
  if (cf) return cf;
  return normalizeIp(req?.ip || req?.socket?.remoteAddress || req?.connection?.remoteAddress || '');
}

/** Real client IP for a Socket.IO handshake. */
function socketClientIp(socket) {
  const cf = cloudflareIp(socket?.handshake?.headers);
  if (cf) return cf;
  const chain = String(socket?.handshake?.headers?.['x-forwarded-for'] || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (chain.length) {
    // Count in from the right so appended-by-proxy entries win over claimed ones.
    return normalizeIp(chain[Math.max(0, chain.length - TRUST_PROXY_HOPS)]);
  }
  return normalizeIp(socket?.handshake?.address || '');
}

module.exports = { TRUST_PROXY_HOPS, normalizeIp, httpClientIp, socketClientIp, cloudflareIp, trustCloudflareHeader };
