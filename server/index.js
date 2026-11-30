require('dotenv').config(
  process.env.DOTENV_CONFIG_PATH ? { path: process.env.DOTENV_CONFIG_PATH } : {}
);

/**
 * Mana Mingle - Secure backend: interest-based group video (max 4), WebRTC signaling, WebSockets
 */
const express = require('express');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const helmet = require('helmet');
const { validateAdSettings, createAdSettingsStore } = require('./adSettings');
const { validSignal } = require('./signalValidation');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const geoip = require('geoip-lite');
const { createClient } = require('@supabase/supabase-js');
const { registerEnhancements } = require('./enhancements');
const nvidiaAi = require('./nvidiaAi');
const { registerUniqueFeatures } = require('./uniqueFeatures');
const { createPersistence } = require('./persistence');
const { createCoinHistory } = require('./coinHistory');
const { registerPayments } = require('./payments');
const creatorSecurity = require('./creatorSecurity');
const clientIp = require('./clientIp');
const creatorEmail = require('./creatorEmail');
const creatorNotifications = require('./creatorNotifications');
const creatorSessions = require('./creatorSessions');
const { applyCreatorStatus, applyCreatorStatusBulk } = require('./creatorApproval');
const adminLiveMonitor = require('./adminLiveMonitor');
const { registerAudioChannels } = require('./audioChannels');
const { registerYoutubeLiveHandlers, stopAllForSocket, isFfmpegAvailable } = require('./youtubeLive');
const livekitRooms = require('./livekitRooms');
const { registerRaceGame } = require('./raceGame');
const { registerEconomy } = require('./economy');
const { registerAudioIdentity } = require('./audioIdentity');
const { registerLiveStreams } = require('./liveStreams');
const { createLivePersistence } = require('./livePersistence');
const { registerCreatorProfile } = require('./creatorProfile');
const { registerSocialFollow } = require('./socialFollow');
const videoPricing = require('./videoPricing');
const { registerDmChat } = require('./dmChat');
const { registerMarketEngine } = require('./marketEngine');
const { registerCreatorKyc } = require('./creatorKyc');
const { registerAgency } = require('./agency');
const { registerAgencyTenancy } = require('./agencyTenancy');
const { registerPushNotifications } = require('./pushNotifications');
const { createAudioStore } = require('./audioStore');
const { GIFTS } = require('./giftCatalog');
const { registerModeration } = require('./moderation');
const { createMatchQueue } = require('./matchQueue');
const { createMatchSafety } = require('./matchSafety');
const opaqueNav = require('./opaqueNav');
const { createInfra } = require('./infra');
const { promises: dnsPromises } = require('dns');

const APP_VERSION = (() => {
  try { return require('../package.json').version || '0.0.0'; } catch { return '0.0.0'; }
})();

// Process-level safety nets: never crash silently on stray async failures.
process.on('unhandledRejection', (reason) => {
  console.error('[PROCESS] Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[PROCESS] Uncaught exception:', err);
});

/** Normalize ADMIN_KEY from env (trim whitespace / optional quotes). Never log the value. */
function getAdminKey() {
  const raw = process.env.ADMIN_KEY;
  if (raw == null || typeof raw !== 'string') return null;
  let key = raw.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }
  return key || null;
}

// Persistence Strategy: Supabase (Cloud) or Local JSON (Node)
const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
// Use service role key to bypass RLS for server-side admin operations.
// Falls back to anon key if service role not provided.
const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
let supabase = null;

// Local DB State (Fallback). LOCAL_DB_DIR lets a test run against a scratch
// directory instead of clobbering the developer's real data.
const LOCAL_DB_PATH = path.join(process.env.LOCAL_DB_DIR || path.join(__dirname, 'data'), 'manadb.json');
let localDb = {
  creators: [],
  referral_logs: [],
  withdrawals: [],
  admin_history: [],
  trust_scores: {},
  moderation_reports: [],
  conversation_ratings: [],
  pro_users: {},
  creator_events: [],
  creator_password_resets: [],
  creator_notifications: [],
  consumed_payments: [],
  audio_identities: {},
};

function loadLocalDb() {
  try {
    if (!fs.existsSync(path.dirname(LOCAL_DB_PATH))) fs.mkdirSync(path.dirname(LOCAL_DB_PATH), { recursive: true });
    if (fs.existsSync(LOCAL_DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_DB_PATH, 'utf8'));
      localDb = {
        creators: [],
        referral_logs: [],
        withdrawals: [],
        admin_history: [],
        trust_scores: {},
        moderation_reports: [],
        conversation_ratings: [],
        pro_users: {},
        creator_events: [],
        creator_password_resets: [],
        creator_notifications: [],
        consumed_payments: [],
        audio_identities: {},
        ...parsed,
      };
      console.log('[DB] Local storage loaded.');
    }
  } catch (e) {
    console.error('[DB] Local DB load failed', e);
    // Preserve the corrupt file for forensics instead of silently starting empty.
    try {
      if (fs.existsSync(LOCAL_DB_PATH)) {
        const backupPath = LOCAL_DB_PATH.replace(/\.json$/, `.corrupt-${Date.now()}.json`);
        fs.copyFileSync(LOCAL_DB_PATH, backupPath);
        console.warn(`[DB] Corrupt local DB backed up to ${path.basename(backupPath)}. Starting with empty state.`);
      }
    } catch (backupErr) {
      console.error('[DB] Could not back up corrupt local DB', backupErr);
    }
  }
}

function saveLocalDb() {
  // Atomic write: write to a temp file, then rename over the target so a crash
  // mid-write can never leave a truncated manadb.json behind.
  try {
    const tmpPath = `${LOCAL_DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(localDb, null, 2));
    fs.renameSync(tmpPath, LOCAL_DB_PATH);
  } catch (e) { console.error('[DB] Local DB save failed', e); }
}

let supabaseHealthy = null; // null = not configured; true/false = last boot check result
if (supabaseUrl && supabaseKey && supabaseUrl.startsWith('http')) {
  supabase = createClient(supabaseUrl, supabaseKey);
  console.log('[DB] Supabase connected.');
  // Verify connection asynchronously
  supabase.from('creators').select('count', { count: 'exact', head: true })
    .then(({ error }) => {
      if (error) {
        supabaseHealthy = false;
        console.error('[DB] Supabase connection test FAILED:', error.message);
        console.warn('[DB] Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your .env / Render environment variables.');
      } else {
        supabaseHealthy = true;
        console.log('[DB] Supabase connection verified OK.');
      }
    })
    .catch(() => { supabaseHealthy = false; });
} else {
  console.warn('[DB] Supabase not configured. Using local JSON storage (data resets on restart).');
}
loadLocalDb();
const persistence = createPersistence({
  supabase,
  localDb,
  saveLocalDb,
  adminKey: getAdminKey(),
});

// CLI overrides for local preview tooling: `npm run dev -- --port=7100 --host=0.0.0.0`
const cliArgs = process.argv.slice(2);
const cliPort = (cliArgs.find((a) => a.startsWith('--port=')) || '').split('=')[1]
  || (cliArgs.includes('--port') ? cliArgs[cliArgs.indexOf('--port') + 1] : '');
const cliHost = (cliArgs.find((a) => a.startsWith('--host=')) || '').split('=')[1]
  || (cliArgs.includes('--host') ? cliArgs[cliArgs.indexOf('--host') + 1] : '');
const PORT = Number(cliPort) || process.env.PORT || 3000;
const HOST = cliHost || process.env.HOST || undefined;
const NODE_ENV = process.env.NODE_ENV || 'development';

// Validate sensitive config at startup (never log secret values)
function validateEnv() {
  const adminKey = getAdminKey();
  if (NODE_ENV === 'production') {
    if (!adminKey || adminKey.length < 16) {
      console.warn(
        '[SECURITY] In production, set a strong ADMIN_KEY (min 16 chars) in .env to enable the admin panel. ' +
        'See .env.example.'
      );
    }
  }
  // Never log ADMIN_KEY, TURN_PASSWORD, or any env value that could be secret
}
validateEnv();

function countryFromIP(ip) {
  const parsed = geoip.lookup(ip);
  return parsed?.country || null;
}

const GROUP_MAX = 4;
const PAIR_MAX = 2;

/* Search throttle. A person skipping as fast as they can manage lands well
   under this; a script does not. */
const FIND_PARTNER_WINDOW_MS = Number(process.env.FIND_PARTNER_WINDOW_MS || 10000);
const FIND_PARTNER_MAX = Number(process.env.FIND_PARTNER_MAX || 12);
/** Max WebRTC signaling messages per socket per rolling minute */
const SIGNAL_MAX_PER_MINUTE = 400;

// Runtime feature flags / settings
const settings = {
  adsEnabled: false,
  allowDevTools: false,
  maintenanceMode: false,
  safetyAiEnabled: true,
  coinsEnabled: true,
  guestRegistration: true,
  liveGoLivePolicy: 'approved', // 'approved' | 'applied'
  nutsPayoutPerUsd: 10000,
  minWithdrawalNuts: 10000,
  agencyAnnouncements: '',
  adScripts: {
    hero: '',
    sidebar: '',
    footer: '',
    chat_banner: '',
    chat_sidebar: '',
  }
};

const adSettingsStore = createAdSettingsStore(path.dirname(LOCAL_DB_PATH));
try {
  const saved = adSettingsStore.load();
  if (saved) {
    settings.adsEnabled = saved.adsEnabled === true;
    Object.assign(settings.adScripts, saved.adScripts);
  }
} catch (error) {
  console.error('[Ads] Could not load saved ads; ads remain disabled:', error.message);
}

// interestKey -> roomId (for groups: "interest_mode")
const interestToRoom = new Map();
const rooms = new Map();
const users = new Map();
// 1:1 queues: mode -> [{ socketId, userData, interest }] (memory fallback; Redis when REDIS_URL set)
const pairQueues = { text: [], video: [] };
const matchQueue = createMatchQueue();
const infra = createInfra();
// Group queues: interestKey -> [{ socketId, userData }]
const groupQueues = new Map();

// Admin & Safety State
const blockedIps = new Set();
const warnedIps = new Set();
const userBlocks = new Map(); // ip -> Set of blocked IPs (user-level block list)
const reports = [];

/**
 * Reports now DO something. See server/matchSafety.js — distinct reporters
 * inside a rolling window escalate into a suspension from being handed new
 * strangers (not from the site).
 */
const matchSafety = createMatchSafety({
  onSuspend: (ev) => {
    console.warn(`[safety] ${ev.key} suspended from matching — strike ${ev.strikes}, ${ev.reporters} reporters, until ${new Date(ev.until).toISOString()}`);
    // Kick them out of any queue immediately; otherwise the suspension only
    // starts biting on their next search.
    for (const [sid, u] of users) {
      if (identityKeyFor(u) !== ev.key) continue;
      matchQueue.removeFromQueues(sid).catch(() => {});
      io.sockets.sockets.get(sid)?.emit('match-suspended', {
        secondsLeft: Math.ceil((ev.until - Date.now()) / 1000),
        strikes: ev.strikes,
      });
    }
  },
});
setInterval(() => matchSafety.sweep(), 30 * 60 * 1000).unref?.();
const stats = { totalMessages: 0, totalConnections: 0, uniqueIps: new Set() };
const errorLogs = []; // Buffer for NVIDIA AI to analyze
function logSystemError(module, error, context = {}) {
  const log = { id: Date.now(), timestamp: new Date(), module, message: error.message || error, context };
  errorLogs.push(log);
  if (errorLogs.length > 50) errorLogs.shift();
  console.error(`[SYSTEM ERROR][${module}]`, error);
}

/**
 * Wrap a socket handler so async failures are logged and surfaced to the caller
 * as an `error` event instead of becoming unhandled rejections.
 */
function wrapSocketHandler(socket, eventName, fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (err) {
      logSystemError(`socket:${eventName}`, err, { socketId: socket.id });
      try { socket.emit('error', { message: 'Something went wrong. Please try again.' }); } catch { /* ignore */ }
    }
  };
}

/** Timing-safe string comparison for admin-key style secrets. */
function safeEqualKeys(provided, expected) {
  try {
    const a = Buffer.from(String(expected || ''), 'utf8');
    const b = Buffer.from(String(provided || ''), 'utf8');
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// --- Targeted socket delivery (no global broadcasts of privileged data) ---
const ADMIN_ROOM = 'mm-admin-sockets';

function emitToAdmins(event, payload) {
  io.to(ADMIN_ROOM).emit(event, payload);
}

/** Socket ids that actually authenticated as this creator — never match by IP. */
function creatorSocketIds(creator) {
  const ids = [];
  if (!creator) return ids;
  for (const [sid, u] of users.entries()) {
    if (creator.id && u.creatorData?.id === creator.id) { ids.push(sid); continue; }
    if (creator.referral_code && u.creatorData?.referral_code === creator.referral_code) ids.push(sid);
  }
  return ids;
}

function emitToCreator(creator, event, payload) {
  for (const sid of creatorSocketIds(creator)) io.to(sid).emit(event, payload);
}

/** Resolve a creator by referral code and emit only to that creator's sockets. */
async function emitToCreatorByReferralCode(referralCode, event, payload) {
  const code = String(referralCode || '').trim();
  if (!code) return;
  let creator = null;
  try {
    if (supabase) {
      const { data } = await supabase.from('creators').select('id, referral_code, authorized_ips').eq('referral_code', code).maybeSingle();
      creator = data;
    } else {
      const c = localDb.creators.find((x) => x.referral_code === code);
      creator = c ? { id: c.id, referral_code: c.referral_code, authorized_ips: c.authorized_ips } : null;
    }
  } catch { /* fall through to in-memory matching only */ }
  for (const [sid, u] of users.entries()) {
    if (u.creatorData?.referral_code === code) { io.to(sid).emit(event, payload); continue; }
    if (creator?.id && u.creatorData?.id === creator.id) io.to(sid).emit(event, payload);
  }
}

// --- SSRF guards for /api/validate-url ---
const validateUrlBuckets = new Map(); // ip -> { start, count }
const VALIDATE_URL_MAX_PER_MINUTE = 10;

/** Platforms that block datacenter HEAD/GET — format + host check is enough. */
const SOCIAL_PROFILE_HOSTS = [
  'instagram.com',
  'cdninstagram.com',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'twitter.com',
  'x.com',
  'snapchat.com',
  'facebook.com',
  'fb.com',
  'twitch.tv',
  'linkedin.com',
  'reddit.com',
  'threads.net',
];

function isSocialProfileHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^www\./, '');
  return SOCIAL_PROFILE_HOSTS.some((s) => h === s || h.endsWith(`.${s}`));
}

/** HTTP statuses that mean “host answered” even if the page is gated. */
function isReachableHttpStatus(status) {
  const s = Number(status) || 0;
  if (s <= 0) return false;
  if (s < 400) return true;
  // Bot walls / auth walls / method not allowed — still proves the URL exists.
  return [401, 403, 405, 429, 999].includes(s);
}

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  let v4 = ip.includes('.') ? ip : null;
  if (!v4 && ip.toLowerCase().startsWith('::ffff:')) v4 = ip.slice(7);
  if (v4) {
    const parts = v4.split('.').map((p) => parseInt(p, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;                 // 0/8, 10/8, loopback
    if (a === 169 && b === 254) return true;                           // link-local
    if (a === 172 && b >= 16 && b <= 31) return true;                  // 172.16/12
    if (a === 192 && b === 168) return true;                           // 192.168/16
    if (a === 100 && b >= 64 && b <= 127) return true;                 // CGNAT 100.64/10
    return false;
  }
  // IPv6
  const first = parseInt(ip.split(':')[0] || '0', 16);
  if (Number.isNaN(first)) return true;
  if (ip === '::1' || ip === '::') return true;                        // loopback / unspecified
  if ((first & 0xffc0) === 0xfe80) return true;                        // fe80::/10 link-local
  if ((first & 0xfe00) === 0xfc00) return true;                        // fc00::/7 unique-local
  return false;
}

async function resolvesToPrivateIp(hostname) {
  const lower = String(hostname || '').toLowerCase();
  if (!lower || lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local') || lower.endsWith('.internal')) return true;
  try {
    const addrs = await dnsPromises.lookup(lower, { all: true, verbatim: true });
    if (!addrs.length) return true;
    return addrs.some((a) => isPrivateOrReservedIp(a.address));
  } catch {
    return true; // unresolvable hosts are treated as unsafe
  }
}

/**
 * Server-authoritative coin price table for `spend-coins` / `/api/user/spend`.
 * number    -> always charge this price (client-declared amount ignored)
 * [numbers] -> client amount must be one of these fixed prices
 * Any reason not listed here is rejected (no free-form spends => no minting).
 * Mirrors the emits in client/src (GroupVideoRoom.jsx, VideoChat.jsx).
 */
const SPEND_PRICES = {
  'screenshare': 50,
  'Premium Video Filter (60s)': 15,
  '3d-emoji': 5,
  'media-share': [10, 15],
  'room-boost': 25,
};
const SPEND_MAX_AMOUNT = 10000; // absolute sanity cap, even for table-priced spends

const ipActivity = new Map(); // ip -> { firstSeen, lastSeen, persisted }
const coinUsers = new Map(); // ip -> { coins, last_claim, streak, ... }
const referralInFlight = new Set(); // `${creatorId}:${ip}` while a referral payout is being written
const activityPaceByIp = new Map(); // ip -> last accepted accumulate-activity heartbeat (ms)
/** Assigned after registerEconomy — used by claim/spend/admin routes via late binding. */
let economy = null;

async function getCoinUser(ip) {
  if (coinUsers.has(ip)) return coinUsers.get(ip);
  if (supabase) {
    const { data } = await supabase.from('user_coins').select('*').eq('ip', ip).single();
    if (data) {
      coinUsers.set(ip, data);
      return data;
    }
  }
  // Newcomer: Initial 3-min hurdle for registration
  const newcomer = {
    ip,
    coins: 0,
    last_claim: 0,
    streak: 1,
    last_claim_date: null,
    active_seconds: 0, // Reset when hitting 3600 (1 hour)
    total_active_seconds: 0,
    registered: false
  };
  coinUsers.set(ip, newcomer);
  return newcomer;
}

async function persistCoinUser(ip) {
  const u = coinUsers.get(ip);
  if (!u) return;
  const activity = ipActivity.get(ip);
  if (u.registered) return;

  // 3-minute threshold for initial registry (180 seconds)
  if (activity && (Date.now() - activity.firstSeen > 180000)) {
    await updateCoinUser(ip, { registered: true });
    if (activity) activity.persisted = true;

    let balance = Math.max(0, Number(coinUsers.get(ip)?.coins) || 0);
    if (typeof economy !== 'undefined' && economy?.credit) {
      const res = await economy.credit(ip, 40, 'Initial Registration (3m)', { registration: true });
      balance = res.ok ? res.balance : balance + 40;
    } else {
      balance += 40;
      await updateCoinUser(ip, { coins: balance });
    }

    if (supabase) {
      await supabase.from('activity_logs').insert({ ip, action: 'registered_ip', amount: 40, details: 'Identity Verified (3m Cycle)' });
    } else {
      saveLocalDb();
    }

    const fresh = coinUsers.get(ip);
    for (const [sid, user] of users.entries()) {
      if (user.ip === ip) {
        io.to(sid).emit('coins-updated', {
          coins: fresh?.coins ?? balance,
          reason: 'Initial Registration (3m)',
          registered: true,
          activeSeconds: fresh?.active_seconds || 0,
        });
      }
    }
    console.log(`[DB] Registered IP ${ip} - 40 Coins Synthesized.`);
  }
}

async function updateCoinUser(ip, updates) {
  const u = await getCoinUser(ip);
  Object.assign(u, updates);
  coinUsers.set(ip, u);

  // Always use upsert for spent coins/activity to ensure persistence
  const activity = ipActivity.get(ip);
  if (activity?.persisted || u.registered) {
    if (supabase) {
      // USE UPSERT instead of UPDATE to ensure records are created if missing
      await supabase.from('user_coins').upsert(u);
    } else {
      saveLocalDb();
    }
  }
}

const statsHistory = []; // { timestamp, users, rooms }
const statsInterval = setInterval(() => {
  statsHistory.push({
    timestamp: Date.now(),
    users: users.size,
    rooms: rooms.size,
  });
  if (statsHistory.length > 60) statsHistory.shift(); // Keep last hour
}, 60000);

function generateId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function sanitize(str, max = 50) {
  if (typeof str !== 'string') return '';
  return str.trim().slice(0, max).replace(/[<>]/g, '');
}

/**
 * The key everything about blocking and safety hangs off.
 *
 * Device handle first, IP only as a fallback: an IP both over-identifies
 * (thousands of people share one carrier address) and under-identifies (it
 * changes on its own), so keying suspensions on it punishes bystanders and
 * expires for the person it was meant for.
 */
function identityKeyFor(user) {
  if (!user) return '';
  if (user.deviceHandle) return `d:${user.deviceHandle}`;
  return user.ip ? `ip:${user.ip}` : '';
}

/**
 * "I never want to see this person again", stored both ways round so the search
 * can answer it from either side without scanning.
 */
function addPersonalBlock(blockerKey, targetKey) {
  if (!blockerKey || !targetKey || blockerKey === targetKey) return;
  if (!userBlocks.has(blockerKey)) userBlocks.set(blockerKey, new Set());
  const set = userBlocks.get(blockerKey);
  set.add(targetKey);
  // Bounded: an unbounded per-user block list is a memory leak someone can
  // drive on purpose. Oldest entries fall off first.
  if (set.size > 500) {
    const drop = set.size - 500;
    let i = 0;
    for (const k of set) { set.delete(k); i += 1; if (i >= drop) break; }
  }
}

function isAnonVideoMode(mode) {
  return mode === 'video' || mode === 'group_video';
}

/**
 * The public face of a stranger in anonymous video.
 *
 * Country is included deliberately: it is coarse enough not to identify anyone
 * (it is a whole country, and it is already what the flag on each chat bubble
 * shows) and it is what lets the room say "connected to a stranger from India".
 * Nickname, user id and creator status stay hidden — those are identity.
 */
function publicAnonPeer(socketId, country = '') {
  return {
    socketId,
    nickname: 'Anonymous',
    country: country || '',
    isCreator: false,
  };
}

/** Anonymous by default; verified creators may show a badge (and a handle if they reveal). */
function publicVideoPeer(socketId, userData) {
  const peer = publicAnonPeer(socketId, userData?.country);
  if (userData?.isCreator) {
    peer.isCreator = true;
    peer.creatorBadge = true;
    if (userData.revealCreator) {
      peer.creatorHandle = sanitize(String(userData.creatorData?.handle_name || userData.nickname || 'Creator'), 30);
    }
  }
  return peer;
}

function mapRoomPeersPublic(room, selfSocketId) {
  return room.participants
    .filter((p) => p.socketId !== selfSocketId)
    .map((p) => {
      if (isAnonVideoMode(room.mode)) {
        const pu = users.get(p.socketId);
        return {
          ...publicVideoPeer(p.socketId, pu),
          interests: pu?.interests || [],
        };
      }
      const u = users.get(p.socketId);
      return {
        socketId: p.socketId,
        userId: u?.id,
        nickname: p.nickname,
        country: u?.country,
        isCreator: !!u?.isCreator,
      };
    });
}

function getClientIp(req) {
  return clientIp.httpClientIp(req);
}

const MIN_CREATOR_WITHDRAWAL_COINS = 2000;

// A creator still carrying only the old access code needs to know to log in
// again rather than seeing a bare "Unauthorized".
const SECURE_LOGIN_REQUIRED = {
  legacy_refused: 'Please log in with your handle and password again — your access code alone can no longer approve payouts.',
};

/**
 * Resolve creator by secure session token (preferred).
 * Legacy: referral_code via X-Creator-Referral only (not X-Creator-Token).
 * IP auth is soft-disabled for privileged actions — session required for approved ops.
 */
async function getApprovedCreatorForRequest(req, { requireSession = false } = {}) {
  const ip = getClientIp(req);
  const sessionTok = creatorSessions.extractSessionToken(req);

  if (sessionTok && sessionTok.startsWith(creatorSessions.SESSION_PREFIX)) {
    const resolved = await creatorSessions.resolveSessionCreator({
      supabase,
      localDb,
      saveLocalDb,
      token: sessionTok,
      requireApproved: true,
    });
    if (resolved?.creator) return { creator: resolved.creator, ip, via: 'session', session: resolved.session };
  }

  // Legacy referral header only (not the primary token header). Refused where
  // the caller can move money or change payout details: the code is long-lived,
  // cannot be rotated or revoked, and is shared as a referral link. Reported
  // distinctly so the route can tell the user to log in again.
  if (requireSession) {
    const attempted = String(req.headers['x-creator-referral'] || '').trim();
    return { creator: null, ip, via: attempted ? 'legacy_refused' : null };
  }

  const legacyRef = String(req.headers['x-creator-referral'] || '').trim();
  if (legacyRef && !legacyRef.startsWith(creatorSessions.SESSION_PREFIX)) {
    let c = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('*').eq('referral_code', legacyRef).maybeSingle();
      c = data;
    } else {
      c = localDb.creators.find((x) => x.referral_code === legacyRef);
    }
    if (c && c.status === 'approved') return { creator: c, ip, via: 'legacy_referral' };
  }

  return { creator: null, ip, via: null };
}

/** Resolve creator by session (any status) for notifications / status checks. */
async function getCreatorForRequest(req) {
  const ip = getClientIp(req);
  const sessionTok = creatorSessions.extractSessionToken(req);

  if (sessionTok && sessionTok.startsWith(creatorSessions.SESSION_PREFIX)) {
    const resolved = await creatorSessions.resolveSessionCreator({
      supabase,
      localDb,
      saveLocalDb,
      token: sessionTok,
      requireApproved: false,
    });
    if (resolved?.creator) return { creator: resolved.creator, ip, via: 'session', session: resolved.session };
  }

  const legacyRef = String(req.headers['x-creator-referral'] || '').trim();
  if (legacyRef && !legacyRef.startsWith(creatorSessions.SESSION_PREFIX)) {
    let c = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('*').eq('referral_code', legacyRef).maybeSingle();
      c = data;
    } else {
      c = localDb.creators.find((x) => x.referral_code === legacyRef);
    }
    if (c) return { creator: c, ip, via: 'legacy_referral' };
  }

  return { creator: null, ip, via: null };
}

const notifyCtx = () => ({
  supabase,
  localDb,
  saveLocalDb,
  io,
  emitToCreator: (referralCode, event, payload) => {
    emitToCreatorByReferralCode(referralCode, event, payload).catch((e) => console.error('[NOTIFY] targeted emit failed', e.message));
  },
});

async function notifyCreatorAction(creator, payload) {
  if (!creator?.id) return;
  await creatorNotifications.pushCreatorNotification(notifyCtx(), {
    creatorId: creator.id,
    referralCode: creator.referral_code,
    ...payload,
  });
}

async function resolveCreatorIdentity(userData, data, ip) {
  if (!userData) return;
  const token = String(data?.creatorToken || data?.creatorSession || data?.referralCode || '').trim();
  if (token) {
    let creator = null;
    if (token.startsWith(creatorSessions.SESSION_PREFIX)) {
      const resolved = await creatorSessions.resolveSessionCreator({
        supabase,
        localDb,
        saveLocalDb,
        token,
        requireApproved: true,
      });
      creator = resolved?.creator || null;
    } else if (supabase) {
      const { data: row } = await supabase.from('creators').select('*').eq('referral_code', token).eq('status', 'approved').maybeSingle();
      creator = row;
    } else {
      creator = localDb.creators.find((c) => c.referral_code === token && c.status === 'approved');
    }
    if (creator) {
      userData.isCreator = true;
      userData.nickname = creator.handle_name;
      userData.creatorData = creator;
      await linkCreatorIpIfNeeded(creator, ip);
    }
  }
  if (userData.isCreator) {
    if (userData.creatorData?.handle_name) {
      userData.nickname = userData.creatorData.handle_name;
    } else if (userData.nickname && userData.nickname !== 'Anonymous') {
      let creator = null;
      if (supabase) {
        const { data: row } = await supabase.from('creators').select('*').ilike('handle_name', userData.nickname).eq('status', 'approved').maybeSingle();
        creator = row;
      } else {
        creator = localDb.creators.find((c) => c.handle_name.toLowerCase() === userData.nickname.toLowerCase() && c.status === 'approved');
      }
      if (creator) {
        userData.creatorData = creator;
        userData.nickname = creator.handle_name;
      }
    }
  }
}

function buildCreatorIntroMessage(roomId, creatorSocketId, creatorUser) {
  const handle = creatorUser.creatorData?.handle_name || creatorUser.nickname || 'Creator';
  return {
    id: generateId('msg'),
    roomId,
    socketId: creatorSocketId,
    nickname: handle,
    text: `Verified creator @${handle} connected. View their profile to follow and get updates.`,
    ts: Date.now(),
    isCreator: true,
    isIntro: true,
    creatorHandle: handle,
    profilePath: opaqueNav.profilePath(creatorUser.creatorData?.creator_code || ''),
  };
}

function pushRoomChatMessage(room, entry) {
  room.messages = room.messages || [];
  room.messages.push(entry);
  if (room.messages.length > MESSAGE_HISTORY) room.messages = room.messages.slice(-MESSAGE_HISTORY);
  io.to(room.id).emit('chat-message', { roomId: room.id, ...entry });
}

async function linkCreatorIpIfNeeded(creator, ip) {
  if (!creator || !ip) return;
  if (!Array.isArray(creator.authorized_ips)) creator.authorized_ips = [];
  if (creator.authorized_ips.includes(ip)) return;
  creator.authorized_ips.push(ip);
  if (supabase) {
    await supabase.from('creators').update({ authorized_ips: creator.authorized_ips }).eq('id', creator.id);
  } else {
    saveLocalDb();
  }
}

function interestKey(interest, mode) {
  return `${interest}_${mode}`;
}

/** Normalize interest tags from primary + optional list (excludes "general"). */
function parseInterests(data, primaryInterest, sanitizeFn) {
  const set = new Set();
  const add = (v) => {
    const s = sanitizeFn(String(v || '').toLowerCase(), 30);
    if (s && s !== 'general') set.add(s);
  };
  add(primaryInterest);
  if (Array.isArray(data?.interests)) data.interests.forEach(add);
  return [...set];
}

/** Intersection of two normalized interest lists. */
function computeSharedInterests(listA, listB, primaryInterest) {
  const b = new Set(listB || []);
  const shared = (listA || []).filter((x) => b.has(x));
  const primary = sanitize(String(primaryInterest || '').toLowerCase(), 30);
  if (primary && primary !== 'general' && (listA || []).includes(primary) && b.has(primary) && !shared.includes(primary)) {
    shared.unshift(primary);
  }
  return shared.slice(0, 6);
}

function getRoomByInterestKey(key, returnEvenIfFull = false) {
  const roomId = interestToRoom.get(key);
  if (!roomId) return null;
  const room = rooms.get(roomId);
  if (!room) {
    interestToRoom.delete(key);
    return null;
  }
  if (room.isPrivate) return null;
  if (!returnEvenIfFull && room.users.size >= room.maxSize) {
    return null;
  }
  return room;
}

function getAnyRoomByMode(mode) {
  // FILL STRATEGY: Prioritize rooms with 3/4 members, then 2/4, then 1/4.
  const eligible = Array.from(rooms.values()).filter(r => r.mode === mode && !r.isPrivate && r.users.size < r.maxSize);
  eligible.sort((a, b) => b.users.size - a.users.size);
  return eligible[0] || null;
}

const MESSAGE_HISTORY = 50;

function createRoom(interest, mode, socketId, userData, maxSize = GROUP_MAX, extras = {}) {
  const roomId = generateId('room');
  const key = interestKey(interest, mode);
  const u = users.get(socketId);
  const room = {
    id: roomId,
    interest,
    mode,
    interestKey: mode === 'group_text' || mode === 'group_video' ? key : null,
    maxSize,
    users: new Set([socketId]),
    participants: [{ socketId, userId: userData.id, nickname: userData.nickname, country: userData.country, isCreator: !!u?.isCreator }],
    messages: [],
    createdAt: Date.now(),
    hostId: socketId,
    isPrivate: !!extras.isPrivate,
    entryFee: videoPricing.assertEntryFee(extras.entryFee),
    branded: !!extras.branded,
    roomTitle: extras.roomTitle || null,
    creatorHost: extras.creatorHost || null,
  };
  rooms.set(roomId, room);
  if (room.interestKey && !room.isPrivate) interestToRoom.set(key, roomId);
  return room;
}

function addUserToRoom(room, socketId, userData) {
  if (room.users.size >= room.maxSize) return false;
  const u = users.get(socketId);
  room.users.add(socketId);
  room.participants.push({ socketId, userId: userData.id, nickname: userData.nickname, country: userData.country, isCreator: !!u?.isCreator });
  return true;
}

function terminateUserSession(socketId, message, io, { blockIp = false } = {}) {
  const userData = users.get(socketId);
  if (!userData) return { ok: false, error: 'User not found' };

  const ip = userData.ip;
  const msg = message || 'Your session was terminated by a moderator for violating community guidelines.';

  for (const roomId of [...(userData.rooms || [])]) {
    removeUserFromRoom(socketId, roomId, io);
    io.sockets.sockets.get(socketId)?.leave(roomId);
    userData.rooms.delete(roomId);
  }

  void matchQueue.removeFromQueues(socketId);
  for (const [key, q] of groupQueues.entries()) {
    groupQueues.set(key, q.filter((e) => e.socketId !== socketId));
  }

  adminLiveMonitor.clearMonitorPanel(socketId);
  io.to(socketId).emit('session-terminated-by-admin', { message: msg });

  if (blockIp && ip) blockedIps.add(ip);

  setTimeout(() => {
    io.sockets.sockets.get(socketId)?.disconnect(true);
  }, 2000);

  return { ok: true, ip };
}

function removeUserFromRoom(socketId, roomId, io) {
  const room = rooms.get(roomId);
  if (!room) return;
  room.users.delete(socketId);
  room.participants = room.participants.filter((p) => p.socketId !== socketId);
  const userData = users.get(socketId);
  if (room.users.size > 0) {
    io.to(roomId).emit('user-left', {
      socketId,
      userId: socketId,
      nickname: isAnonVideoMode(room.mode) ? 'Anonymous' : (userData?.nickname || 'Anonymous'),
      roomId,
      participantCount: room.users.size,
    });

    // Check if anyone is waiting in the queue for this group
    if (room.interestKey) {
      const q = groupQueues.get(room.interestKey) || [];
      if (q.length > 0) {
        // Pop next available valid user
        while (q.length > 0) {
          const nextUser = q.shift();
          const nextSocket = io.sockets.sockets.get(nextUser.socketId);
          if (nextSocket && users.has(nextUser.socketId)) {
            // Let them join
            const actuallyAdded = addUserToRoom(room, nextUser.socketId, nextUser.userData);
            if (actuallyAdded) {
              nextUser.userData.rooms.add(room.id);
              nextSocket.join(room.id);
              // Send them joined events
              const peers = mapRoomPeersPublic(room, nextUser.socketId);
              nextSocket.emit('group-joined', {
                roomId: room.id,
                mode: room.mode,
                interest: room.interest,
                participantCount: room.users.size,
                country: nextUser.userData.country,
                sfu: livekitRooms.isConfigured() && room.mode === 'group_video' && !room.sfuFallback
                  ? { enabled: true, provider: 'livekit', url: livekitRooms.publicUrl() }
                  : { enabled: false },
              });
              nextSocket.emit('existing-peers', { roomId: room.id, peers, total: peers.length });
              nextSocket.emit('chat-history', { roomId: room.id, messages: (room.messages || []).slice(-MESSAGE_HISTORY) });
              nextSocket.to(room.id).emit('user-joined', {
                roomId: room.id,
                socketId: nextUser.socketId,
                userId: isAnonVideoMode(room.mode) ? undefined : nextUser.userData.id,
                nickname: isAnonVideoMode(room.mode) ? 'Anonymous' : nextUser.userData.nickname,
                country: nextUser.userData.country,
                interests: nextUser.userData.interests || [],
                isCreator: isAnonVideoMode(room.mode) ? false : !!nextUser.userData.isCreator,
                participantCount: room.users.size,
              });
              break;
            }
          }
        }
      }
    }
  } else {
    rooms.delete(roomId);
    if (room.interestKey) interestToRoom.delete(room.interestKey);
  }
}

// Regional cache for O(1) broadcast
let regionalCache = { in: 0, us: 0, eu: 0, ot: 0 };
let lastRegionFullScan = 0;

function emitOnlineCount() {
  const now = Date.now();
  // Only do expensive full scan every 60 seconds
  if (now - lastRegionFullScan > 60000) {
    const regions = { in: 0, us: 0, eu: 0, ot: 0 };
    const EU_CODES = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB'];
    users.forEach(u => {
      const c = u.country;
      if (c === 'IN') regions.in++;
      else if (c === 'US') regions.us++;
      else if (EU_CODES.includes(c)) regions.eu++;
      else regions.ot++;
    });
    regionalCache = regions;
    lastRegionFullScan = now;
  }

  io.emit('online_count', {
    count: users.size,
    regions: regionalCache,
    timestamp: now
  });
}

// Express app
const app = express();
app.set('trust proxy', clientIp.TRUST_PROXY_HOPS);

// CSP was previously off entirely. The directives below are derived from what
// the client actually loads, so an injected <script src> pointing at an
// attacker's host is refused even though index.html still needs
// 'unsafe-inline' for its bootstrap script and Tailwind's inline styles.
// connect-src stays broad because the LiveKit and Supabase hosts are
// per-deployment env values, not fixed origins.
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'", "'unsafe-inline'", 'blob:', 'https://challenges.cloudflare.com', 'https://checkout.razorpay.com', 'https://pagead2.googlesyndication.com', 'https://*.googlesyndication.com', 'https://*.doubleclick.net', 'https://fundingchoicesmessages.google.com', 'https://www.googletagservices.com', 'https://www.google.com'],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'media-src': ["'self'", 'data:', 'blob:'],
      'worker-src': ["'self'", 'blob:'],
      'connect-src': ["'self'", 'https:', 'wss:', 'blob:', 'data:'],
      'frame-src': ["'self'", 'https://challenges.cloudflare.com', 'https://api.razorpay.com', 'https://*.googlesyndication.com', 'https://*.doubleclick.net', 'https://www.google.com', 'https://fundingchoicesmessages.google.com'],
      // Nothing here is meant to be embedded or to load plugins, and a
      // stray <base> tag would repoint every relative asset URL.
      'frame-ancestors': ["'none'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// One origin allowlist for BOTH HTTP CORS and Socket.IO CORS. Keeping these in
// sync matters: a domain allowed over HTTP but not for sockets shows up to
// users as an endless "connecting…" state.
// localhost is deliberately absent in production: paired with credentials:true
// it would let any page a user runs locally make authenticated calls against
// live accounts. Point FRONTEND_ORIGIN at a staging host instead when needed.
const ALLOWED_ORIGINS = NODE_ENV === 'production'
  ? [
    'https://helloooo.site',
    'https://www.helloooo.site',
    'https://manamingle.site',
    'https://www.manamingle.site',
    process.env.FRONTEND_ORIGIN,
  ].filter(Boolean)
  : true;

app.use(cors({
  origin: ALLOWED_ORIGINS,
  credentials: true,
}));

app.use(express.json({ limit: '2mb' }));

// Clearer response when body exceeds limit (e.g. huge avatar data-URL)
app.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      error: 'Upload too large. Use a smaller avatar photo (under ~500KB after compression).',
    });
  }
  return next(err);
});

app.use(rateLimit({
  windowMs: 60 * 1000,
  // Production stays at 120/min. Playwright drives many landing pages from one
  // IP and would otherwise 429 /api/nav/grant mid-suite, leaving users on
  // the landing page after a silent failed join.
  max: NODE_ENV === 'test' ? 10000 : 120,
  message: { error: 'Too many requests' },
  standardHeaders: true,
}));

const creatorRegisterLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: { error: 'Too many creator applications. Try again later.' },
  standardHeaders: true,
});

const creatorLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
  standardHeaders: true,
});

// AI endpoints proxy to a paid external provider; the generic 120/min limit is
// too loose for calls that cost money per request. Cap them tightly per IP.
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  message: { error: 'AI is busy. Please slow down and try again shortly.' },
  standardHeaders: true,
});
app.use('/api/ai', aiLimiter);

app.get('/ads.txt', (req, res) => {
  const clients = [...new Set(Object.values(settings.adScripts).filter((v) => v?.provider === 'adsense').map((v) => v.client))];
  res.type('text/plain').send(clients.map((client) => `google.com, ${client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`).join('\n') + '\n');
});

// Public settings (for client feature flags like ads, dev tools, ad HTML slots)
app.get('/api/settings', (req, res) => {
  res.json({
    adsEnabled: settings.adsEnabled,
    allowDevTools: settings.allowDevTools,
    adScripts: { ...settings.adScripts },
  });
});

// 3-Minute Activity Reward (40 Coins) — locked ledger path
app.post('/api/coins/activity-reward', async (req, res) => {
  const ip = getClientIp(req);
  const now = Date.now();
  const MIN_INTERVAL = 180000;

  try {
    if (!economy?.runLocked || !economy?.applyCredit) {
      return res.status(503).json({ error: 'Economy unavailable' });
    }
    const activity = ipActivity.get(ip);
    if (!activity) return res.status(403).json({ error: 'Uplink not recognized' });

    const result = await economy.runLocked(ip, async () => {
      const cUser = await getCoinUser(ip);
      const lastClaim = Number(cUser.last_reward_claimed) || 0;
      const timeSinceLast = now - (lastClaim || activity.firstSeen);
      if (timeSinceLast < MIN_INTERVAL) {
        return { ok: false, status: 429, error: 'Sync cycle incomplete. Wait for uplink.' };
      }
      await updateCoinUser(ip, {
        last_reward_claimed: now,
        registered: true,
      });
      const credited = await economy.applyCredit(ip, 40, 'activity_reward_3m');
      if (!credited.ok) return { ok: false, status: 400, error: credited.error || 'Credit failed' };
      if (supabase) {
        supabase.from('activity_logs').insert({ ip, action: 'claimed_3m_bonus', amount: 40 }).then(() => {}).catch(() => {});
      }
      return { ok: true, balance: credited.balance };
    });

    if (!result.ok) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    res.json({ success: true, balance: result.balance, message: 'Activity recognized. 40 Coins synthesized.' });
  } catch (e) {
    res.status(500).json({ error: 'Economy link failure' });
  }
});

// TURN credentials — see also consolidated handler below (line ~1391)
// Primary Admin Hub consolidated further down at line 1068

app.post('/api/admin/coins/update', requireAdmin, async (req, res) => {
  const { ip, amount, set, reason } = req.body || {};
  const rawIp = String(ip || '').trim().slice(0, 64);
  if (!rawIp) return res.status(400).json({ error: 'IP required' });

  const amt = Math.floor(Number(amount));
  if (!Number.isFinite(amt)) return res.status(400).json({ error: 'amount required' });
  const MAX = 100000;
  if (Math.abs(amt) > MAX) return res.status(400).json({ error: `Amount capped at ±${MAX}` });

  try {
    if (!economy?.credit || !economy?.debit || !economy?.setBalance) {
      return res.status(503).json({ error: 'Economy unavailable' });
    }
    const note = sanitize(String(reason || 'Admin Adjustment'), 80);
    let result;
    if (set) {
      if (amt < 0) return res.status(400).json({ error: 'Set balance cannot be negative' });
      result = await economy.setBalance(rawIp, amt, note, { admin: true });
    } else if (amt === 0) {
      return res.status(400).json({ error: 'non-zero amount required' });
    } else if (amt > 0) {
      result = await economy.credit(rawIp, amt, note, { admin: true });
    } else {
      result = await economy.debit(rawIp, Math.abs(amt), note, { admin: true });
    }
    if (!result?.ok) {
      return res.status(400).json({ error: result?.error || 'Update failed' });
    }
    if (typeof moderation !== 'undefined' && moderation?.audit) {
      moderation.audit('admin_coin_adjust', { ip: rawIp, amount: amt, set: !!set, reason: note });
    }
    res.json({ success: true, newBalance: result.balance });
  } catch (e) {
    res.status(500).json({ error: 'Update failed' });
  }
});

app.post('/api/admin/end-room', requireAdmin, async (req, res) => {
  const { roomId, message } = req.body || {};
  if (!roomId) return res.status(400).json({ error: 'Room ID required' });
  const room = rooms.get(roomId);
  if (room) {
    const msg = message || 'This session was terminated by administrative protocol.';
    io.to(roomId).emit('room-ended-by-admin', { message: msg });
    [...room.users].forEach((sid) => {
      adminLiveMonitor.clearMonitorPanel(sid);
      io.sockets.sockets.get(sid)?.leave(roomId);
    });
    rooms.delete(roomId);
    if (room.interestKey) interestToRoom.delete(room.interestKey);
    res.json({ success: true });
  } else {
    res.status(404).json({ error: 'Room not found' });
  }
});

app.get('/api/admin/live-panels', requireAdmin, (req, res) => {
  res.json(adminLiveMonitor.buildLivePanelsSnapshot(users, rooms));
});

/**
 * Who the report ladder has acted on. This is the queue a moderator should
 * actually work: everyone currently suspended, plus anyone past the review
 * threshold whose suspension has since lapsed.
 */
app.get('/api/admin/match-safety', requireAdmin, (req, res) => {
  const entries = matchSafety.reviewQueue(100).map((e) => {
    // Map the key back to whoever is online under it, so a moderator can watch
    // the actual stream rather than reading a hash.
    const online = [];
    for (const [sid, u] of users) {
      if (identityKeyFor(u) === e.key) online.push({ socketId: sid, country: u.country, nickname: u.nickname });
    }
    return { ...e, online };
  });
  res.json({
    entries,
    tracked: matchSafety.size(),
    strikeThreshold: matchSafety.STRIKE_THRESHOLD,
    windowMs: matchSafety.REPORT_WINDOW_MS,
  });
});

/** Moderator override — lifts a suspension and wipes the strike history. */
app.post('/api/admin/match-safety/clear', requireAdmin, (req, res) => {
  const key = String(req.body?.key || '');
  if (!key) return res.status(400).json({ error: 'key required' });
  const removed = matchSafety.clear(key);
  for (const [sid, u] of users) {
    if (identityKeyFor(u) === key) io.to(sid).emit('match-suspension-lifted', {});
  }
  res.json({ ok: true, removed });
});

app.post('/api/admin/warn-user', requireAdmin, (req, res) => {
  const { socketId, message } = req.body || {};
  if (!socketId) return res.status(400).json({ error: 'socketId required' });
  const user = users.get(socketId);
  if (!user) return res.status(404).json({ error: 'User not online' });
  if (user.ip) warnedIps.add(user.ip);
  io.to(socketId).emit('content-flagged', {
    message: message || '⚠️ WARNING: Your behavior has been flagged by a moderator. Please follow community rules.',
  });
  res.json({ success: true, ip: user.ip });
});

app.post('/api/admin/terminate-user', requireAdmin, (req, res) => {
  const { socketId, message, blockIp } = req.body || {};
  if (!socketId) return res.status(400).json({ error: 'socketId required' });
  const result = terminateUserSession(socketId, message, io, { blockIp: !!blockIp });
  if (!result.ok) return res.status(404).json({ error: result.error });
  res.json({ success: true, ip: result.ip });
});

// Debug: Supabase connection status (safe - no secrets exposed)
app.get('/api/debug/status', async (req, res) => {
  // Operational detail (storage backend, unique-IP counts) is admin-only in
  // production; /health stays public for the platform health check.
  if (NODE_ENV === 'production' && !isAdminRequest(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const result = {
    supabase_client_initialized: !!supabase,
    storage_mode: supabase ? 'supabase' : 'local_json',
    env: process.env.NODE_ENV || 'unknown',
    uptime_seconds: Math.floor(process.uptime()),
    unique_ips: stats.uniqueIps.size
  };
  res.json(result);
});

// --- CREATOR MATRIX HUB (High Priority) ---
// Background URL validator (avoids CORS and opening new tabs)
app.post('/api/validate-url', async (req, res) => {
  let { url } = req.body || {};
  if (!url) return res.status(400).json({ valid: false, error: 'No URL provided' });

  // Per-IP rate limit: this endpoint is an SSRF/probing primitive without it.
  const clientIp = getClientIp(req);
  const now = Date.now();
  let bucket = validateUrlBuckets.get(clientIp);
  if (!bucket || now - bucket.start > 60000) {
    bucket = { start: now, count: 0 };
    validateUrlBuckets.set(clientIp, bucket);
  }
  bucket.count += 1;
  if (validateUrlBuckets.size > 5000) validateUrlBuckets.clear(); // bound memory
  if (bucket.count > VALIDATE_URL_MAX_PER_MINUTE) {
    return res.status(429).json({ valid: false, error: 'Too many validation requests' });
  }

  let parsed;
  try {
    const raw = String(url).trim();
    parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
  } catch {
    return res.json({ valid: false, error: 'Invalid URL format' });
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return res.json({ valid: false, error: 'Only http(s) URLs are allowed' });
  }
  if (await resolvesToPrivateIp(parsed.hostname)) {
    return res.json({ valid: false, error: 'URL host is not allowed' });
  }

  // Instagram / TikTok / YouTube / X block most server IPs — accept well-formed social URLs.
  if (isSocialProfileHost(parsed.hostname)) {
    return res.json({
      valid: true,
      status: 200,
      mode: 'social_format',
      normalized: parsed.href,
      note: 'Social profile URL accepted (platforms block server probes).',
    });
  }

  const doFetch = async (method) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      return await fetch(parsed.href, {
        method,
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
      });
    } finally {
      clearTimeout(timeout);
    }
  };

  try {
    let response;
    try {
      response = await doFetch('HEAD');
      // Some CDNs reject HEAD with 405 — fall through to GET.
      if (response.status === 405 || response.status === 501) {
        response = await doFetch('GET');
      }
    } catch {
      try {
        response = await doFetch('GET');
      } catch {
        return res.json({ valid: false, error: 'Unreachable' });
      }
    }
    if (response.url) {
      let finalUrl;
      try {
        finalUrl = new URL(response.url);
      } catch {
        return res.json({ valid: false, error: 'Invalid redirect target' });
      }
      if (!['http:', 'https:'].includes(finalUrl.protocol) || await resolvesToPrivateIp(finalUrl.hostname)) {
        return res.json({ valid: false, error: 'Redirect target is not allowed' });
      }
      // Redirect landed on a social host (e.g. bit.ly → instagram) — accept.
      if (isSocialProfileHost(finalUrl.hostname)) {
        return res.json({
          valid: true,
          status: response.status,
          mode: 'social_redirect',
          normalized: finalUrl.href,
        });
      }
    }
    const reachable = isReachableHttpStatus(response.status);
    res.json({
      valid: reachable,
      status: response.status,
      mode: 'live',
      error: reachable ? undefined : `HTTP ${response.status}`,
    });
  } catch (e) {
    res.json({ valid: false, error: 'Unreachable' });
  }
});

app.post('/api/creators/register', creatorRegisterLimiter, async (req, res) => {
  const { handle, platform, link, email, password, agencyInvite } = req.body || {};
  const ip = getClientIp(req);

  const rate = creatorSecurity.checkRegisterRate(ip);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Too many applications from this network. Retry in ${rate.retryAfterSec}s.` });
  }

  // Validated up front so a bad code fails before we create a creator row.
  // The code is only consumed once the insert has actually succeeded.
  let inviteCheck = null;
  if (agencyInvite) {
    inviteCheck = agencyRef.current?.checkInvite?.(agencyInvite);
    if (!inviteCheck?.ok) {
      return res.status(400).json({ error: inviteCheck?.error || 'Invalid agency invite code' });
    }
  }

  const handleCheck = creatorSecurity.validateHandle(handle);
  if (!handleCheck.ok) return res.status(400).json({ error: handleCheck.error });

  const platformCheck = creatorSecurity.validatePlatform(platform);
  if (!platformCheck.ok) return res.status(400).json({ error: platformCheck.error });

  const linkCheck = creatorSecurity.validateProfileLink(link, handleCheck.handle);
  if (!linkCheck.ok) return res.status(400).json({ error: linkCheck.error });

  const emailCheck = creatorSecurity.validateEmail(email, { required: true });
  if (!emailCheck.ok) return res.status(400).json({ error: emailCheck.error });

  const passCheck = creatorSecurity.validatePassword(password);
  if (!passCheck.ok) return res.status(400).json({ error: passCheck.error });

  const password_hash = await creatorSecurity.hashPassword(passCheck.password);

  const pin = Math.floor(1000 + Math.random() * 9000);
  const referral_code = `${handleCheck.handle.replace(/\s+/g, '')}${pin}`;
  const entry = {
    id: generateId('creator'),
    handle_name: sanitize(handleCheck.handle, 30),
    platform: sanitize(platformCheck.platform, 20),
    profile_link: sanitize(linkCheck.link, 200),
    email: emailCheck.email,
    authorized_ips: [ip],
    referral_code,
    status: 'pending',
    coins_earned: 0,
    earnings_rs: 0,
    referral_count: 0,
    followers_count: 0,
    follower_ips: [],
    tips_received_total: 0,
    featured: false,
    avatar_url: null,
    bio: '',
    password: null,
    password_hash,
    agency_id: null,
    agency_member_id: null,
    agency_invite_code: null,
    created_at: new Date().toISOString()
  };

  // The rest of the agency binding (and status: 'approved') is applied from
  // the claim result further down, once the use has actually been reserved.
  if (inviteCheck?.ok) entry.agency_invite_code = inviteCheck.invite.code;

  /** Insert — never silently drop email or password_hash (auth-critical). */
  async function insertCreatorRow(row) {
    const payload = { ...row };
    if (payload.avatar_url == null) delete payload.avatar_url;
    const CRITICAL = new Set(['email', 'password_hash', 'handle_name', 'referral_code', 'status', 'id']);

    for (let attempt = 0; attempt < 8; attempt++) {
      const { error } = await supabase.from('creators').insert(payload);
      if (!error) return { ok: true };

      if (error.code === '23505') {
        return { ok: false, conflict: true, message: error.message };
      }

      const msg = String(error.message || error.details || '');
      const colMatch =
        msg.match(/Could not find the ['"](\w+)['"] column/i) ||
        msg.match(/column ["'](\w+)["'] of relation/i) ||
        msg.match(/unknown column ["']?(\w+)["']?/i);
      if (colMatch && Object.prototype.hasOwnProperty.call(payload, colMatch[1])) {
        const col = colMatch[1];
        if (CRITICAL.has(col)) {
          console.error(`[CREATORS] register: critical column missing "${col}" — run supabase_migration_creator_sessions.sql`);
          return {
            ok: false,
            message: `Database missing column "${col}". Run creator sessions migration, then retry.`,
          };
        }
        console.warn(`[CREATORS] register: stripping missing column "${col}" and retrying`);
        delete payload[col];
        continue;
      }

      console.error('[CREATORS] register insert failed', error.code, msg);
      return { ok: false, message: msg || 'Database save failed' };
    }
    return { ok: false, message: 'Database save failed after schema retries' };
  }

  try {
    if (!supabase) {
      return res.status(503).json({
        error: 'Creator registration requires Supabase. Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      });
    }

    const { data: existing } = await supabase.from('creators').select('id').ilike('handle_name', entry.handle_name).maybeSingle();
    if (existing) return res.status(400).json({ error: 'Handle already registered.' });

    const { data: emailTaken } = await supabase.from('creators').select('id').ilike('email', entry.email).maybeSingle();
    if (emailTaken) return res.status(400).json({ error: 'Email already registered to another creator.' });

    // Claim the invite here rather than at the top of the handler: consumeInvite
    // check-and-increments with no await inside it, so racing signups on the
    // last use of a code cannot both win. Everything above this line is a
    // rejection path that must not burn a use.
    let joinedAgency = null;
    if (inviteCheck?.ok) {
      const claimed = agencyRef.current?.consumeInvite?.(entry.agency_invite_code, entry);
      if (!claimed?.ok) {
        // Someone took the last use while we were checking uniqueness.
        return res.status(400).json({ error: claimed?.error || 'That invite is no longer available' });
      }
      joinedAgency = claimed.agency.name;
      Object.assign(entry, claimed.patch);
    }

    const inserted = await insertCreatorRow(entry);
    if (!inserted.ok) {
      // Give the use back — the creator this claim was for does not exist.
      if (joinedAgency) agencyRef.current?.releaseInvite?.(entry.agency_invite_code);
      if (inserted.conflict) return res.status(400).json({ error: 'Handle, email, or access code already registered.' });
      return res.status(500).json({ error: inserted.message || 'Database save failed. Please try again.' });
    }

    if (joinedAgency) {
      // Approved creators are expected in localDb (that is where the gift and
      // commission paths look them up), so mirror the row like approval does.
      if (!Array.isArray(localDb.creators)) localDb.creators = [];
      if (!localDb.creators.some((c) => c.id === entry.id)) localDb.creators.push({ ...entry });
      saveLocalDb();
    }

    res.json({
      success: true,
      message: joinedAgency
        ? `You're in under ${joinedAgency} — log in with your handle and password and you can go live right away.`
        : 'Application submitted. Log in with your handle and password after approval.',
      accessCode: referral_code,
      handle: entry.handle_name,
      email: entry.email,
      status: entry.status,
      agencyName: joinedAgency,
      canGoLive: entry.status === 'approved',
    });

    // Side-effects after response — never turn a successful register into a 500.
    notifyCreatorAction(entry, joinedAgency ? {
      type: 'approved',
      title: `Welcome to ${joinedAgency}`,
      message: `Your ${joinedAgency} invite approved you instantly — you can start a live stream right now.`,
      important: true,
    } : {
      type: 'application_submitted',
      title: 'Application received',
      message: 'Your creator application is pending review. You will be notified here when an admin updates your status.',
      important: false,
    }).catch((e) => console.error('[CREATORS] notify failed', e.message));

    try {
      emitToAdmins('creator-new-application', {
        id: entry.id,
        handle_name: entry.handle_name,
        platform: entry.platform,
        profile_link: entry.profile_link,
        email: entry.email,
        referral_code: entry.referral_code,
        status: 'pending',
        coins_earned: 0,
        referral_count: 0,
        created_at: entry.created_at
      });
    } catch (e) {
      console.error('[CREATORS] admin emit failed', e.message);
    }

    creatorEmail.notifyAdminNewApplication(entry).catch((e) => console.error('[EMAIL] admin notify failed', e.message));
  } catch (e) {
    console.error('[CREATORS] register failed', e);
    if (!res.headersSent) res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/creators/login', creatorLoginLimiter, async (req, res) => {
  const { handle, password, email } = req.body || {};
  const currentIp = getClientIp(req);
  const loginId = String(handle || email || '').trim();

  let creatorQueryHandle = null;
  let creatorQueryEmail = null;
  if (loginId.includes('@')) {
    const emailCheck = creatorSecurity.validateEmail(loginId, { required: true });
    if (!emailCheck.ok) return res.status(400).json({ error: emailCheck.error });
    creatorQueryEmail = emailCheck.email;
  } else {
    const handleCheck = creatorSecurity.validateHandle(loginId);
    if (!handleCheck.ok) return res.status(400).json({ error: handleCheck.error });
    creatorQueryHandle = handleCheck.handle;
  }

  const passCheck = creatorSecurity.validatePassword(password, { forLogin: true });
  if (!passCheck.ok) return res.status(400).json({ error: passCheck.error });

  const lockKey = creatorQueryHandle || creatorQueryEmail;
  const lock = creatorSecurity.checkLoginLock(lockKey, currentIp);
  if (lock.locked) {
    return res.status(429).json({ error: `Too many failed attempts. Try again in ${lock.retryAfterSec}s.` });
  }

  try {
    if (!supabase) {
      return res.status(503).json({ error: 'Creator login requires Supabase configuration.' });
    }

    let creator = null;
    if (creatorQueryEmail) {
      const { data } = await supabase.from('creators').select('*').ilike('email', creatorQueryEmail).maybeSingle();
      creator = data;
    } else {
      const { data } = await supabase.from('creators').select('*').ilike('handle_name', creatorQueryHandle).maybeSingle();
      creator = data;
    }

    // Merge fresher local status (approve writes local first; Supabase can lag)
    if (creator?.id) {
      const local = (localDb.creators || []).find((c) => c.id === creator.id);
      if (local?.status === 'approved' && creator.status !== 'approved') {
        creator = { ...creator, ...local, status: 'approved' };
        // Heal Supabase so future logins don't 403
        supabase.from('creators').update({ status: 'approved' }).eq('id', creator.id)
          .then(({ error }) => {
            if (error) console.warn('[CREATORS] heal approved status failed:', error.message);
          });
      }
    } else {
      // Supabase miss — try local by handle/email
      const local = (localDb.creators || []).find((c) => {
        if (creatorQueryEmail) return String(c.email || '').toLowerCase() === creatorQueryEmail;
        return String(c.handle_name || '').toLowerCase() === String(creatorQueryHandle || '').toLowerCase();
      });
      if (local) creator = local;
    }

    const valid = creator ? await creatorSecurity.verifyPassword(passCheck.password, creator) : false;
    if (!creator || !valid) {
      creatorSecurity.recordLoginFailure(lock.key);
      try {
        await supabase.from('creator_logins').insert({
          handle: creatorQueryHandle || creatorQueryEmail,
          ip: currentIp,
          success: false,
          reason: 'invalid_credentials',
        });
      } catch { /* ignore log failures */ }
      return res.status(401).json({ error: 'Invalid handle/email or password.' });
    }

    if (creator.status !== 'approved') {
      try {
        await supabase.from('creator_logins').insert({
          handle: creator.handle_name,
          creator_id: creator.id,
          ip: currentIp,
          success: false,
          reason: 'pending_review',
        });
      } catch { /* ignore */ }
      return res.status(403).json({
        error: creator.status === 'rejected'
          ? 'Application was rejected. Contact support or re-apply from Status.'
          : 'Still pending admin approval. Open Status tab or wait for approval, then log in again.',
        status: creator.status,
      });
    }

    if (valid === 'legacy') {
      const hash = await creatorSecurity.hashPassword(passCheck.password);
      await supabase.from('creators').update({ password_hash: hash, password: null }).eq('id', creator.id);
      creator.password_hash = hash;
      creator.password = null;
    }

    if (!Array.isArray(creator.authorized_ips)) creator.authorized_ips = [];
    if (!creator.authorized_ips.includes(currentIp)) {
      creator.authorized_ips.push(currentIp);
      await supabase.from('creators').update({ authorized_ips: creator.authorized_ips }).eq('id', creator.id);
    }

    const session = await creatorSessions.createSession({
      supabase,
      localDb,
      saveLocalDb,
      creatorId: creator.id,
      ip: currentIp,
      userAgent: req.headers['user-agent'],
    });

    creatorSecurity.clearLoginFailures(lock.key);
    await supabase.from('creator_logins').insert({
      handle: creator.handle_name,
      creator_id: creator.id,
      ip: currentIp,
      success: true,
    });

    res.json({
      success: true,
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      data: creatorSecurity.stripCreatorSecrets(creator),
    });
  } catch (e) {
    console.error('[CREATORS] login failed', e);
    res.status(500).json({ error: 'Authentication failed' });
  }
});

app.post('/api/creators/logout', async (req, res) => {
  try {
    const tok = creatorSessions.extractSessionToken(req);
    if (tok && tok.startsWith(creatorSessions.SESSION_PREFIX)) {
      await creatorSessions.revokeSession({
        supabase,
        localDb,
        saveLocalDb,
        tokenHash: creatorSessions.hashToken(tok),
      });
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: true });
  }
});

app.post('/api/creators/forgot-password', creatorLoginLimiter, async (req, res) => {
  const { handle, referral_code: code, email } = req.body || {};
  const handleCheck = handle ? creatorSecurity.validateHandle(handle) : { ok: false };
  const emailCheck = email ? creatorSecurity.validateEmail(email, { required: true }) : { ok: false };
  if (!handleCheck.ok && !emailCheck.ok) {
    return res.status(400).json({ error: 'Handle or email is required.' });
  }
  // Access code optional if email matches — keep code for extra security when provided
  const refCode = String(code || '').trim();

  try {
    if (!supabase) return res.status(503).json({ error: 'Password reset requires Supabase.' });
    let creator = null;
    if (handleCheck.ok) {
      const { data } = await supabase.from('creators').select('*').ilike('handle_name', handleCheck.handle).maybeSingle();
      creator = data;
    } else {
      const { data } = await supabase.from('creators').select('*').ilike('email', emailCheck.email).maybeSingle();
      creator = data;
    }
    if (!creator) {
      // Don't leak existence
      return res.json({ success: true, message: 'If that account exists, a reset link was sent.' });
    }
    if (refCode && creator.referral_code !== refCode) {
      return res.status(400).json({ error: 'Access code does not match.' });
    }
    if (!creator.email) {
      return res.status(400).json({ error: 'No email on file for this account. Contact support.' });
    }

    const token = await creatorSecurity.createPasswordResetToken(supabase, localDb, saveLocalDb, creator.id);
    const resetUrl = `${creatorEmail.getFrontendUrl()}/?creator_reset=${token}`;
    creatorEmail.notifyPasswordReset(creator, resetUrl).catch((e) => console.error('[EMAIL] reset', e.message));
    res.json({ success: true, message: 'If that account exists, a reset link was sent.' });
  } catch (e) {
    console.error('[CREATORS] forgot-password', e);
    res.status(500).json({ error: 'Could not start reset' });
  }
});

app.post('/api/creators/reset-password', async (req, res) => {
  const { token, password } = req.body || {};
  const passCheck = creatorSecurity.validatePassword(password);
  if (!passCheck.ok) return res.status(400).json({ error: passCheck.error });
  if (!token) return res.status(400).json({ error: 'Reset token required' });

  try {
    const row = await creatorSecurity.findValidResetToken(supabase, localDb, String(token).trim());
    if (!row) return res.status(400).json({ error: 'Invalid or expired reset link.' });

    let creator = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('*').eq('id', row.creator_id).single();
      creator = data;
    } else {
      creator = localDb.creators.find((c) => c.id === row.creator_id);
    }
    if (!creator || creator.status !== 'approved') {
      return res.status(400).json({ error: 'Invalid or expired reset link.' });
    }

    const hash = await creatorSecurity.hashPassword(passCheck.password);
    if (supabase) {
      await supabase.from('creators').update({ password_hash: hash, password: null }).eq('id', creator.id);
    } else {
      creator.password_hash = hash;
      creator.password = null;
      saveLocalDb();
    }
    await creatorSecurity.markResetTokenUsed(supabase, localDb, saveLocalDb, row.token);

    res.json({ success: true, message: 'Password updated. You can log in now.' });
  } catch (e) {
    res.status(500).json({ error: 'Password reset failed' });
  }
});

app.get('/api/creators/follow-status', async (req, res) => {
  const handle = creatorSecurity.normalizeHandle(req.query.handle || '');
  const visitorIp = getClientIp(req);
  if (!creatorSecurity.validateHandle(handle).ok) {
    return res.json({ following: false });
  }
  try {
    let creator = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('follower_ips').ilike('handle_name', handle).maybeSingle();
      creator = data;
    } else {
      creator = localDb.creators.find((c) => c.handle_name.toLowerCase() === handle.toLowerCase());
    }
    const ips = creator?.follower_ips || [];
    res.json({ following: ips.includes(visitorIp) });
  } catch (e) {
    res.json({ following: false });
  }
});

// Update Creator Profile (Avatar, Bio, payout UPI)
app.post('/api/creators/update-profile', async (req, res) => {
  const { bio, avatar_url, preferred_upi } = req.body || {};

  try {
    const { creator, ip, via } = await getApprovedCreatorForRequest(req, { requireSession: true });
    if (!creator || creator.status !== 'approved') {
      return res.status(403).json({ error: SECURE_LOGIN_REQUIRED[via] || 'Unauthorized' });
    }
    await linkCreatorIpIfNeeded(creator, ip);

    let nextAvatar = avatar_url != null && avatar_url !== '' ? String(avatar_url) : creator.avatar_url;
    if (nextAvatar && nextAvatar !== creator.avatar_url) {
      if (nextAvatar.startsWith('data:image/') && nextAvatar.length > 700_000) {
        return res.status(413).json({
          error: 'Avatar too large. Compress the image or pick a smaller photo.',
        });
      }
      if (!nextAvatar.startsWith('data:image/') && !/^https?:\/\//i.test(nextAvatar)) {
        return res.status(400).json({ error: 'Avatar must be an image or https URL.' });
      }
      nextAvatar = nextAvatar.slice(0, 700_000);
    }

    const updates = {
      bio: bio != null ? sanitize(String(bio), 150) : creator.bio,
      avatar_url: nextAvatar,
    };

    if (preferred_upi != null && String(preferred_upi).trim() !== '') {
      const upiCheck = creatorSecurity.validateUpi(preferred_upi);
      if (!upiCheck.ok) return res.status(400).json({ error: upiCheck.error });
      updates.preferred_upi = upiCheck.upi;
    } else if (preferred_upi === '') {
      updates.preferred_upi = '';
    }

    if (supabase) {
      const { error } = await supabase.from('creators').update(updates).eq('id', creator.id);
      if (error) {
        console.error('[CREATORS] update-profile', error.message);
        return res.status(500).json({ error: 'Could not save profile. Try a smaller avatar.' });
      }
    } else {
      Object.assign(creator, updates);
      saveLocalDb();
    }

    res.json({ success: true, message: 'Profile updated in the matrix.' });
  } catch (e) {
    res.status(500).json({ error: 'Profile uplink failed' });
  }
});

app.get('/api/creators/status', async (req, res) => {
  const { id, handle } = req.query || {};
  try {
    // Prefer secure session
    const { creator: sessionCreator } = await getCreatorForRequest(req);
    if (sessionCreator) {
      return res.json({ data: creatorSecurity.stripCreatorSecrets(sessionCreator) });
    }

    let creator = null;
    // A handle is public, but referral_code authenticates. Echo the code back
    // only to a caller that already supplied it, never to a handle lookup.
    let suppliedReferralCode = false;
    const isHandleLookup = id && String(id).startsWith('handle:');
    const handleFromId = isHandleLookup ? String(id).replace(/^handle:/, '').trim() : null;

    if (!supabase) return res.json({ data: null });

    if (isHandleLookup && handleFromId) {
      const { data } = await supabase.from('creators').select('*').ilike('handle_name', handleFromId).maybeSingle();
      creator = data;
    } else if (id && String(id).startsWith(creatorSessions.SESSION_PREFIX)) {
      // Ignore session-looking ids in query — use header instead
      creator = null;
    } else if (handle) {
      const { data } = await supabase.from('creators').select('*').ilike('handle_name', handle).maybeSingle();
      creator = data;
    } else if (id) {
      // Public status check by referral code OR handle
      const { data: byCode } = await supabase.from('creators').select('*').eq('referral_code', id).maybeSingle();
      creator = byCode;
      suppliedReferralCode = !!byCode;
      if (!creator) {
        const { data: byHandle } = await supabase.from('creators').select('*').ilike('handle_name', id).maybeSingle();
        creator = byHandle;
      }
    }

    if (!creator) return res.json({ data: null });
    const view = creatorSecurity.publicCreatorView(creator);
    // The pending-approval poll matches this against the code it already holds.
    if (suppliedReferralCode) view.referral_code = creator.referral_code;
    res.json({ data: view });
  } catch (e) { res.json({ data: null }); }
});

app.get('/api/creators/notifications', async (req, res) => {
  try {
    const { creator } = await getCreatorForRequest(req);
    if (!creator) return res.status(403).json({ error: 'Unauthorized' });
    const notifications = await creatorNotifications.listCreatorNotifications(notifyCtx(), creator.id);
    const unreadCount = await creatorNotifications.countUnreadNotifications(notifyCtx(), creator.id);
    res.json({ success: true, notifications, unreadCount });
  } catch (e) {
    res.status(500).json({ error: 'Could not load notifications' });
  }
});

app.post('/api/creators/notifications/read', async (req, res) => {
  try {
    const { creator } = await getCreatorForRequest(req);
    if (!creator) return res.status(403).json({ error: 'Unauthorized' });
    const { ids, all } = req.body || {};
    await creatorNotifications.markNotificationsRead(notifyCtx(), creator.id, {
      ids: Array.isArray(ids) ? ids : ids ? [ids] : [],
      all: !!all,
    });
    const unreadCount = await creatorNotifications.countUnreadNotifications(notifyCtx(), creator.id);
    res.json({ success: true, unreadCount });
  } catch (e) {
    res.status(500).json({ error: 'Could not update notifications' });
  }
});

app.post('/api/creators/withdraw', async (req, res) => {
  const { upi } = req.body || {};
  const upiCheck = creatorSecurity.validateUpi(upi);
  if (!upiCheck.ok) return res.status(400).json({ error: upiCheck.error });
  try {
    const { creator, ip, via } = await getApprovedCreatorForRequest(req, { requireSession: true });
    if (!creator || creator.status !== 'approved') {
      return res.status(403).json({ error: SECURE_LOGIN_REQUIRED[via] || 'Unauthorized' });
    }
    await linkCreatorIpIfNeeded(creator, ip);

    // Critical section: check balance + no-pending, insert the withdrawal, and
    // zero the balance. This MUST be serialized per creator — two concurrent
    // requests could otherwise both pass the pending/balance checks and each
    // insert a full-balance withdrawal before either zeroed it (TOCTOU
    // double-spend of real money). runLocked (per-key mutex) serializes them.
    const runCritical = async () => {
      // Re-read the authoritative balance inside the lock, never trust the
      // snapshot read before the lock was acquired.
      let freshCoins = creator.coins_earned || 0;
      if (supabase) {
        const { data: fresh } = await supabase.from('creators').select('coins_earned').eq('id', creator.id).maybeSingle();
        if (fresh) freshCoins = fresh.coins_earned || 0;
      } else {
        const fresh = localDb.creators.find((c) => c.id === creator.id);
        if (fresh) freshCoins = fresh.coins_earned || 0;
      }

      if (freshCoins < MIN_CREATOR_WITHDRAWAL_COINS) {
        return { status: 400, body: { error: `Minimum ${MIN_CREATOR_WITHDRAWAL_COINS} coins required for withdrawal.` } };
      }

      const coinsToWithdraw = freshCoins;
      const withdrawal = {
        id: generateId('wd'),
        creator_id: creator.id,
        handle_name: creator.handle_name,
        upi: upiCheck.upi,
        amount: coinsToWithdraw,
        amount_rs: creatorSecurity.computeEarningsRs(coinsToWithdraw),
        coins_spent: coinsToWithdraw,
        status: 'pending',
        admin_note: null,
        created_at: new Date().toISOString()
      };

      if (supabase) {
        const { data: pending } = await supabase.from('withdrawals').select('id').eq('creator_id', creator.id).eq('status', 'pending').limit(1);
        if (pending?.length) return { status: 400, body: { error: 'You already have a pending withdrawal request.' } };
        await supabase.from('withdrawals').insert(withdrawal);
        await supabase.from('creators').update({ coins_earned: 0, earnings_rs: 0 }).eq('id', creator.id);
      } else {
        const pending = (localDb.withdrawals || []).find(w => w.creator_id === creator.id && w.status === 'pending');
        if (pending) return { status: 400, body: { error: 'You already have a pending withdrawal request.' } };
        localDb.withdrawals.push(withdrawal);
        const freshLocal = localDb.creators.find((c) => c.id === creator.id) || creator;
        freshLocal.coins_earned = 0;
        freshLocal.earnings_rs = 0;
        saveLocalDb();
      }
      // Keep the in-memory snapshot consistent with the persisted state.
      creator.coins_earned = 0;
      creator.earnings_rs = 0;
      try {
        marketRef.current?.recordWithdrawal?.({
          coins: coinsToWithdraw,
          creatorId: creator.id,
        });
        // Freeze INR estimate at the rate used for this withdrawal event
        withdrawal.market_rate = marketRef.current?.getRate?.() || null;
        withdrawal.amount_inr_est = marketRef.current?.nutsToInr?.(coinsToWithdraw) || null;
      } catch { /* market optional */ }
      await creatorSecurity.logCreatorEvent(supabase, localDb, saveLocalDb, {
        creatorId: creator.id,
        eventType: 'withdrawal_requested',
        amount: -coinsToWithdraw,
        details: `Withdrawal queued (${upiCheck.upi})`,
      });
      return { status: 200, body: { success: true, message: 'Withdrawal request submitted. Admin will review within 48 hours.' } };
    };

    const out = economy?.runLocked
      ? await economy.runLocked(`withdraw:${creator.id}`, runCritical)
      : await runCritical();
    return res.status(out.status).json(out.body);
  } catch (e) { res.status(500).json({ error: 'Withdrawal request failed' }); }
});

app.post('/api/creators/re-request', async (req, res) => {
  const { code } = req.body || {};
  if (!code) return res.status(400).json({ error: 'Code required' });
  // In a real system, this would notify the admin via socket or email
  emitToAdmins('admin-notification', { type: 'creator_ping', message: `Creator ${code} is requesting status update.` });
  res.json({ success: true });
});

// --- ADMIN CONTROL CENTER ---
app.get('/api/admin/creators', requireAdmin, async (req, res) => {
  try {
    let creators = [];
    let withdrawals = [];
    if (supabase) {
      const { data: cData } = await supabase.from('creators').select('*').order('created_at', { ascending: false });
      const { data: wData } = await supabase.from('withdrawals').select('*, creators(handle_name)').order('created_at', { ascending: false });
      creators = cData || [];
      withdrawals = wData || [];
    } else {
      creators = [...localDb.creators].reverse();
      withdrawals = [...localDb.withdrawals].reverse();
    }
    res.json({ success: true, creators, withdrawals });
  } catch (e) { res.status(500).json({ error: 'Admin query failed' }); }
});

app.get('/api/admin/history', requireAdmin, async (req, res) => {
  try {
    let history = [];
    if (supabase) {
      const { data } = await supabase.from('admin_history').select('*').order('created_at', { ascending: false }).limit(100);
      history = data || [];
    } else {
      history = [...(localDb.admin_history || [])].reverse().slice(0, 100);
    }
    res.json({ success: true, history });
  } catch (e) { res.status(500).json({ error: 'History query failed' }); }
});

function creatorApprovalDeps() {
  return {
    supabase,
    localDb,
    saveLocalDb,
    sanitize,
    notifyCreatorAction,
    emitToCreator,
    emitToAdmins,
    creatorEmail,
    audit: moderation.audit,
    io,
  };
}

app.post('/api/admin/creators/approve', requireAdmin, async (req, res) => {
  try {
    const { creatorId, status, reason } = req.body || {};
    const result = await applyCreatorStatus(creatorApprovalDeps(), {
      creatorId,
      status,
      reason,
    });
    if (!result.ok) {
      return res.status(result.error === 'Creator not found' ? 404 : 400).json({ error: result.error });
    }
    res.json({
      success: true,
      already: !!result.already,
      password: result.password,
      creator: result.creator,
    });
  } catch (e) {
    console.error('[CREATOR_APPROVE]', e);
    res.status(500).json({ error: 'Approval failed' });
  }
});

/** One-click bulk approve/reject pending applications */
app.post('/api/admin/creators/approve-bulk', requireAdmin, async (req, res) => {
  try {
    let { creatorIds, status, reason, pendingOnly } = req.body || {};
    status = status || 'approved';
    if (pendingOnly) {
      let list = [];
      if (supabase) {
        const { data } = await supabase.from('creators').select('id').eq('status', 'pending');
        list = (data || []).map((r) => r.id);
      } else {
        list = (localDb.creators || []).filter((c) => c.status === 'pending').map((c) => c.id);
      }
      creatorIds = list;
    }
    const result = await applyCreatorStatusBulk(creatorApprovalDeps(), {
      creatorIds,
      status,
      reason,
    });
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ success: true, ...result });
  } catch (e) {
    console.error('[CREATOR_APPROVE_BULK]', e);
    res.status(500).json({ error: 'Bulk approval failed' });
  }
});

app.post('/api/admin/creators/featured', requireAdmin, async (req, res) => {
  const { creatorId, featured } = req.body || {};
  if (!creatorId || typeof featured !== 'boolean') {
    return res.status(400).json({ error: 'creatorId and featured (boolean) required' });
  }
  try {
    let creator = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('*').eq('id', creatorId).single();
      creator = data;
    } else {
      creator = localDb.creators.find((c) => c.id === creatorId);
    }
    if (!creator) return res.status(404).json({ error: 'Creator not found' });
    if (creator.status !== 'approved') {
      return res.status(400).json({ error: 'Only approved creators can be featured' });
    }

    if (supabase) {
      await supabase.from('creators').update({ featured }).eq('id', creatorId);
      await supabase.from('admin_history').insert({
        action_type: 'CREATOR_FEATURED',
        target_id: creatorId,
        target_name: creator.handle_name,
        details: featured ? 'Pinned to featured directory' : 'Removed from featured',
      });
    } else {
      creator.featured = featured;
      localDb.admin_history.push({
        id: Date.now().toString(),
        action_type: 'CREATOR_FEATURED',
        target_id: creatorId,
        target_name: creator.handle_name,
        details: featured ? 'Featured' : 'Unfeatured',
        created_at: new Date().toISOString(),
      });
      saveLocalDb();
    }
    await notifyCreatorAction(creator, {
      type: featured ? 'featured_on' : 'featured_off',
      title: featured ? 'Featured on homepage' : 'Removed from featured',
      message: featured
        ? 'An admin pinned your profile to the featured creators strip on the landing page.'
        : 'An admin removed your profile from the featured creators strip.',
      important: true,
    });
    res.json({ success: true, featured });
  } catch (e) {
    res.status(500).json({ error: 'Failed to update featured status' });
  }
});

app.post('/api/admin/creators/reset-password', requireAdmin, async (req, res) => {
  const { creatorId } = req.body || {};
  if (!creatorId) return res.status(400).json({ error: 'creatorId required' });
  try {
    let creator = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('*').eq('id', creatorId).single();
      creator = data;
    } else {
      creator = localDb.creators.find((c) => c.id === creatorId);
    }
    if (!creator || creator.status !== 'approved') {
      return res.status(404).json({ error: 'Approved creator not found' });
    }

    const plainPassword = creatorSecurity.generateSecurePassword(creator.handle_name);
    const password_hash = await creatorSecurity.hashPassword(plainPassword);
    if (supabase) {
      await supabase.from('creators').update({ password_hash, password: null }).eq('id', creatorId);
      await supabase.from('admin_history').insert({
        action_type: 'CREATOR_PASSWORD_RESET',
        target_id: creatorId,
        target_name: creator.handle_name,
        details: 'Admin reset creator password',
      });
    } else {
      creator.password_hash = password_hash;
      creator.password = null;
      saveLocalDb();
    }

    creatorEmail.notifyPasswordResetByAdmin(creator, plainPassword).catch((e) => console.error('[EMAIL] admin reset', e.message));
    await notifyCreatorAction(creator, {
      type: 'password_reset',
      title: 'Password reset by admin',
      message: creator.email
        ? 'An admin reset your login password. Check your email for the new credentials.'
        : 'An admin reset your login password. Contact support if you did not receive new credentials.',
      important: true,
    });
    res.json({ success: true, password: plainPassword });
  } catch (e) {
    res.status(500).json({ error: 'Password reset failed' });
  }
});

app.post('/api/admin/withdrawals/status', requireAdmin, async (req, res) => {
  const { withdrawalId, status, note } = req.body || {};
  if (!withdrawalId || !['paid', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid withdrawal update' });
  }
  try {
    let withdrawal = null;
    if (supabase) {
      const { data } = await supabase.from('withdrawals').select('*').eq('id', withdrawalId).single();
      withdrawal = data;
    } else {
      withdrawal = (localDb.withdrawals || []).find((w) => w.id === withdrawalId);
    }
    if (!withdrawal) return res.status(404).json({ error: 'Withdrawal not found' });
    if (withdrawal.status !== 'pending') return res.status(400).json({ error: 'Withdrawal already processed' });

    const updates = {
      status,
      admin_note: sanitize(note || '', 200) || null,
      processed_at: new Date().toISOString(),
    };

    if (status === 'rejected') {
      let creator = null;
      if (supabase) {
        const { data: c } = await supabase.from('creators').select('*').eq('id', withdrawal.creator_id).single();
        creator = c;
      } else {
        creator = localDb.creators.find((c) => c.id === withdrawal.creator_id);
      }
      if (creator) {
        const refundCoins = withdrawal.coins_spent || withdrawal.amount || 0;
        const newCoins = (creator.coins_earned || 0) + refundCoins;
        const newEarnings = creatorSecurity.computeEarningsRs(newCoins);
        if (supabase) {
          await supabase.from('creators').update({ coins_earned: newCoins, earnings_rs: newEarnings }).eq('id', creator.id);
        } else {
          creator.coins_earned = newCoins;
          creator.earnings_rs = newEarnings;
        }
        await creatorSecurity.logCreatorEvent(supabase, localDb, saveLocalDb, {
          creatorId: creator.id,
          eventType: 'withdrawal_rejected',
          amount: refundCoins,
          details: updates.admin_note || 'Withdrawal rejected — coins restored',
        });
      }
    } else {
      await creatorSecurity.logCreatorEvent(supabase, localDb, saveLocalDb, {
        creatorId: withdrawal.creator_id,
        eventType: 'withdrawal_paid',
        amount: 0,
        details: `Paid ₹${withdrawal.amount_rs || 0} to ${withdrawal.upi}`,
      });
    }

    if (supabase) {
      await supabase.from('withdrawals').update(updates).eq('id', withdrawalId);
      await supabase.from('admin_history').insert({
        action_type: 'WITHDRAWAL_UPDATE',
        target_id: withdrawalId,
        target_name: withdrawal.handle_name,
        details: `Status: ${status}`,
      });
    } else {
      Object.assign(withdrawal, updates);
      localDb.admin_history.push({
        id: Date.now().toString(),
        action_type: 'WITHDRAWAL_UPDATE',
        target_id: withdrawalId,
        target_name: withdrawal.handle_name,
        details: `Status: ${status}`,
        created_at: new Date().toISOString(),
      });
      saveLocalDb();
    }

    let creatorForEmail = null;
    if (supabase) {
      const { data: c } = await supabase.from('creators').select('*').eq('id', withdrawal.creator_id).single();
      creatorForEmail = c;
    } else {
      creatorForEmail = localDb.creators.find((c) => c.id === withdrawal.creator_id);
    }
    if (creatorForEmail) {
      await notifyCreatorAction(creatorForEmail, {
        type: status === 'paid' ? 'withdrawal_paid' : 'withdrawal_rejected',
        title: status === 'paid' ? 'Withdrawal paid' : 'Withdrawal rejected',
        message: status === 'paid'
          ? `Your payout of ₹${withdrawal.amount_rs || 0} to ${withdrawal.upi} was marked paid by admin.`
          : `Your withdrawal was rejected${updates.admin_note ? `: ${updates.admin_note}` : ''}. Coins were restored to your balance.`,
        important: true,
        metadata: { withdrawal_id: withdrawalId, status },
      });
      creatorEmail.notifyWithdrawalUpdate(creatorForEmail, withdrawal, status, updates.admin_note).catch((e) => console.error('[EMAIL] withdrawal', e.message));
    }

    // Targeted delivery only: the affected creator + admin sockets.
    const withdrawalPayload = { creator_id: withdrawal.creator_id, withdrawalId, status };
    emitToCreator(creatorForEmail || { id: withdrawal.creator_id }, 'creator-withdrawal-updated', withdrawalPayload);
    emitToAdmins('creator-withdrawal-updated', withdrawalPayload);

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to update withdrawal' });
  }
});

app.post('/api/creators/verify-ref', async (req, res) => {
  const { code } = req.body || {};
  const visitorIp = getClientIp(req);
  if (!code) return res.status(400).json({ error: 'Empty Signal' });
  try {
    let creator = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('*').eq('referral_code', code).single();
      creator = data;
    } else {
      creator = localDb.creators.find(c => c.referral_code === code);
    }
    if (!creator) return res.status(404).json({ error: 'Creator not found' });
    // Check-then-insert below is async; two requests racing for the same
    // visitor must not both pay out.
    const inflightKey = `${creator.id}:${visitorIp}`;
    if (referralInFlight.has(inflightKey)) return res.json({ success: true, already_claimed: true });
    referralInFlight.add(inflightKey);
    res.on('finish', () => referralInFlight.delete(inflightKey));
    let logExists = false;
    if (supabase) {
      const { data } = await supabase.from('referral_logs').select('*').eq('creator_id', creator.id).eq('visitor_ip', visitorIp).single();
      logExists = !!data;
    } else {
      logExists = localDb.referral_logs.some(l => l.creator_id === creator.id && l.visitor_ip === visitorIp);
    }
    if (logExists) return res.json({ success: true, already_claimed: true });
    if (supabase) {
      await supabase.from('referral_logs').insert({ creator_id: creator.id, visitor_ip: visitorIp });
      const newCoins = (creator.coins_earned || 0) + 10;
      const newRefCount = (creator.referral_count || 0) + 1;
      const newEarnings = creatorSecurity.computeEarningsRs(newCoins);
      await supabase.from('creators').update({ coins_earned: newCoins, earnings_rs: newEarnings, referral_count: newRefCount }).eq('id', creator.id);
      await creatorSecurity.logCreatorEvent(supabase, localDb, saveLocalDb, {
        creatorId: creator.id,
        eventType: 'referral_visit',
        amount: 10,
        details: `Referral from ${visitorIp}`,
      });
    } else {
      localDb.referral_logs.push({ creator_id: creator.id, visitor_ip: visitorIp, created_at: new Date().toISOString() });
      creator.coins_earned = (creator.coins_earned || 0) + 10;
      creator.referral_count = (creator.referral_count || 0) + 1;
      creator.earnings_rs = creatorSecurity.computeEarningsRs(creator.coins_earned);
      await creatorSecurity.logCreatorEvent(supabase, localDb, saveLocalDb, {
        creatorId: creator.id,
        eventType: 'referral_visit',
        amount: 10,
        details: `Referral from ${visitorIp}`,
      });
      saveLocalDb();
    }
    if (!coinUsers.has(visitorIp)) {
      // We'll use the async helper here
      await getCoinUser(visitorIp);
    }
    const u = await getCoinUser(visitorIp);
    if (economy?.credit) {
      await economy.credit(visitorIp, 5, 'referral_bonus', { creatorId: creator.id });
    } else {
      const updatedCoins = (u.coins || 0) + 5;
      await updateCoinUser(visitorIp, { coins: updatedCoins });
    }
    res.json({ success: true, message: 'Referral node synchronized' });
  } catch (e) { res.status(500).json({ error: 'Sync failed' }); }
});

/** Public: whether TURN is configured (no secrets) */
app.get('/api/debug/webrtc-config', (req, res) => {
  if (NODE_ENV === 'production' && !isAdminRequest(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const turnUrl = (process.env.TURN_URL || '').trim();
  const turnUser = (process.env.TURN_USERNAME || '').trim();
  const turnPass = (process.env.TURN_PASSWORD || '').trim();
  const turnConfigured = !!(turnUrl && turnUser && turnPass);
  res.json({
    stun: true,
    turnConfigured,
    hint: turnConfigured ? 'Relay available for strict NAT' : 'STUN only unless TURN_* env is set',
  });
});

/** Approved creator: recent economy activity from creator_events */
app.get('/api/creators/my-activity', async (req, res) => {
  try {
    const { creator, ip } = await getApprovedCreatorForRequest(req);
    if (!creator) return res.status(403).json({ error: 'Not an approved creator' });
    await linkCreatorIpIfNeeded(creator, ip);

    if (supabase) {
      const { data, error } = await supabase
        .from('creator_events')
        .select('*')
        .eq('creator_id', creator.id)
        .order('created_at', { ascending: false })
        .limit(80);
      if (error) {
        const { data: refRows } = await supabase
          .from('referral_logs')
          .select('*')
          .eq('creator_id', creator.id)
          .order('created_at', { ascending: false })
          .limit(80);
        const entries = (refRows || []).map((l, i) => ({
          id: `ref_${i}_${l.created_at}`,
          action: 'referral_visit',
          amount: 10,
          details: 'Referral link visit',
          created_at: l.created_at,
        }));
        return res.json({ entries });
      }
      const entries = (data || []).map((row) => ({
        id: row.id,
        action: row.event_type,
        amount: row.amount,
        details: row.details,
        created_at: row.created_at,
      }));
      return res.json({ entries });
    }

    const events = (localDb.creator_events || [])
      .filter((e) => e.creator_id === creator.id)
      .slice(-80)
      .reverse()
      .map((row) => ({
        id: row.id,
        action: row.event_type,
        amount: row.amount,
        details: row.details,
        created_at: row.created_at,
      }));
    if (events.length) return res.json({ entries: events });

    const synthetic = (localDb.referral_logs || [])
      .filter((l) => l.creator_id === creator.id)
      .slice(-80)
      .reverse()
      .map((l, i) => ({
        id: `ref_${i}_${l.created_at || i}`,
        action: 'referral_visit',
        amount: 10,
        details: 'Referral link visit',
        created_at: l.created_at || new Date().toISOString(),
      }));
    return res.json({ entries: synthetic });
  } catch (e) {
    res.status(500).json({ error: 'Failed to load activity' });
  }
});

/** Approved creator: 7-day analytics for dashboard chart */
app.get('/api/creators/my-analytics', async (req, res) => {
  try {
    const { creator, ip } = await getApprovedCreatorForRequest(req);
    if (!creator) return res.status(403).json({ error: 'Not an approved creator' });
    await linkCreatorIpIfNeeded(creator, ip);

    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      days.push(d.toISOString().slice(0, 10));
    }

    const emptyDay = () => ({ referrals: 0, tips: 0, follows: 0, coins: 0 });
    const byDay = Object.fromEntries(days.map((d) => [d, emptyDay()]));

    if (supabase) {
      const since = new Date(now);
      since.setDate(since.getDate() - 6);
      since.setHours(0, 0, 0, 0);
      const { data } = await supabase
        .from('creator_events')
        .select('event_type, amount, created_at')
        .eq('creator_id', creator.id)
        .gte('created_at', since.toISOString());
      (data || []).forEach((row) => {
        const key = String(row.created_at).slice(0, 10);
        if (!byDay[key]) return;
        const amt = Number(row.amount) || 0;
        if (row.event_type === 'referral_visit') byDay[key].referrals += 1;
        else if (row.event_type === 'tip') { byDay[key].tips += 1; byDay[key].coins += amt; }
        else if (row.event_type === 'follow') byDay[key].follows += 1;
        else if (amt > 0) byDay[key].coins += amt;
      });
    } else {
      (localDb.creator_events || [])
        .filter((e) => e.creator_id === creator.id)
        .forEach((row) => {
          const key = String(row.created_at).slice(0, 10);
          if (!byDay[key]) return;
          const amt = Number(row.amount) || 0;
          if (row.event_type === 'referral_visit') byDay[key].referrals += 1;
          else if (row.event_type === 'tip') { byDay[key].tips += 1; byDay[key].coins += amt; }
          else if (row.event_type === 'follow') byDay[key].follows += 1;
          else if (amt > 0) byDay[key].coins += amt;
        });
    }

    res.json({
      series: days.map((date) => ({ date, ...byDay[date] })),
      totals: {
        referrals: creator.referral_count || 0,
        followers: creator.followers_count || 0,
        tips_received: creator.tips_received_total || 0,
        coins_earned: creator.coins_earned || 0,
      },
    });
  } catch (e) {
    res.status(500).json({ error: 'Analytics unavailable' });
  }
});

/** Public featured creators directory */
app.get('/api/creators/featured', async (req, res) => {
  try {
    let list = [];
    if (supabase) {
      const { data } = await supabase
        .from('creators')
        .select('handle_name, platform, bio, avatar_url, referral_count, followers_count, featured')
        .eq('status', 'approved')
        .order('featured', { ascending: false })
        .order('referral_count', { ascending: false })
        .limit(12);
      list = data || [];
    } else {
      list = localDb.creators
        .filter((c) => c.status === 'approved')
        .sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || (b.referral_count || 0) - (a.referral_count || 0))
        .slice(0, 12)
        .map(({ handle_name, platform, bio, avatar_url, referral_count, followers_count, featured }) => ({
          handle_name, platform, bio, avatar_url, referral_count, followers_count, featured,
        }));
    }
    res.json({ creators: list });
  } catch (e) {
    res.status(500).json({ error: 'Failed to load creators' });
  }
});

/** Approved creator: withdrawal requests for this account */
app.get('/api/creators/my-withdrawals', async (req, res) => {
  try {
    const { creator, ip } = await getApprovedCreatorForRequest(req);
    if (!creator) return res.status(403).json({ error: 'Not an approved creator' });
    await linkCreatorIpIfNeeded(creator, ip);

    if (supabase) {
      const { data } = await supabase
        .from('withdrawals')
        .select('*')
        .eq('creator_id', creator.id)
        .order('created_at', { ascending: false })
        .limit(25);
      return res.json({ withdrawals: data || [] });
    }
    const list = (localDb.withdrawals || []).filter((w) => w.creator_id === creator.id).slice(-25).reverse();
    res.json({ withdrawals: list });
  } catch (e) {
    res.status(500).json({ error: 'Failed to load withdrawals' });
  }
});

app.get('/api/creator/profile/:handle', async (req, res) => {
  const handle = creatorSecurity.normalizeHandle(req.params.handle);
  const visitorIp = getClientIp(req);
  if (!creatorSecurity.validateHandle(handle).ok) return res.status(400).json({ error: 'Invalid handle' });
  try {
    let creator = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('handle_name, platform, profile_link, coins_earned, referral_count, status, earnings_rs, avatar_url, bio, followers_count, follower_ips').ilike('handle_name', handle).maybeSingle();
      creator = data;
    } else {
      creator = localDb.creators.find(c => c.handle_name.toLowerCase() === handle.toLowerCase());
    }
    if (!creator || creator.status !== 'approved') return res.status(404).json({ error: 'Creator not found' });
    const isFollowing = (creator.follower_ips || []).includes(visitorIp);
    res.json(creatorSecurity.stripCreatorSecrets({
      handle_name: creator.handle_name,
      platform: creator.platform,
      profile_link: creator.profile_link,
      coins_earned: creator.coins_earned,
      referral_count: creator.referral_count || 0,
      followers_count: creator.followers_count || 0,
      avatar_url: creator.avatar_url,
      bio: creator.bio,
      status: creator.status,
      earnings_rs: creator.earnings_rs,
      is_following: isFollowing,
    }));
  } catch (e) { res.status(500).json({ error: 'Query failed' }); }
});

app.post('/api/creators/follow', async (req, res) => {
  const { handle } = req.body || {};
  const visitorIp = getClientIp(req);
  const handleCheck = creatorSecurity.validateHandle(handle);
  if (!handleCheck.ok) return res.status(400).json({ error: handleCheck.error });
  try {
    let creator = null;
    if (supabase) {
      const { data } = await supabase.from('creators').select('*').ilike('handle_name', handleCheck.handle).maybeSingle();
      creator = data;
    } else {
      creator = localDb.creators.find(c => c.handle_name.toLowerCase() === handleCheck.handle.toLowerCase());
    }
    if (!creator || creator.status !== 'approved') return res.status(404).json({ error: 'Creator not found' });

    const ips = creator.follower_ips || [];
    if (ips.includes(visitorIp)) return res.json({ success: true, already_following: true, count: creator.followers_count });

    const newIps = [...ips, visitorIp];
    const newCount = (creator.followers_count || 0) + 1;

    if (supabase) {
      await supabase.from('creators').update({ follower_ips: newIps, followers_count: newCount }).eq('id', creator.id);
    } else {
      creator.follower_ips = newIps;
      creator.followers_count = newCount;
      saveLocalDb();
    }
    await creatorSecurity.logCreatorEvent(supabase, localDb, saveLocalDb, {
      creatorId: creator.id,
      eventType: 'follow',
      amount: 0,
      details: `New follower from ${visitorIp}`,
    });
    res.json({ success: true, count: newCount });
  } catch (e) { res.status(500).json({ error: 'Follow failed' }); }
});

// Request tracing is a development aid only. In production it floods the log
// budget and echoes query strings that can carry creator ids / reset tokens.
if (NODE_ENV !== 'production') {
  app.use('/api', (req, res, next) => {
    console.log(`[API_TRACE] ${req.method} ${req.path}`);
    next();
  });
}

// Get active interests for group chats
app.get('/api/rooms/active-interests', (req, res) => {
  const mode = req.query.mode || 'group_video';
  const interestCounts = new Map();

  for (const room of rooms.values()) {
    if (room.mode === mode && room.interest && room.interest !== 'general') {
      const currentCount = interestCounts.get(room.interest) || 0;
      interestCounts.set(room.interest, currentCount + room.users.size);
    }
  }

  const results = Array.from(interestCounts.entries())
    .map(([interest, count]) => ({ interest, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  res.json({ interests: results });
});

// Cloudflare Turnstile verification
app.post('/api/verify-turnstile', async (req, res) => {
  const { token } = req.body || {};
  const secret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) {
    // Fail closed: never fall back to Cloudflare's always-pass test secret.
    if (NODE_ENV === 'production') {
      console.error('[TURNSTILE] TURNSTILE_SECRET_KEY is not set — refusing verification in production.');
      return res.status(503).json({ success: false, error: 'Turnstile is not configured' });
    }
    // Development bypass — allowed locally, but always logged so it is never silent.
    console.warn('[TURNSTILE] WARNING: TURNSTILE_SECRET_KEY unset — verification bypassed (development only, never do this in production).');
    return res.json({ success: true, devBypass: true });
  }
  if (!token) return res.status(400).json({ success: false, error: 'Token required' });
  try {
    const ip = req.ip === '::1' ? '127.0.0.1' : req.ip;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let r;
    try {
      r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret, response: token, remoteip: ip }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
    const data = await r.json();
    if (data.success) return res.json({ success: true });
    const codes = data['error-codes'] || [];
    const expired = codes.includes('timeout-or-duplicate') || codes.includes('invalid-input-response');
    return res.status(400).json({
      success: false,
      'error-codes': codes,
      error: expired
        ? 'Security check expired. Please complete it again.'
        : 'Security check failed. Please try again.',
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Verification failed' });
  }
});

// Admin auth: timing-safe comparison so key is not leaked by response time
function requireAdmin(req, res, next) {
  const adminKey = getAdminKey();
  if (!adminKey) {
    return res.status(503).json({ error: 'Admin panel not configured' });
  }
  const provided = (req.header('x-admin-key') || '').toString().trim();
  try {
    const a = Buffer.from(adminKey, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

// Admin: toggle settings like ads, allowDevTools, maintenanceMode, etc.
app.post('/api/admin/settings', requireAdmin, (req, res) => {
  const body = req.body || {};
  const adError = validateAdSettings(body) || validateAdSettings({ adScripts: { ...settings.adScripts, ...body.adScripts } });
  if (adError) return res.status(400).json({ error: adError });
  if (Object.hasOwn(body, 'adsEnabled') || Object.hasOwn(body, 'adScripts')) {
    try {
      adSettingsStore.save({
        adsEnabled: body.adsEnabled ?? settings.adsEnabled,
        adScripts: { ...settings.adScripts, ...body.adScripts },
      });
    } catch (error) {
      console.error('[Ads] Save failed:', error.message);
      return res.status(503).json({ error: 'Advertisements could not be saved. Please retry.' });
    }
  }
  Object.keys(settings).forEach((k) => {
    if (k === 'adScripts' && body.adScripts && typeof body.adScripts === 'object') {
      settings.adScripts = { ...settings.adScripts, ...body.adScripts };
    } else if (k === 'liveGoLivePolicy' && (body.liveGoLivePolicy === 'approved' || body.liveGoLivePolicy === 'applied')) {
      settings.liveGoLivePolicy = body.liveGoLivePolicy;
    } else if ((k === 'nutsPayoutPerUsd' || k === 'minWithdrawalNuts') && typeof body[k] === 'number' && body[k] >= 0) {
      settings[k] = Math.floor(body[k]);
    } else if (k === 'agencyAnnouncements' && typeof body.agencyAnnouncements === 'string') {
      settings.agencyAnnouncements = body.agencyAnnouncements.slice(0, 2000);
    } else if (typeof body[k] === 'boolean' && typeof settings[k] === 'boolean') {
      settings[k] = body[k];
    }
  });
  io.emit('settings_updated', settings);
  res.json(settings);
});

// Admin: Integrated high-fidelity activity overview
app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  const roomList = Array.from(rooms.values()).map((room) => ({
    id: room.id,
    mode: room.mode,
    interest: room.interest,
    participantCount: room.users.size,
    participants: room.participants,
    createdAt: room.createdAt,
  }));

  const userList = Array.from(users.values()).map(u => ({
    nickname: u.nickname,
    country: u.country,
    ip: u.ip,
    mode: u.mode || 'idle',
    coins: coinUsers.get(u.ip)?.coins || 0,
    socketId: u.socketId
  }));

  const economyList = Array.from(coinUsers.values()).map(u => ({
    ip: u.ip,
    coins: u.coins,
    streak: u.streak,
    registered: !!u.registered,
    activeSeconds: u.active_seconds || 0,
    persisted: ipActivity.get(u.ip)?.persisted || u.registered || false
  }));

  const totalCoins = economyList.reduce((sum, u) => sum + (u.coins || 0), 0);

  const liveSnapshot = adminLiveMonitor.buildLivePanelsSnapshot(users, rooms);
  const livePanelBySocket = new Map();
  for (const lr of liveSnapshot.rooms) {
    for (const panel of lr.panels) livePanelBySocket.set(panel.socketId, panel);
  }

  const turnUrl = (process.env.TURN_URL || '').trim();
  const turnUser = (process.env.TURN_USERNAME || '').trim();
  const turnPass = (process.env.TURN_PASSWORD || '').trim();
  const turnConfigured = !!(turnUrl && turnUser && turnPass);
  const queueStats = await matchQueue.getStats();

  res.json({
    ...settings,
    infrastructure: {
      turnConfigured,
      turnUrlHint: turnConfigured ? turnUrl.split(':')[0] + ':***' : null,
      signalMaxPerMinute: SIGNAL_MAX_PER_MINUTE,
      stunEndpoints: 2,
      relayFallback: !turnConfigured,
      matchQueue: queueStats.backend,
    },
    users: users.size,
    rooms: rooms.size,
    queues: {
      text: queueStats.text,
      video: queueStats.video,
      backend: queueStats.backend,
    },
    roomList,
    userList,
    economyList,
    coinStats: {
      totalCoinsInSystem: totalCoins,
      uniqueWallets: coinUsers.size
    },
    reports: reports.slice(-20),
    openReportsCount: reports.length,
    blockedIps: Array.from(blockedIps),
    warnedIps: Array.from(warnedIps),
    stats: {
      totalMessages: stats.totalMessages,
      totalConnections: stats.totalConnections,
      uniqueIps: stats.uniqueIps.size,
      uptimeSeconds: Math.floor(process.uptime()),
    },
    statsHistory,
    roomsWithActivity: Array.from(rooms.values()).map((r) => ({
      id: r.id,
      interest: r.interest,
      mode: r.mode,
      sessionType: r.maxSize <= 2 && (r.mode === 'video' || r.mode === 'text') ? '1:1' : 'group',
      participantCount: r.users.size,
      maxSize: r.maxSize,
      createdAt: r.createdAt,
      participants: (r.participants || []).map((p) => {
        const u = users.get(p.socketId);
        const panel = livePanelBySocket.get(p.socketId);
        return {
          socketId: p.socketId,
          nickname: p.nickname,
          country: p.country,
          isCreator: !!p.isCreator,
          ip: u?.ip || null,
          frame: panel?.frame || null,
          frameStale: panel?.stale ?? true,
        };
      }),
      messages: r.messages?.slice(-8) || [],
    })),
    memory: process.memoryUsage(),
  });
});

// Economy Audit Trail for Admin (Activity Logs)
app.get('/api/admin/economy/logs', requireAdmin, async (req, res) => {
  try {
    if (supabase) {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      return res.json({ logs: data || [] });
    }
    // Fallback for local DB
    res.json({ logs: [] });
  } catch (e) {
    res.status(500).json({ error: 'Audit trail offline' });
  }
});

app.post('/api/admin/warn', requireAdmin, (req, res) => {
  const { ip, message } = req.body || {};
  if (!ip) return res.status(400).json({ error: 'IP required' });
  warnedIps.add(ip);
  let count = 0;
  for (const [socketId, user] of users.entries()) {
    if (user.ip === ip) {
      io.to(socketId).emit('content-flagged', { message: message || '⚠️ SYSTEM WARNING: Your behavior has been flagged. Please follow community rules.' });
      count++;
    }
  }
  res.json({ success: true, warned: count });
});

app.post('/api/admin/unwarn', requireAdmin, (req, res) => {
  const { ip } = req.body || {};
  if (ip) warnedIps.delete(ip);
  res.json({ success: true });
});

app.post('/api/admin/block', requireAdmin, (req, res) => {
  const { ip } = req.body || {};
  if (ip) {
    blockedIps.add(ip);
    // Find online users with this IP and boot them
    for (const [socketId, user] of users.entries()) {
      if (user.ip === ip) {
        io.to(socketId).emit('blocked-ip');
        io.sockets.sockets.get(socketId)?.disconnect(true);
      }
    }
  }
  res.json({ success: true, blockedIps: Array.from(blockedIps) });
});

app.post('/api/admin/unblock', requireAdmin, (req, res) => {
  const { ip } = req.body || {};
  if (ip) blockedIps.delete(ip);
  res.json({ success: true, blockedIps: Array.from(blockedIps) });
});

app.post('/api/admin/resolve-report', requireAdmin, (req, res) => {
  const { reportId } = req.body || {};
  const reportIndex = reports.findIndex(r => r.id === reportId);
  if (reportIndex !== -1) reports.splice(reportIndex, 1);
  res.json({ success: true, reports });
});

app.post('/api/admin/announcement', requireAdmin, (req, res) => {
  const { message } = req.body || {};
  if (message) {
    io.emit('system-announcement', { message });
  }
  res.json({ success: true });
});

app.post('/api/admin/content-flagged', requireAdmin, (req, res) => {
  const { ip, message } = req.body || {};
  if (!ip) return res.status(400).json({ error: 'IP required' });
  let count = 0;
  for (const [socketId, user] of users.entries()) {
    if (user.ip === ip) {
      io.to(socketId).emit('content-flagged', { message: message || 'Your content was flagged for review. Please follow community guidelines.' });
      count++;
    }
  }
  res.json({ success: true, notified: count });
});

app.post('/api/admin/killswitch', requireAdmin, (req, res) => {
  let kickCount = 0;
  for (const [socketId] of users.entries()) {
    io.sockets.sockets.get(socketId)?.disconnect(true);
    kickCount++;
  }
  // Clear serverside caches just in case
  void matchQueue.clearAll();
  rooms.clear();
  interestToRoom.clear();
  users.clear();
  userBlocks.clear();
  io.emit('online_count', { count: 0 }); // Update anyone reconnecting
  res.json({ success: true, kicked: kickCount });
});

// Health
app.get('/health', async (req, res) => {
  const qStats = await matchQueue.getStats().catch(() => ({ backend: 'unknown', text: 0, video: 0 }));
  res.json({
    status: 'ok',
    db: supabase ? (supabaseHealthy === false ? 'unavailable' : 'supabase') : 'local',
    version: APP_VERSION,
    uptime: process.uptime(),
    users: users.size,
    rooms: rooms.size,
    matchQueue: qStats.backend,
    waiting: { text: qStats.text, video: qStats.video },
    architecture: {
      edge: 'Cloudflare / WAF (DNS) → HTTPS/WSS',
      gateway: 'Express (API + Socket.IO) · rate limits · gift validation',
      redis: qStats.backend === 'redis' ? 'match · rooms · limits' : 'fallback:memory',
      postgres: supabase ? 'wallet · coins · gifts · users · audit' : 'local_json',
      media: livekitRooms.isConfigured()
        ? 'LiveKit SFU (group video) · WebRTC mesh (1:1)'
        : 'WebRTC mesh (set LIVEKIT_* for group SFU)',
      youtubeLive: isFfmpegAvailable() ? 'ffmpeg-ready' : 'ffmpeg-missing',
      livekit: livekitRooms.statusPayload(),
    },
  });
});

// LiveKit SFU status (no secrets) — group video media plane
app.get('/api/livekit/status', (req, res) => {
  res.json(livekitRooms.statusPayload());
});

opaqueNav.registerOpaqueNav(app, { getClientIp });

// API TURN/ICE — regional UDP-first, then TCP, then TLS
const { buildIceServers, assertRelayCredentialsUsable } = require('./iceServers');
app.get('/api/turn', (req, res) => {
  const qCountry = String(req.query.country || '').trim();
  const qRegion = String(req.query.region || '').trim();
  let country = qCountry;
  if (!country) {
    try {
      const geoip = require('geoip-lite');
      const ip = (req.ip === '::1' ? '127.0.0.1' : req.ip) || '';
      const clean = String(ip).replace(/^::ffff:/, '');
      country = geoip.lookup(clean)?.country || '';
    } catch { /* ignore */ }
  }
  const { iceServers, region, relay } = buildIceServers({ country, region: qRegion });
  res.set('Cache-Control', 'private, max-age=60');
  res.json({ iceServers, region, relay, country: country || null });
});

// COIN SYSTEM API
const COIN_CLAIM_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

app.post('/api/user/credit-age', async (req, res) => {
  try {
    const ip = getClientIp(req);
    await getCoinUser(ip);
  } catch (err) {
    console.warn('[credit-age] bonus credit failed:', err?.message || err);
  }
  res.json({ success: true });
});

/** Voice-wallet key for an HTTP request that carries a live voice session. */
function audioWalletKeyFromReq(req) {
  const token = String(req.headers['x-audio-session'] || '').trim();
  if (!token || !audioIdentity?.sessionFromToken) return null;
  const session = audioIdentity.sessionFromToken(token);
  const key = session?.username ? String(session.username).toLowerCase() : null;
  return key && audioIdentity.getByUsername?.(key) ? key : null;
}

app.get('/api/user/coins', async (req, res) => {
  const ip = getClientIp(req);
  try {
    const user = await getCoinUser(ip);
    const now = Date.now();
    const nextClaim = (Number(user.last_claim) || 0) + COIN_CLAIM_INTERVAL_MS;

    res.json({
      coins: user.coins,
      streak: user.streak,
      canClaim: now >= nextClaim,
      nextClaim: Math.max(0, nextClaim - now),
      registered: !!user.registered,
      activeSeconds: user.active_seconds || 0,
    });
  } catch (e) {
    res.status(500).json({ error: 'Platform sync delayed' });
  }
});

app.post('/api/user/claim', async (req, res) => {
  const ip = getClientIp(req);
  const now = Date.now();
  const waitTime = COIN_CLAIM_INTERVAL_MS;

  try {
    if (!economy?.runLocked || !economy?.applyCredit) {
      return res.status(503).json({ error: 'Economy unavailable' });
    }

    const result = await economy.runLocked(ip, async () => {
      const user = await getCoinUser(ip);
      if (now < (Number(user.last_claim) || 0) + waitTime) {
        return { ok: false, error: 'Too early to claim' };
      }

      const today = new Date().toDateString();
      const yesterday = new Date(now - 86400000).toDateString();
      let streak = Number(user.streak) || 1;
      if (user.last_claim_date === yesterday) streak += 1;
      else if (user.last_claim_date !== today) streak = 1;

      const bonus = streak > 1 ? Math.min((streak - 1) * 5, 50) : 0;
      const payout = 30 + bonus;

      // Signed in to a voice identity? The reward goes to the wallet the
      // navbar shows. The cooldown stays per IP, so this cannot be farmed by
      // switching accounts.
      const audioKey = audioWalletKeyFromReq(req);
      if (audioKey) {
        const credited = await audioIdentity.credit(audioKey, payout, 'daily_claim', { streak, bonus, ip });
        if (!credited.ok) return { ok: false, error: credited.error || 'Claim failed' };
        await updateCoinUser(ip, { last_claim: now, last_claim_date: today, streak });
        return { ok: true, coins: Math.max(0, Number(user.coins) || 0), audioCoins: credited.balance, wallet: 'voice', streak, bonus };
      }
      await updateCoinUser(ip, {
        last_claim: now,
        last_claim_date: today,
        streak,
      });
      const credited = await economy.applyCredit(ip, payout, 'daily_claim', { streak, bonus });
      if (!credited.ok) return { ok: false, error: credited.error || 'Claim failed' };
      return { ok: true, coins: credited.balance, wallet: 'guest', streak, bonus };
    });

    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ coins: result.coins, audioCoins: result.audioCoins, wallet: result.wallet, streak: result.streak, bonus: result.bonus, payout: 30 + (result.bonus || 0) });
  } catch (e) {
    res.status(500).json({ error: 'Claim failed' });
  }
});

/**
 * Nuts history for the wallet the caller sees: the voice wallet when a voice
 * session header is present (authenticated by that session), otherwise the
 * guest wallet of this connection's IP — the same key that wallet uses.
 */
app.get('/api/wallet/history', async (req, res) => {
  try {
    const rl = await infra.rateLimit(`wallet_history:${getClientIp(req)}`, { max: 60, windowMs: 60000 });
    if (rl && rl.ok === false) return res.status(429).json({ ok: false, error: 'Too many requests' });
    const limit = req.query?.limit;
    const before = typeof req.query?.before === 'string' ? req.query.before : null;
    const audioKey = audioWalletKeyFromReq(req);
    if (audioKey) {
      const identity = audioIdentity.getByUsername(audioKey);
      const page = await coinHistory.list(`audio:${audioKey}`, { limit, before });
      return res.json({ ok: true, wallet: 'voice', username: identity?.username || audioKey, balance: Math.max(0, Number(identity?.coins) || 0), ...page });
    }
    if (req.headers['x-audio-session']) {
      return res.status(401).json({ ok: false, error: 'Voice session expired — sign in again.' });
    }
    const ip = getClientIp(req);
    const cUser = await getCoinUser(ip);
    const page = await coinHistory.list(`ip:${ip}`, { limit, before });
    res.json({ ok: true, wallet: 'guest', balance: Math.max(0, Number(cUser?.coins) || 0), ...page });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'History unavailable' });
  }
});

app.post('/api/user/spend', async (req, res) => {
  const ip = getClientIp(req);
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0 || amount > SPEND_MAX_AMOUNT) {
    return res.status(400).json({ error: 'Invalid amount' });
  }
  const reason = String(req.body?.reason || '');
  const price = SPEND_PRICES[reason];
  if (price === undefined) {
    return res.status(400).json({ error: 'Unknown purchase' });
  }
  const charge = Array.isArray(price) ? (price.includes(amount) ? amount : null) : price;
  if (charge == null) {
    return res.status(400).json({ error: 'Invalid amount for this purchase' });
  }
  try {
    if (!economy?.debit) return res.status(503).json({ error: 'Economy unavailable' });
    const result = await economy.debit(ip, charge, `spend_${reason}`, { reason });
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Not enough Nuts' });
    }
    res.json({ success: true, balance: result.balance });
  } catch (e) {
    res.status(500).json({ error: 'Spend failed' });
  }
});

// NVIDIA AI PROXY
app.post('/api/ai/spark', async (req, res) => {
  const { interest } = req.body || {};
  if (!nvidiaAi.isConfigured()) return res.status(503).json({ error: 'AI Service Offline' });
  try {
    const spark = await nvidiaAi.spark(interest);
    res.json({ spark: spark || 'Hello! What is on your mind today?' });
  } catch (err) {
    res.status(500).json({ error: 'AI generation failed' });
  }
});

app.post('/api/ai/reply', async (req, res) => {
  const { lastMessage } = req.body || {};
  if (!nvidiaAi.isConfigured()) return res.status(503).json({ error: 'AI Service Offline' });
  try {
    const replies = await nvidiaAi.quickReplies(lastMessage);
    res.json({ replies });
  } catch (err) {
    res.status(500).json({ error: 'AI reply failed' });
  }
});

app.post('/api/ai/suggest', async (req, res) => {
  if (!nvidiaAi.isConfigured()) return res.status(503).json({ error: 'AI Offline' });
  try {
    const suggestions = await nvidiaAi.suggestTopics();
    res.json({ suggestions });
  } catch (err) {
    res.status(500).json({ error: 'AI failed' });
  }
});

app.post('/api/ai/translate', async (req, res) => {
  const { text } = req.body || {};
  if (!text) return res.json({ translated: '' });
  if (!nvidiaAi.isConfigured()) return res.status(503).json({ error: 'AI Service Offline' });
  try {
    const translated = await nvidiaAi.translate(text);
    res.json({ translated: translated || text });
  } catch (err) {
    res.status(500).json({ error: 'AI translation failed' });
  }
});

// AI ADMIN SYSTEM SUMMARY
app.get('/api/admin/ai/summary', requireAdmin, async (req, res) => {
  if (!nvidiaAi.isConfigured()) return res.json({ summary: 'NVIDIA API Key not configured. AI diagnostics offline.' });

  try {
    const errorSummaries = errorLogs.map(l => `[${l.module}] ${l.message}`).join('\n');
    const reportSummaries = reports.filter(r => !r.resolved).map(r => `[REPORT] ${r.reason} against IP ${r.targetIp}`).join('\n');

    const context = `SYSTEM STATUS:
ERRORS (Last 50):
${errorSummaries || 'None detected.'}

OPEN REPORTS:
${reportSummaries || 'No open community flags.'}

USER STATS:
Current Users: ${users.size}
Server Uptime: ${process.uptime()}s 
`;

    const summary = await nvidiaAi.adminSummary(context);
    res.json({ summary, rawLogs: errorLogs });
  } catch (err) {
    logSystemError('ADMIN_AI', err);
    res.status(500).json({ error: 'AI summary failed' });
  }
});

// AI Moderation Proxy
app.post('/api/ai/moderate', async (req, res) => {
  const { text } = req.body || {};
  if (!text) return res.json({ safe: true, warning: null });

  if (!nvidiaAi.isConfigured()) {
    const badWords = ['hate', 'kill', 'suicide', 'die', 'murder', 'racist', 'nazi'];
    const isBad = badWords.some(w => text.toLowerCase().includes(w));
    return res.json({ safe: !isBad, warning: isBad ? 'Your message contains protected or harmful speech. Please follow our community guidelines.' : null });
  }

  try {
    const result = await nvidiaAi.moderate(text);
    res.json(result);
  } catch (err) {
    res.json({ safe: true });
  }
});




// Duplicate Approve Endpoint Removed to resolve 401 Neural Key Mismatch.
// Using the primary one at line 409 which correctly generates passwords.

// Removed duplicate creator list endpoint; merged into /api/admin/creators above.

// Serve React build when client/dist exists (single-host deploy). Else API-only (Vercel frontend).
const clientBuild = path.join(__dirname, '..', 'client', 'dist');
const clientExists = fs.existsSync(path.join(clientBuild, 'index.html'));
if (clientExists) {
  // Vite fingerprints everything under /assets, so those can be cached for a
  // year — a rebuild changes the filename. Everything else (manifest, icons,
  // service worker) keeps the default revalidate-every-load behaviour.
  app.use('/assets', express.static(path.join(clientBuild, 'assets'), {
    index: false,
    immutable: true,
    maxAge: '1y',
  }));
  app.use(express.static(clientBuild, { index: false }));
}
app.get(/^(?!\/api|\/socket\.io|\/health)/, (req, res, next) => {
  if (clientExists) {
    return res.sendFile(path.join(clientBuild, 'index.html'), (err) => {
      if (err) next();
    });
  }
  const frontendUrl = process.env.FRONTEND_ORIGIN || 'https://helloooo.site';
  const url = frontendUrl.split(',')[0].trim();
  res.redirect(302, url);
});

const server = http.createServer(app);

const io = new Server(server, {
  path: '/socket.io',
  // Same allowlist as HTTP CORS — never fall back to "any origin" in
  // production, and never reject a domain the HTTP API already allows.
  cors: { origin: ALLOWED_ORIGINS, credentials: true },
  // CORS alone does not protect WebSocket upgrades from foreign browser origins.
  allowRequest: (req, done) => {
    const origin = req.headers.origin;
    done(null, ALLOWED_ORIGINS === true || !origin || ALLOWED_ORIGINS.includes(origin));
  },
  pingTimeout: 60000,
  pingInterval: 25000,
  connectTimeout: 45000,
  allowEIO3: true
});

// Channel lookup shared with enhancements (share links) and economy (gift
// membership checks) — filled once audioChannels registers below.
const audioChannelLookup = { get: (_id) => null };

const enhancements = registerEnhancements(app, io, {
  rooms,
  users,
  reports,
  blockedIps,
  sanitize,
  generateId,
  supabase,
  localDb,
  saveLocalDb,
  countryFromIP,
  addUserToRoom,
  removeUserFromRoom,
  saveRating: (payload) => persistence.saveRating(payload),
  getAudioChannel: (id) => audioChannelLookup.get(id),
});

const uniqueFeatures = registerUniqueFeatures(app, io, {
  rooms,
  users,
  reports,
  sanitize,
  countryFromIP,
  persistence,
});

app.get('/api/pro/status', async (req, res) => {
  const ip = getClientIp(req);
  const status = await persistence.getProStatus(ip);
  res.json(status);
});

// Pro codes grant paid features; cap activation attempts per IP so a valid code
// can't be found by brute force (the global 120/min limit is far too loose here).
const proActivateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: { ok: false, error: 'Too many activation attempts. Try again later.' },
  standardHeaders: true,
});
app.post('/api/pro/activate', proActivateLimiter, async (req, res) => {
  const ip = getClientIp(req);
  const code = String(req.body?.code || '').trim();
  if (!code) return res.status(400).json({ ok: false, error: 'Code required' });
  const result = await persistence.activatePro(ip, { code });
  if (!result.ok) return res.status(400).json(result);
  for (const [sid, user] of users.entries()) {
    if (user.ip === ip) {
      io.to(sid).emit('pro-activated', { isPro: true, proUntil: result.proUntil });
    }
  }
  res.json(result);
});

app.post('/api/vibe/session-summary', async (req, res) => {
  const { topics, durationSec } = req.body || {};
  if (!nvidiaAi.isConfigured()) {
    return res.json({ summary: 'friendly social', offline: true });
  }
  const summary = await nvidiaAi.vibeSummary(Array.isArray(topics) ? topics : [], Number(durationSec) || 0);
  res.json({ summary });
});

// ---------------------------------------------------------------------------
// Voice channels, coin race game, economy (gifts/tiers) and moderation.
// Registered in dependency order: moderation -> audio identity -> economy -> audio -> game.
// `isAdminRequest` reuses the same timing-safe key comparison as requireAdmin.
// ---------------------------------------------------------------------------
function isAdminRequest(req) {
  const adminKey = getAdminKey();
  if (!adminKey) return false;
  return safeEqualKeys((req.header('x-admin-key') || '').toString().trim(), adminKey);
}

const moderation = registerModeration(app, io, {
  users,
  blockedIps,
  supabase,
  isAdminRequest,
  sanitize,
  terminateUserSession,
  nvidiaAi,
  ADMIN_ROOM,
});

// Nuts history read model (voice + guest wallets). Reads the existing
// Supabase ledgers; keeps a small local ring as no-DB store and fallback.
const coinHistory = createCoinHistory({ supabase, localDb, saveLocalDb });

const audioIdentity = registerAudioIdentity(app, io, {
  coinHistory,
  saveLocalDb,
  localDb,
  supabase,
  audit: moderation.audit,
  getCreatorForRequest,
});

/** Late-bound market engine (payments register before full wiring). */
const marketRef = { current: null };
/**
 * Late-bound agency tenancy. The gift path needs its commission hook, but the
 * tenancy module needs the market engine for Nuts→INR, which registers after
 * lives. A ref breaks the cycle without reordering the whole file.
 */
const agencyRef = { current: null };

registerPayments(app, {
  persistence,
  blockedIps,
  io,
  users,
  audioIdentity,
  getMarket: () => marketRef.current,
});

economy = registerEconomy(app, io, {
  coinHistory,
  users,
  getCoinUser,
  updateCoinUser,
  supabase,
  saveLocalDb,
  isAdminRequest,
  sanitize,
  audit: moderation.audit,
  getAudioChannel: (id) => audioChannelLookup.get(id),
  rateLimit: (key, opts) => infra.rateLimit(key, opts),
  audioIdentity,
});

audioIdentity.setMigrateGuestWallet?.((ip, key) => economy.wallet.migrateGuestToAudio(ip, key));

// Voice-wallet changes reach every tab of that identity, whatever moved them.
audioIdentity.setBalanceListener?.((usernameKey, identity) => {
  for (const [sid, user] of users.entries()) {
    if (String(user.audioIdentity?.username || '').toLowerCase() !== usernameKey) continue;
    user.audioIdentity = identity;
    io.to(sid).emit('audio-identity:ready', identity);
    io.to(sid).emit('coins-updated', { coins: identity.coins, reason: 'wallet_update', audio: true });
  }
});

const pushNotify = registerPushNotifications(app, {
  supabase,
  localDb,
  saveLocalDb,
  sanitize,
  rateLimit: (key, opts) => infra.rateLimit(key, opts),
  getCreatorForRequest,
  audioIdentity,
});

const audioStore = createAudioStore({ getRedis: () => infra.getRedis?.() || null });

// Forward declaration: the game needs the channel registry, and channels need
// to tear down games when they empty. `raceGame` is assigned just below.
let raceGame = null;

const audioChannels = registerAudioChannels(app, io, {
  users,
  sanitize,
  generateId,
  blockedIps,
  userBlocks,
  isAdminRequest,
  audit: moderation.audit,
  economy,
  audioStore,
  screenText: moderation.screenText,
  onChannelEmpty: (channelId) => {
    raceGame?.destroyForChannel(channelId);
    void infra.clearRoomPresence(channelId);
  },
  onChannelChange: (channel) => {
    if (!channel) return;
    void infra.setRoomPresence(channel.id, {
      kind: 'audio',
      topic: channel.topic,
      members: channel.members?.size || 0,
      speakers: [...(channel.members?.values?.() || [])].filter((m) => m.role !== 'listener').length,
    });
  },
});
audioChannelLookup.get = (id) => audioChannels.getChannel(id);

raceGame = registerRaceGame(app, io, {
  users,
  audioChannels,
  economy,
  isAdminRequest,
  audit: moderation.audit,
});

// Analytics writer for the live tables — buffered, no-op without Supabase.
const livePersistence = createLivePersistence({ supabase });

const socialFollow = registerSocialFollow(app, {
  supabase,
  localDb,
  saveLocalDb,
  audioIdentity,
  getCreatorForRequest,
});

videoPricing.registerVideoPricing(app);

const liveStreams = registerLiveStreams(app, io, {
  users,
  persistence: livePersistence,
  sanitize,
  generateId: () => crypto.randomBytes(8).toString('hex'),
  localDb,
  saveLocalDb,
  supabase,
  audioIdentity,
  getCreatorForRequest,
  getSettings: () => settings,
  socialFollow,
  getMarket: () => marketRef.current,
  // Ping this creator's online followers when they go live. We resolve follower
  // keys from the social graph and emit to any connected socket whose audio
  // identity or creator persona matches.
  notifyFollowers: (creator, payload) => {
    if (!creator?.id) return;
    const targetKey = socialFollow.makeKey('creator', creator.id);
    const followerKeys = new Set(socialFollow.listFollowers(targetKey) || []);
    if (!followerKeys.size) return;
    for (const socket of io.sockets.sockets.values()) {
      const u = users.get(socket.id);
      if (!u) continue;
      const uname = u.audioIdentity?.username ? `audio:${String(u.audioIdentity.username).toLowerCase()}` : null;
      const ckey = (u.isCreator && u.creatorData?.id) ? `creator:${u.creatorData.id}` : null;
      if ((uname && followerKeys.has(uname)) || (ckey && followerKeys.has(ckey))) {
        socket.emit('live:creator-started', payload);
      }
    }
  },
  pushNotify,
  creditCreatorCoins: async (creatorId, amount, details, creatorRow) => {
    const creator = creatorRow || (localDb.creators || []).find((c) => c.id === creatorId);
    if (!creator) return null;
    return creatorSecurity.creditCreatorCoins(supabase, localDb, saveLocalDb, creator, amount, {
      type: 'live_gift',
      details: String(details || ''),
    });
  },
  settleAgencyCommission: (args) => agencyRef.current?.settleCommission?.(args),
  rateLimit: (key, opts) => infra.rateLimit(key, opts),
  // Resolved lazily: Redis connects after this module is registered. With it,
  // live rooms are shared across instances; without it, single-process memory.
  getRedis: () => infra.getRedis?.() || null,
  audit: moderation.audit,
});

const dmChat = registerDmChat(app, io, {
  supabase,
  localDb,
  saveLocalDb,
  sanitize,
  audioIdentity,
  getCreatorForRequest,
  users,
});

const virtualMarket = registerMarketEngine(app, io, {
  supabase,
  localDb,
  saveLocalDb,
  isAdminRequest,
  sanitize,
  audit: moderation.audit,
  emitToAdmins,
});
marketRef.current = virtualMarket;

// Public creator directory: 6-digit ID, score, rank, gifts board, search.
registerCreatorProfile(app, io, {
  supabase,
  localDb,
  saveLocalDb,
  sanitize,
  getCreatorForRequest,
  liveStreams,
  audit: moderation.audit,
});

// Blue badge. Identity checks are opt-in via KYC_MODE (off by default).
registerCreatorKyc(app, io, {
  supabase,
  localDb,
  saveLocalDb,
  sanitize,
  getCreatorForRequest,
  isAdminRequest,
  audit: moderation.audit,
  notifyCreatorAction,
});

// Multi-tenant agencies: rosters, invites, members, mint pool, commissions.
// Registered after the market engine so Nuts→INR quoting is available.
const agencyTenancy = registerAgencyTenancy(app, io, {
  localDb,
  saveLocalDb,
  supabase,
  audioIdentity,
  sanitize,
  audit: moderation.audit,
  getMarket: () => marketRef.current,
  getSuperKey: () => (process.env.AGENCY_ADMIN_KEY || '').trim() || getAdminKey?.() || null,
});
agencyRef.current = agencyTenancy;

/* ---- Admin-only agency management (mint an agency, tune it, rotate keys) ---- */
app.post('/api/admin/agencies', requireAdmin, async (req, res) => {
  const result = await agencyTenancy.createAgency(req.body || {});
  res.status(result.ok ? 200 : 400).json(result);
});

app.get('/api/admin/agencies', requireAdmin, (_req, res) => {
  res.json({ ok: true, agencies: agencyTenancy.listAgencies() });
});

app.get('/api/admin/agencies/:id', requireAdmin, (req, res) => {
  const agency = agencyTenancy.agencyById(req.params.id);
  if (!agency) return res.status(404).json({ error: 'Agency not found' });
  return res.json({
    ok: true,
    agency: agencyTenancy.publicAgency(agency),
    mint: agencyTenancy.mintView(agency),
    members: agencyTenancy.membersOf(agency.id).map(agencyTenancy.publicMember),
    creators: agencyTenancy.rosterOf(agency),
    earnings: agencyTenancy.earningsOf(agency, { limit: 50 }),
  });
});

app.post('/api/admin/agencies/:id', requireAdmin, (req, res) => {
  const result = agencyTenancy.updateAgency(req.params.id, req.body || {});
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/admin/agencies/:id/rotate-key', requireAdmin, async (req, res) => {
  const result = await agencyTenancy.rotateKey(req.params.id);
  res.status(result.ok ? 200 : 404).json(result);
});

registerAgency(app, io, {
  settings,
  localDb,
  saveLocalDb,
  supabase,
  isAdminRequest,
  getAdminKey,
  agencyTenancy,
  liveStreams,
  applyCreatorStatus,
  applyCreatorStatusBulk,
  creatorApprovalDeps: () => ({
    supabase,
    localDb,
    saveLocalDb,
    sanitize,
    notifyCreatorAction,
    emitToCreator,
    emitToAdmins,
    creatorEmail,
    audit: moderation.audit,
    io,
  }),
  audioChannels: {
    ...audioChannels,
    listForAdmin: () => {
      try {
        return [...(audioChannels.channels?.values?.() || [])].map((c) =>
          audioChannels.publicChannel ? audioChannels.publicChannel(c) : { id: c.id, topic: c.topic, members: c.members?.size }
        );
      } catch {
        return [];
      }
    },
  },
  audioIdentity,
  audit: moderation.audit,
});

// API 404 fallback — must be after registerEnhancements (rooms/public, creators, etc.)
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Central error handler — must be registered after all routes/middleware.
// Catches synchronous throws and next(err) so routes never leak stack traces.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  logSystemError('EXPRESS', err, { method: req.method, url: req.originalUrl });
  if (res.headersSent) return;
  const status = Number(err?.status) || (err?.type === 'entity.parse.failed' ? 400 : 500);
  res.status(status).json({ error: status === 400 ? 'Bad request' : 'Internal server error' });
});

// Per-socket rate limit for signaling (WebRTC offer/answer/ICE bursts)
const signalCount = new Map();
const rateLimitNotifyAt = new Map();
function isSignalRateLimited(socketId, socket) {
  const now = Date.now();
  const entry = signalCount.get(socketId) || { count: 0, reset: now + 60000 };
  if (now > entry.reset) {
    entry.count = 0;
    entry.reset = now + 60000;
  }
  entry.count++;
  signalCount.set(socketId, entry);
  if (entry.count > SIGNAL_MAX_PER_MINUTE) {
    const last = rateLimitNotifyAt.get(socketId) || 0;
    if (now - last > 12000 && socket) {
      rateLimitNotifyAt.set(socketId, now);
      socket.emit('signal-rate-limited', {
        message: 'WebRTC signaling rate limit reached. Pause a moment and try again.',
        retryAfterMs: 60000,
      });
    }
    return true;
  }
  return false;
}

io.on('connection', (socket) => {
  const userId = generateId('usr');
  const ip = clientIp.socketClientIp(socket);
  const country = countryFromIP(ip);

  stats.totalConnections++;
  stats.uniqueIps.add(ip);

  if (settings.maintenanceMode) {
    socket.emit('system-maintenance', { message: 'Helloooo is currently undergoing scheduled maintenance. Please check back later!' });
    return socket.disconnect(true);
  }

  if (blockedIps.has(ip)) {
    socket.emit('blocked-ip', { message: 'Your IP has been blocked. Please pay to unblock.' });
    socket.disconnect(true);
    return;
  }

  // Handshake-supplied, so it is present before any event handler runs. Shape
  // is validated rather than trusted: it is client-provided, and a long or
  // weird value would otherwise flow into map keys and logs.
  const rawHandle = String(socket.handshake?.auth?.deviceHandle || '');
  const deviceHandle = /^[0-9a-f]{32}$/.test(rawHandle) ? rawHandle : null;

  users.set(socket.id, {
    id: userId,
    ip,
    deviceHandle,
    country,
    region: country,
    language: null,
    nickname: 'Anonymous',
    rooms: new Set(),
    isCreator: false,
    creatorData: null
  });

  enhancements.attachSocketHandlers(socket, ip);
  uniqueFeatures.attachSocketHandlers(socket, ip);
  moderation.attachSocketHandlers(socket, ip);
  economy.attachSocketHandlers(socket, ip);
  audioIdentity.attachSocketHandlers(socket, ip, users);
  audioChannels.attachSocketHandlers(socket, ip);
  raceGame.attachSocketHandlers(socket, ip);
  liveStreams.attachSocketHandlers(socket);
  dmChat.attachSocketHandlers(socket);
  videoPricing.attachSocketHandlers(socket, {
    io,
    rooms,
    users,
    economy,
    socialFollow,
    sanitize,
    ip,
  });
  virtualMarket.attachSocketHandlers(socket);

  // Uniform handler registration: wraps every handler in try/catch so a failing
  // async handler logs and emits `error` instead of an unhandled rejection.
  const on = (eventName, fn) => socket.on(eventName, wrapSocketHandler(socket, eventName, fn));
  /** The wallet this socket sees: voice wallet when signed in, else the guest (IP) wallet. */
  const walletCtx = () => economy.wallet.ctxFromSocket(socket.id, ip);

  // Bind approved creator session to this socket (Lives / voice / video).
  on('creator:auth', async (data, ack) => {
    const userData = users.get(socket.id);
    if (!userData) {
      if (typeof ack === 'function') ack({ ok: false, error: 'No socket user' });
      return;
    }
    await resolveCreatorIdentity(userData, {
      creatorToken: data?.creatorToken || data?.creatorSession || data?.token,
      referralCode: data?.referralCode,
    }, ip);
    if (userData.isCreator) {
      socket.emit('creator:ready', {
        handle: userData.nickname,
        isCreator: true,
      });
      if (typeof ack === 'function') {
        ack({ ok: true, handle: userData.nickname, isCreator: true });
      }
    } else if (typeof ack === 'function') {
      ack({ ok: false, error: 'Creator session invalid or not approved' });
    }
  });

  // Per-socket pacing state for accumulate-activity heartbeats.
  let lastActivityAcceptedAt = 0;

  // Admin sockets authenticate with the admin key and join a private room so
  // privileged events (new applications, admin notifications) are never broadcast.
  on('admin-auth', (data) => {
    const adminKey = getAdminKey();
    if (!adminKey) return;
    if (safeEqualKeys(data?.adminKey, adminKey)) {
      socket.join(ADMIN_ROOM);
      socket.emit('admin-auth-ok', { ok: true });
    }
  });

  // Leave any group-room waiting queues (client emits when cancelling queue UI).
  on('cancel-group-queue', () => {
    for (const [key, q] of groupQueues.entries()) {
      groupQueues.set(key, q.filter((e) => e.socketId !== socket.id));
    }
  });

  (async () => {
    // Never promote a socket to creator from IP / same Wi‑Fi. Only creator:auth
    // (session token on THIS device) can set isCreator. That is what lets a
    // second phone on the same network watch a live instead of becoming host.
    const u = users.get(socket.id);
    const finalNick = u?.nickname || 'Anonymous';
    const coinData = await getCoinUser(ip);
    const proStatus = await persistence.getProStatus(ip);
    socket.emit('connected', {
      userId,
      nickname: finalNick,
      isCreator: false,
      country,
      coins: coinData.coins || 0,
      registered: !!coinData.registered,
      activeSeconds: coinData.active_seconds || 0,
      isPro: proStatus.isPro,
      subscription: proStatus.subscription,
      proUntil: proStatus.proUntil || null,
      settings: {
        adsEnabled: settings.adsEnabled,
        allowDevTools: settings.allowDevTools,
        adScripts: { ...settings.adScripts },
      },
    });

    emitOnlineCount();
  })();

  on('list-group-rooms', (data) => {
    const { mode } = data || {}; // 'group_video' or 'group_text'
    const available = [];
    for (const [rid, room] of rooms.entries()) {
      if ((!mode || room.mode === mode) && (room.mode === 'group_video' || room.mode === 'group_text') && !room.isPrivate) {
        available.push({
          id: room.id,
          interest: room.interest,
          mode: room.mode,
          participantCount: room.users.size,
          maxSize: room.maxSize,
          isFull: room.users.size >= room.maxSize,
          queueLength: (groupQueues.get(room.interestKey) || []).length,
          branded: !!room.branded,
          roomTitle: room.roomTitle || null,
          creatorHost: room.creatorHost || null,
          entryFee: videoPricing.effectiveEntryFee(room),
        });
      }
    }
    socket.emit('group-rooms-list', { rooms: available });
  });

  on('report-user', (data) => {
    let targetIp = 'unknown';
    const targetSid = data?.targetSocketId;
    if (targetSid && users.has(targetSid)) {
      targetIp = users.get(targetSid).ip || 'unknown';
    } else {
      for (const [, room] of rooms) {
        if (!room.users.has(socket.id)) continue;
        for (const pt of room.participants) {
          if (pt.socketId === socket.id) continue;
          const opponentData = users.get(pt.socketId);
          if (opponentData) {
            targetIp = opponentData.ip || targetIp;
            break;
          }
        }
        if (targetIp !== 'unknown') break;
      }
    }
    const reason = sanitize(String(data?.reason || 'unspecified'), 120);
    reports.push({
      id: generateId('rpt'),
      reporterIp: ip,
      targetIp,
      reason,
      timestamp: Date.now()
    });
    persistence.saveReport(reports[reports.length - 1]).catch(() => {});
    uniqueFeatures.adjustTrust(ip, -2);
    if (targetIp && targetIp !== 'unknown') uniqueFeatures.adjustTrust(targetIp, -8);

    // The part that actually protects anyone: enough DISTINCT reporters inside
    // the window and the target stops being handed new strangers.
    const targetUser = targetSid ? users.get(targetSid) : null;
    const targetKey = identityKeyFor(targetUser) || (targetIp !== 'unknown' ? `ip:${targetIp}` : '');
    const reporterKey = identityKeyFor(users.get(socket.id)) || `ip:${ip}`;
    if (targetKey) {
      try { matchSafety.report(targetKey, reporterKey, reason); } catch (e) {
        console.warn('[safety] report failed:', e.message);
      }
    }

    if (data?.block && targetKey && targetKey !== reporterKey) {
      addPersonalBlock(reporterKey, targetKey);
      if (targetIp && targetIp !== 'unknown') audioChannels.kickByIp?.(targetIp, 'blocked');
    }
  });

  on('block-user', (data) => {
    let targetIp = null;
    let targetUserForBlock = null;
    if (data?.targetSocketId) {
      const u = users.get(data.targetSocketId);
      if (u) { targetIp = u.ip; targetUserForBlock = u; }
    }
    if (!targetIp) {
      for (const [, room] of rooms) {
        if (room.users.has(socket.id)) {
          for (const pt of room.participants) {
            if (pt.socketId !== socket.id) {
              const opp = users.get(pt.socketId);
              if (opp) { targetIp = opp.ip; targetUserForBlock = opp; break; }
            }
          }
          if (targetIp) break;
        }
      }
    }
    const blockerKey = identityKeyFor(users.get(socket.id)) || `ip:${ip}`;
    const blockTargetKey = identityKeyFor(targetUserForBlock)
      || (targetIp && targetIp !== ip ? `ip:${targetIp}` : '');
    if (blockTargetKey && blockTargetKey !== blockerKey) {
      addPersonalBlock(blockerKey, blockTargetKey);
      if (targetIp && targetIp !== ip) audioChannels.kickByIp?.(targetIp, 'blocked');
    }
  });

  // Find partner for 1:1 text or video (Redis queue or in-memory fallback)
  on('find-partner', async (data) => {
    const userData = users.get(socket.id);
    if (!userData) return;

    // Searching is the one socket event a client can loop on for free, and
    // every call costs a queue round trip. Unthrottled it is both a cheap DoS
    // and the fastest way to enumerate everyone online. The allowance is well
    // above what a person skipping hard can produce by hand.
    const searchKey = identityKeyFor(userData) || `ip:${ip}`;
    const searchLimit = await infra.rateLimit(`find:${searchKey}`, {
      windowMs: FIND_PARTNER_WINDOW_MS,
      max: FIND_PARTNER_MAX,
    });
    if (!searchLimit.ok) {
      socket.emit('find-throttled', {
        message: 'Slow down a moment — too many searches in a row.',
        retryAfterMs: FIND_PARTNER_WINDOW_MS,
      });
      return;
    }

    // Someone strangers keep reporting is not handed new strangers. They are
    // not thrown off the site: an existing conversation is untouched, and they
    // can still read, top up and reach support.
    const suspension = matchSafety.statusOf(searchKey);
    if (suspension.suspended) {
      socket.emit('match-suspended', {
        secondsLeft: suspension.secondsLeft,
        strikes: suspension.strikes,
        message: 'Matching is paused on this device after reports from other people.',
      });
      return;
    }

    await resolveCreatorIdentity(userData, data, ip);
    const mode = data?.mode === 'video' ? 'video' : 'text';
    const interest = sanitize(String(data?.interest || 'general').toLowerCase(), 30) || 'general';
    const nickname = userData.isCreator
      ? sanitize(userData.nickname || userData.creatorData?.handle_name || 'Creator', 30)
      : sanitize(data?.nickname || userData.nickname || 'Anonymous', 30);
    const region = sanitize(String(data?.region || userData.country || ''), 10);
    const language = sanitize(String(data?.language || ''), 20);
    const conversationMode = sanitize(String(data?.conversationMode || 'free'), 30);
    const topicContract = sanitize(String(data?.topicContract || ''), 40);
    userData.nickname = nickname;
    userData.region = region;
    userData.language = language;
    videoPricing.ensureAnonHandle(userData);

    const gender = videoPricing.normalizeGender(data?.gender);
    const matchGender = videoPricing.normalizeGender(data?.matchGender);
    if (gender) userData.gender = gender;

    const proStatus = await persistence.getProStatus(ip);
    const reconnectToUserId = data?.reconnectToUserId
      ? sanitize(String(data.reconnectToUserId), 64)
      : null;
    const matchCountryOnly = !!data?.matchCountryOnly;
    const matchRegionOnly = !!data?.matchRegionOnly;
    const filterQuote = videoPricing.filterCost({
      matchGender,
      matchCountryOnly,
      matchRegionOnly,
      reconnectToUserId,
      isPro: !!proStatus.isPro,
    });
    if (filterQuote.coins > 0) {
      const ctx = economy.wallet.ctxFromSocket(socket.id, ip);
      const bal = await economy.wallet.getBalance(ctx);
      if (bal < filterQuote.coins) {
        socket.emit('video:need-coins', {
          message: `Those match options cost ${filterQuote.coins} Nuts.`,
          needCoins: filterQuote.coins,
          balance: bal,
          items: filterQuote.items,
          canContinueFree: true,
        });
        return;
      }
    }

    if (userData.rooms && userData.rooms.size > 0) {
      for (const rid of [...userData.rooms]) {
        const room = rooms.get(rid);
        userData.rooms.delete(rid);
        try { socket.leave(rid); } catch { /* ignore */ }
        if (room && room.users.has(socket.id)) {
          removeUserFromRoom(socket.id, rid, io);
        }
      }
    }

    const myKey = identityKeyFor(userData) || `ip:${ip}`;
    const myBlocks = userBlocks.get(myKey);
    const baseCanMatch = (e) => {
      if (e.socketId === socket.id) return false;
      const otherUser = users.get(e.socketId);
      const otherIp = otherUser?.ip || e.userData?.ip;
      if (!otherIp || blockedIps.has(otherIp)) return false;

      const otherKey = identityKeyFor(otherUser)
        || (e.userData?.deviceHandle ? `d:${e.userData.deviceHandle}` : `ip:${otherIp}`);

      // Blocking is symmetric: neither of us should be handed the other.
      if (myBlocks && myBlocks.has(otherKey)) return false;
      if (userBlocks.get(otherKey)?.has(myKey)) return false;

      // Somebody strangers keep reporting stops being handed to new strangers.
      // Checked here as well as at entry, because they may already be sitting
      // in the queue from before the suspension started.
      if (matchSafety.isSuspended(otherKey)) return false;

      return true;
    };

    const canMatch = (e) => {
      if (!baseCanMatch(e)) return false;
      const otherUser = users.get(e.socketId);
      const otherCountry = otherUser?.country || e.userData?.country;
      const otherRegion = otherUser?.region || e.region || e.userData?.country;
      if (matchCountryOnly && otherCountry !== userData.country) return false;
      if (matchRegionOnly && otherRegion !== region) return false;
      const otherGender = otherUser?.gender || e.userData?.gender || e.gender;
      const otherWantGender = e.matchGender || e.userData?.matchGender;
      if (!videoPricing.gendersCompatible(userData.gender, matchGender, otherGender, otherWantGender)) {
        return false;
      }

      const otherId = e.userData?.id || otherUser?.id;
      if (reconnectToUserId) return otherId === reconnectToUserId;
      if (e.reconnectToUserId) return e.reconnectToUserId === userData.id;

      const sw = userData.skipWindow;
      const otherSw = e.userData?.skipWindow || otherUser?.skipWindow;
      if (sw?.partnerId && otherId && sw.partnerId === otherId && Date.now() < sw.until) {
        if (otherSw?.partnerId === userData.id && Date.now() < otherSw.until) return true;
        return false;
      }
      if (otherSw?.partnerId === userData.id && Date.now() < otherSw.until) return false;

      return true;
    };

    const isAvailable = (e) => {
      const ud = users.get(e.socketId);
      if (!ud || !io.sockets.sockets.get(e.socketId)) return false;
      if (ud.rooms && ud.rooms.size > 0) return false;
      return true;
    };

    const repFn = (otherIp) => persistence.getReputationBoost(otherIp);
    const interests = parseInterests(data, interest, sanitize);
    const entry = {
      socketId: socket.id,
      // Breaks score ties in favour of whoever has waited longest.
      enqueuedAt: Date.now(),
      userData,
      interest,
      interests,
      region,
      language,
      conversationMode,
      topicContract,
      matchCountryOnly,
      matchRegionOnly,
      reconnectToUserId,
      gender: userData.gender || gender,
      matchGender,
      filterCostSnapshot: filterQuote,
    };

    const result = await matchQueue.findOrEnqueue({
      mode,
      entry,
      isCreator: !!userData.isCreator,
      canMatch,
      isAvailable,
      pickSmartMatch: enhancements.pickSmartMatch,
      interest,
      region,
      language,
      repFn,
    });

    if (result.status === 'matched' && result.match) {
      const match = result.match;
      const otherData = users.get(match.socketId);
      const otherSocket = io.sockets.sockets.get(match.socketId);
      if (!otherData || !otherSocket) {
        await matchQueue.findOrEnqueue({
          mode,
          entry,
          isCreator: !!userData.isCreator,
          canMatch,
          isAvailable,
          pickSmartMatch: enhancements.pickSmartMatch,
          interest,
          region,
          language,
          repFn,
        });
        socket.emit('waiting-for-partner', { mode, interest });
        return;
      }

      const room = createRoom(interest, mode, socket.id, { id: userData.id, nickname: userData.nickname, country: userData.country, isCreator: userData.isCreator }, PAIR_MAX);
      uniqueFeatures.enrichPartnerMatch(room, socket.id, data);
      addUserToRoom(room, match.socketId, { id: otherData.id, nickname: otherData.nickname, country: otherData.country, isCreator: otherData.isCreator });
      userData.rooms.add(room.id);
      otherData.rooms.add(room.id);
      socket.join(room.id);
      otherSocket.join(room.id);

      if (filterQuote.coins > 0) {
        const spend = await videoPricing.chargeIfNeeded(
          economy.wallet,
          economy.wallet.ctxFromSocket(socket.id, ip),
          filterQuote,
          'video_match_filters',
          { roomId: room.id },
        );
        if (!spend.ok) {
          socket.emit('video:need-coins', {
            message: spend.error || 'Not enough Nuts for those filters.',
            needCoins: spend.needCoins,
            balance: spend.balance,
            items: spend.items,
            canContinueFree: true,
          });
        }
      }
      const otherQuote = match.filterCostSnapshot || videoPricing.filterCost({
        matchGender: match.matchGender,
        matchCountryOnly: match.matchCountryOnly,
        matchRegionOnly: match.matchRegionOnly,
        reconnectToUserId: match.reconnectToUserId,
        isPro: (await persistence.getProStatus(otherData.ip)).isPro,
      });
      if (otherQuote.coins > 0) {
        await videoPricing.chargeIfNeeded(
          economy.wallet,
          economy.wallet.ctxFromSocket(match.socketId, otherData.ip),
          otherQuote,
          'video_match_filters',
          { roomId: room.id },
        );
      }

      videoPricing.bumpCreatorStats(userData, 'matches');
      videoPricing.bumpCreatorStats(otherData, 'matches');

      const myLimit = videoPricing.sessionLimitSeconds({ isPro: !!proStatus.isPro });
      const otherLimit = videoPricing.sessionLimitSeconds({
        isPro: (await persistence.getProStatus(otherData.ip)).isPro,
      });
      const videoSession = mode === 'video'
        ? videoPricing.startVideoSession(room, {
          unlimited: myLimit == null || otherLimit == null,
          freeSeconds: myLimit == null || otherLimit == null
            ? null
            : Math.max(myLimit, otherLimit),
          io,
        })
        : { unlimited: true, remainingSeconds: null, paused: false, endsAt: null };

      const myPeer = isAnonVideoMode(mode)
        ? publicVideoPeer(socket.id, userData)
        : { socketId: socket.id, userId: userData.id, nickname: userData.nickname, country: userData.country, isCreator: userData.isCreator };
      const otherPeer = isAnonVideoMode(mode)
        ? publicVideoPeer(match.socketId, otherData)
        : { socketId: match.socketId, userId: otherData.id, nickname: otherData.nickname, country: otherData.country, isCreator: otherData.isCreator };

      userData.lastPartnerUserId = otherData.id;
      otherData.lastPartnerUserId = userData.id;

      const sessionConfig = uniqueFeatures.emitSessionConfig(room.id);
      const theirInterests = match.interests?.length
        ? match.interests
        : parseInterests({ interests: [match.interest] }, match.interest, sanitize);
      const sharedInterests = computeSharedInterests(interests, theirInterests, interest);
      const mutualSkipReconnect = !!(
        userData.skipWindow?.partnerId === otherData.id
        && otherData.skipWindow?.partnerId === userData.id
        && Date.now() < (userData.skipWindow?.until || 0)
        && Date.now() < (otherData.skipWindow?.until || 0)
      );
      const foundPayload = { roomId: room.id, sessionConfig, sharedInterests, mutualSkipReconnect, videoSession };
      socket.emit('partner-found', { ...foundPayload, peer: otherPeer, country: userData.country });
      otherSocket.emit('partner-found', { ...foundPayload, peer: myPeer, country: otherData.country });

      const reconnectToken = enhancements.issueReconnectToken(socket.id, { roomId: room.id, nickname: userData.nickname, mode });
      socket.emit('reconnect-token', { token: reconnectToken });
      const otherToken = enhancements.issueReconnectToken(match.socketId, { roomId: room.id, nickname: otherData.nickname, mode });
      otherSocket.emit('reconnect-token', { token: otherToken });

      if (!isAnonVideoMode(mode) && userData.isCreator) {
        pushRoomChatMessage(room, buildCreatorIntroMessage(room.id, socket.id, userData));
      }
      if (!isAnonVideoMode(mode) && otherData.isCreator) {
        pushRoomChatMessage(room, buildCreatorIntroMessage(room.id, match.socketId, otherData));
      }

      const history = room.messages || [];
      socket.emit('chat-history', { roomId: room.id, messages: history });
      otherSocket.emit('chat-history', { roomId: room.id, messages: history });
    } else {
      socket.emit('waiting-for-partner', { mode, interest });
    }
  });

  on('cancel-find-partner', () => {
    void matchQueue.removeFromQueues(socket.id);
  });

  // Join group by interest (find or create room, max 4)
  on('join-group-by-topics', async (data) => {
    const userData = users.get(socket.id);
    if (!userData) return;

    // Group video hands you strangers just like 1:1 does, so the same pause
    // applies. Gating only find-partner would have left the whole suspension
    // one tab away from being pointless.
    const joinKey = identityKeyFor(userData) || `ip:${ip}`;
    const joinSuspension = matchSafety.statusOf(joinKey);
    if (joinSuspension.suspended) {
      socket.emit('match-suspended', {
        secondsLeft: joinSuspension.secondsLeft,
        strikes: joinSuspension.strikes,
        message: 'Matching is paused on this device after reports from other people.',
      });
      return;
    }

    const interest = sanitize(String(data?.interest || '').toLowerCase(), 30) || 'general';
    const mode = data?.mode === 'group_text' ? 'group_text' : 'group_video';
    const nickname = sanitize(data?.nickname || 'Anonymous', 30);
    userData.nickname = nickname;
    // Topics are not identity — they are the thing the person chose to be
    // matched on — so they travel with the peer and the client can show what
    // two people have in common without a per-recipient broadcast.
    userData.interests = parseInterests(data, interest, sanitize);

    const myBlocks = userBlocks.get(joinKey);
    const canJoinRoom = (r) => {
      for (const p of r.participants) {
        const other = users.get(p.socketId);
        const otherIp = other?.ip;
        if (!otherIp || blockedIps.has(otherIp)) return false;
        const otherKey = identityKeyFor(other) || `ip:${otherIp}`;
        if (myBlocks && myBlocks.has(otherKey)) return false;
        if (userBlocks.get(otherKey)?.has(joinKey)) return false;
        // Don't drop somebody into a pod with a suspended stranger.
        if (matchSafety.isSuspended(otherKey)) return false;
      }
      return true;
    };

    const key = interestKey(interest, mode);
    let room = getRoomByInterestKey(key, true); // Get it even if full

    // If the pod for this interest is full, spill into a fresh room with this user as host
    // (interestToRoom updates to the new room so the next joiners land there).
    let preferFreshPod = false;
    if (room && room.users.size >= room.maxSize) {
      preferFreshPod = true;
      room = null;
    }

    if (room && !canJoinRoom(room)) room = null;
    if (!room && !preferFreshPod) {
      room = getAnyRoomByMode(mode);
      if (room && !canJoinRoom(room)) room = null;
    }
    videoPricing.ensureAnonHandle(userData);

    if (!room) {
      const trending = ['movies', 'music', 'gaming', 'coding', 'anime', 'travel', 'food', 'art', 'fitness', 'tech'];
      const finalInterest = (interest || 'general').trim().toLowerCase() === 'general' ? trending[Math.floor(Math.random() * trending.length)] : interest;
      const wantPrivate = mode === 'group_video' && !!data?.isPrivate;
      const wantBranded = mode === 'group_video' && !!userData.isCreator && !!data?.branded;
      const requestedSize = data?.maxSize != null ? data.maxSize : videoPricing.freeGroupMaxSize(!!userData.isCreator);
      const maxSize = mode === 'group_video'
        ? videoPricing.groupRoomMaxSize(requestedSize, !!userData.isCreator)
        : GROUP_MAX;
      const createCost = mode === 'group_video'
        ? videoPricing.groupCreateCost({ maxSize, isPrivate: wantPrivate, isCreator: !!userData.isCreator })
        : { coins: 0 };
      if (createCost.coins > 0) {
        const spend = await videoPricing.chargeIfNeeded(
          economy.wallet,
          economy.wallet.ctxFromSocket(socket.id, ip),
          createCost,
          'group_video_create',
          { interest: finalInterest },
        );
        if (!spend.ok) {
          socket.emit('video:need-coins', {
            message: spend.error || 'Not enough Nuts to open that room.',
            needCoins: spend.needCoins,
            balance: spend.balance,
            items: spend.items,
          });
          return;
        }
      }
      room = createRoom(finalInterest, mode, socket.id, { id: userData.id, nickname: userData.nickname, country: userData.country, isCreator: userData.isCreator }, maxSize, {
        isPrivate: wantPrivate,
        entryFee: videoPricing.assertEntryFee(data?.entryFee),
        branded: wantBranded,
        roomTitle: wantBranded ? sanitize(String(data?.roomTitle || finalInterest), 40) : null,
        creatorHost: wantBranded ? {
          handle: sanitize(String(userData.creatorData?.handle_name || userData.nickname || 'Creator'), 30),
          id: userData.creatorData?.id || null,
        } : null,
      });
      videoPricing.bumpCreatorStats(userData, 'matches');
    } else {
      const fee = mode === 'group_video' ? videoPricing.effectiveEntryFee(room) : 0;
      if (fee > 0) {
        const spend = await videoPricing.chargeIfNeeded(
          economy.wallet,
          economy.wallet.ctxFromSocket(socket.id, ip),
          { coins: fee, items: [{ id: 'entry', coins: fee }] },
          'group_video_entry',
          { roomId: room.id },
        );
        if (!spend.ok) {
          socket.emit('video:need-coins', {
            message: `This room costs ${fee} Nuts to enter.`,
            needCoins: spend.needCoins || fee,
            balance: spend.balance,
          });
          return;
        }
      }
      const added = addUserToRoom(room, socket.id, { id: userData.id, nickname: userData.nickname, country: userData.country, isCreator: userData.isCreator });
      if (!added) {
        // Charged but the last seat went first — give the entry fee back.
        if (fee > 0) {
          await economy.wallet.credit(economy.wallet.ctxFromSocket(socket.id, ip), fee, 'group_video_entry_refund', { roomId: room.id, reason: 'room_full' });
        }
        socket.emit('room-full', { message: 'Room is full. Try again.' });
        return;
      }
      // The host is paid only once the guest is really in the room.
      if (fee > 0) {
        const hostShare = Math.floor(fee * videoPricing.getVideoPricing().groupVideo.hostEntryShare);
        if (hostShare > 0 && room.hostId && room.hostId !== socket.id) {
          const host = users.get(room.hostId);
          if (host) {
            await economy.wallet.credit(
              economy.wallet.ctxFromSocket(room.hostId, host.ip),
              hostShare,
              'group_video_entry_host',
              { roomId: room.id },
            );
          }
        }
      }
    }

    userData.rooms.add(room.id);
    socket.join(room.id);

    const peers = mapRoomPeersPublic(room, socket.id);

    socket.emit('group-joined', {
      roomId: room.id,
      mode,
      interest: room.interest,
      participantCount: room.users.size,
      country: userData.country,
      isPrivate: !!room.isPrivate,
      maxSize: room.maxSize,
      branded: !!room.branded,
      roomTitle: room.roomTitle || null,
      creatorHost: room.creatorHost || null,
      entryFee: videoPricing.effectiveEntryFee(room),
      sfu: livekitRooms.isConfigured() && mode === 'group_video' && !room.sfuFallback
        ? { enabled: true, provider: 'livekit', url: livekitRooms.publicUrl() }
        : { enabled: false },
    });
    const groupReconnect = enhancements.issueReconnectToken(socket.id, { roomId: room.id, nickname: userData.nickname, mode });
    socket.emit('reconnect-token', { token: groupReconnect });
    socket.emit('existing-peers', { roomId: room.id, peers, total: peers.length });
    socket.emit('chat-history', { roomId: room.id, messages: (room.messages || []).slice(-MESSAGE_HISTORY) });

    socket.to(room.id).emit('user-joined', {
      roomId: room.id,
      socketId: socket.id,
      userId: isAnonVideoMode(mode) ? undefined : userData.id,
      nickname: isAnonVideoMode(mode) ? 'Anonymous' : userData.nickname,
      country: userData.country,
      interests: userData.interests || [],
      isCreator: !!userData.isCreator,
      creatorBadge: !!userData.isCreator,
      creatorHandle: userData.revealCreator
        ? sanitize(String(userData.creatorData?.handle_name || userData.nickname || 'Creator'), 30)
        : undefined,
      participantCount: room.users.size,
    });
  });

  on('join-specific-group', async (data) => {
    const userData = users.get(socket.id);
    if (!userData) return;
    const { roomId, nickname } = data || {};
    if (!roomId) return socket.emit('error', { message: 'Room ID required' });
    userData.nickname = sanitize(nickname || 'Anonymous', 30);

    const room = rooms.get(roomId);
    if (!room) return socket.emit('room-full', { message: 'Room not found or expired.' });
    if (room.mode !== 'group_video' && room.mode !== 'group_text') return socket.emit('room-full', { message: 'Invalid room mode.' });

    videoPricing.ensureAnonHandle(userData);
    const joinKey = identityKeyFor(userData) || `ip:${ip}`;
    const myBlocks = userBlocks.get(joinKey);
    for (const p of room.participants) {
      const other = users.get(p.socketId);
      const otherIp = other?.ip;
      if (!otherIp || blockedIps.has(otherIp)) return socket.emit('error', { message: 'Cannot join this room.' });
      const otherKey = identityKeyFor(other) || `ip:${otherIp}`;
      if (myBlocks && myBlocks.has(otherKey)) return socket.emit('error', { message: 'Cannot join this room.' });
      if (userBlocks.get(otherKey)?.has(joinKey)) return socket.emit('error', { message: 'Cannot join this room.' });
    }

    const fee = room.mode === 'group_video' ? videoPricing.effectiveEntryFee(room) : 0;
    if (fee > 0) {
      const spend = await videoPricing.chargeIfNeeded(
        economy.wallet,
        economy.wallet.ctxFromSocket(socket.id, ip),
        { coins: fee, items: [{ id: 'entry', coins: fee }] },
        'group_video_entry',
        { roomId: room.id },
      );
      if (!spend.ok) {
        return socket.emit('video:need-coins', {
          message: `This room costs ${fee} Nuts to enter.`,
          needCoins: spend.needCoins || fee,
          balance: spend.balance,
        });
      }
    }

    const added = addUserToRoom(room, socket.id, { id: userData.id, nickname: userData.nickname, country: userData.country, isCreator: userData.isCreator });
    if (!added) {
      const key = room.interestKey;
      if (key) {
        if (!groupQueues.has(key)) groupQueues.set(key, []);
        const q = groupQueues.get(key);
        q.push({ socketId: socket.id, userData: { id: userData.id, nickname: userData.nickname, country: userData.country, rooms: userData.rooms, isCreator: userData.isCreator } });
        socket.emit('waiting-in-group-queue', { queuePosition: q.length, interest: room.interest });
        return;
      }
      return socket.emit('room-full', { message: 'Room is full.' });
    }

    userData.rooms.add(room.id);
    socket.join(room.id);

    const peers = mapRoomPeersPublic(room, socket.id);

    socket.emit('group-joined', {
      roomId: room.id,
      mode: room.mode,
      interest: room.interest,
      participantCount: room.users.size,
      country: userData.country,
      isPrivate: !!room.isPrivate,
      maxSize: room.maxSize,
      branded: !!room.branded,
      roomTitle: room.roomTitle || null,
      creatorHost: room.creatorHost || null,
      entryFee: videoPricing.effectiveEntryFee(room),
      sfu: livekitRooms.isConfigured() && room.mode === 'group_video' && !room.sfuFallback
        ? { enabled: true, provider: 'livekit', url: livekitRooms.publicUrl() }
        : { enabled: false },
    });
    const joinReconnect = enhancements.issueReconnectToken(socket.id, { roomId: room.id, nickname: userData.nickname, mode: room.mode });
    socket.emit('reconnect-token', { token: joinReconnect });
    socket.emit('existing-peers', { roomId: room.id, peers, total: peers.length });
    socket.emit('chat-history', { roomId: room.id, messages: (room.messages || []).slice(-MESSAGE_HISTORY) });

    socket.to(room.id).emit('user-joined', {
      roomId: room.id,
      socketId: socket.id,
      userId: isAnonVideoMode(room.mode) ? undefined : userData.id,
      nickname: isAnonVideoMode(room.mode) ? 'Anonymous' : userData.nickname,
      country: userData.country,
      interests: userData.interests || [],
      isCreator: !!userData.isCreator,
      creatorBadge: !!userData.isCreator,
      creatorHandle: userData.revealCreator
        ? sanitize(String(userData.creatorData?.handle_name || userData.nickname || 'Creator'), 30)
        : undefined,
      participantCount: room.users.size,
    });
  });

  on('leave-room', (data) => {
    const roomId = String(data?.roomId || '');
    const userData = users.get(socket.id);
    const room = rooms.get(roomId);
    if (!userData || !room || !room.users.has(socket.id)) return;

    if (room.mode === 'text' || room.mode === 'video') {
      for (const pt of room.participants || []) {
        if (pt.socketId === socket.id) continue;
        const partner = users.get(pt.socketId);
        if (partner?.id) {
          userData.skipWindow = { partnerId: partner.id, until: Date.now() + 15000 };
        }
        break;
      }
    }

    userData.rooms.delete(roomId);
    socket.leave(roomId);
    removeUserFromRoom(socket.id, roomId, io);
    socket.emit('left-room', { roomId });
  });

  on('rename-group-room', async (data) => {
    const { roomId, newInterest } = data || {};
    const u = users.get(socket.id);
    const room = rooms.get(roomId);
    if (!u || !room) return;
    if (!u.isCreator) {
      return socket.emit('error', { message: 'Only verified creators can specialize room topics.' });
    }
    if (room.mode !== 'group_video' && room.mode !== 'group_text') return;

    // Validate BEFORE charging: membership first, then topic. No charge on failure.
    if (!room.users.has(socket.id)) {
      return socket.emit('error', { message: 'You are not in this room.' });
    }
    const sanitized = sanitize(String(newInterest || '').toLowerCase(), 30);
    if (!sanitized) return socket.emit('error', { message: 'Topic is too short or invalid.' });

    if (!economy?.wallet) {
      return socket.emit('error', { message: 'Economy unavailable.' });
    }
    const spent = await economy.wallet.debit(walletCtx(), 25, 'realm_specialize', { roomId });
    if (!spent.ok) {
      return socket.emit('error', { message: 'Not enough Nuts — renaming a room costs 25.' });
    }

    room.interest = sanitized;
    io.to(roomId).emit('group-renamed', { interest: sanitized, nickname: u.nickname });

    // PERSISTENCE: Commit specialized topic to SQL
    if (supabase) {
      await supabase.from('group_rooms').upsert({ id: roomId, interest: sanitized, creator_ip: ip });
      await supabase.from('activity_logs').insert({ ip, action: 'renamed_room', amount: 25, details: `Topic: ${sanitized} (Room: ${roomId})` });
    }
  });

  on('send-message', async (data) => {
    const { roomId, text, replyTo } = data || {};
    const u = users.get(socket.id);
    if (!u) return socket.emit('error', { message: 'Session lost. Please refresh.' });
    const room = rooms.get(roomId);
    if (!room) return socket.emit('error', { message: 'Chat room not found or closed.' });
    if (!room.users.has(socket.id)) return socket.emit('error', { message: 'You are no longer in this room.' });
    if (settings.maintenanceMode) return socket.emit('error', { message: 'Messaging disabled during maintenance.' });
    if (!enhancements.beforeSendMessage(socket, roomId)) return;

    const msgType = data?.type === 'voice' ? 'voice' : 'text';
    let msg = String(text || '');
    if (msgType === 'voice') {
      if (msg.length > 150000) return socket.emit('error', { message: 'Voice message too large.' });
    } else {
      msg = sanitize(msg, 500);
      if (!msg) return;
    }

    // AI SAFETY MONITORING — text only
    if (msgType !== 'voice') {
    const profanities = [
      // English Core
      'fuck', 'shit', 'asshole', 'bitch', 'bastard', 'cunt', 'dick', 'pussy', 'nigga', 'nigger', 'faggot',
      'slut', 'whore', 'motherfucker', 'cock', 'jerk', 'dumbass', 'retard', 'scum', 'rape', 'suicide', 'kill',
      'porn', 'sex', 'nude', 'naked', 'xxx', 'horny', 'cum', 'cock', 'tit', 'boob', 'vagina', 'penis', 'anal',
      // Slang / Shortcuts / Symbols
      'fvk', 'sh1t', 'a$$', 'b1tch', 'fcuk', 's-h-i-t', 'n-i-g-g-a', 'stfu', 'lmao', 'f.u.c.k', 'f_u_c_k', 'f-u-c-k',
      'b.i.t.c.h', 'b_i_t_c_h', 'b-i-t-c-h', 'n.i.g.g.a', 'n_i_g_g_a', 'n-i-g-g-a', 'fucc', 'fack', 'fuk',
      // Hindi
      'gaali', 'harami', 'chutiya', 'madarchod', 'behenchod', 'bsdk', 'randi', 'saala', 'kaminey', 'loda', 'rakhel', 'gaand', 'bhosadike', 'choot',
      // Telugu
      'lanja', 'munda', 'pichode', 'nee amma', 'badacow', 'na kodaka', 'dengu', 'lanja kodaka', 'modda', 'puku', 'moddalo', 'erripuku', 'dengey',
      // Common Spanish/Global
      'puta', 'pendejo', 'mierda', 'cabron', 'kurwa', 'foda', 'merde'
    ];

    // Obfuscation Shield: Remove spaces and common symbols to detect hidden harmful words
    const strippedMsg = msg.toLowerCase().replace(/[\s\.\-\_\@\#\$\%\^\&\*\(\)\=\+\{\}\[\]\:\;\"\'\<\>\,\?\/\\]/g, '');
    // Escape regex metacharacters so entries like 'a$$' or 'f.u.c.k' are matched literally,
    // otherwise 'a$$' compiles to `a$$` (trailing-'a' anchor) and blocks any message ending in 'a'.
    const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(${profanities.map(escapeRe).join('|')})`, 'i');

    if (settings.safetyAiEnabled && (pattern.test(msg) || pattern.test(strippedMsg))) {
      socket.emit('content-flagged', {
        message: '⚠️ MESSAGE BLOCKED: Please be respectful. Toxic or explicit language detected.',
        reason: 'Community Guidelines Violation'
      });
      return;
    }

    if (settings.safetyAiEnabled && nvidiaAi.isConfigured()) {
      const mod = await nvidiaAi.moderate(msg);
      if (!mod.safe) {
        socket.emit('content-flagged', {
          message: mod.warning || '⚠️ MESSAGE BLOCKED: Content flagged by AI safety review.',
          reason: 'AI Moderation'
        });
        return;
      }
    }
    }

    stats.totalMessages++;
    const anonChat = isAnonVideoMode(room.mode);
    const entry = {
      id: generateId('msg'),
      nickname: anonChat ? 'Anonymous' : u.nickname,
      ts: Date.now(),
      socketId: socket.id,
      isCreator: anonChat ? false : !!u.isCreator,
      country: anonChat ? null : (u.country || null),
      type: msgType,
    };
    if (msgType === 'voice') {
      entry.audio = msg;
      entry.text = '🎤 Voice message';
    } else {
      entry.text = msg;
    }
    // Add reply reference if provided
    if (replyTo && typeof replyTo === 'object') {
      entry.replyTo = {
        id: sanitize(String(replyTo.id || ''), 50),
        text: sanitize(String(replyTo.text || ''), 100),
        nickname: sanitize(String(replyTo.nickname || ''), 30),
      };
    }
    room.messages = room.messages || [];
    room.messages.push(entry);
    if (room.messages.length > 100) room.messages = room.messages.slice(-MESSAGE_HISTORY);
    io.to(roomId).emit('chat-message', { roomId, ...entry });
  });

  on('admin-end-room', (data) => {
    const { roomId, adminKey: providedKey, message } = data || {};
    const adminKey = getAdminKey();
    if (!adminKey || !safeEqualKeys(providedKey, adminKey)) return;
    const room = rooms.get(roomId);
    if (room) {
      const msg = message || 'This session was terminated by administrative protocol.';
      io.to(roomId).emit('room-ended-by-admin', { message: msg });
      [...room.users].forEach((sid) => {
        adminLiveMonitor.clearMonitorPanel(sid);
        io.sockets.sockets.get(sid)?.leave(roomId);
      });
      rooms.delete(roomId);
      if (room.interestKey) interestToRoom.delete(room.interestKey);
    }
  });

  // Wave reaction
  on('send-wave', (data) => {
    const { roomId } = data || {};
    const u = users.get(socket.id);
    const room = rooms.get(roomId);
    if (!u || !room || !room.users.has(socket.id)) return;
    socket.to(roomId).emit('wave-reaction', { fromSocketId: socket.id, nickname: u.nickname });
  });

  // Good vibes
  const goodVibesPending = new Map();
  on('send-good-vibes', (data) => {
    const { roomId } = data || {};
    const u = users.get(socket.id);
    const room = rooms.get(roomId);
    if (!u || !room || !room.users.has(socket.id)) return;
    if (!goodVibesPending.has(roomId)) goodVibesPending.set(roomId, new Set());
    const pending = goodVibesPending.get(roomId);
    pending.add(socket.id);
    const allSent = [...room.users].every(uid => pending.has(uid));
    if (allSent) {
      io.to(roomId).emit('good-vibes-match', { roomId });
      goodVibesPending.delete(roomId);
    }
  });

  on('typing', (data) => {
    const { roomId, isTyping } = data || {};
    // Membership check: only relay typing state for rooms the sender is in.
    const room = rooms.get(roomId);
    if (!roomId || !room || !room.users.has(socket.id)) return;
    socket.to(roomId).emit('stranger-typing', { isTyping: !!isTyping, socketId: socket.id });
  });

  // Hand raise relay
  on('hand-raise', (data) => {
    const { roomId, raised } = data || {};
    const room = rooms.get(roomId);
    if (!room || !room.users.has(socket.id)) return;
    socket.to(roomId).emit('hand-raise', { socketId: socket.id, raised });
  });

  // Group video media state relay (mic muted / camera off / screen sharing),
  // so every tile can show the same indicators in mesh and SFU mode alike.
  on('group-media-state', (data) => {
    const { roomId } = data || {};
    const room = rooms.get(roomId);
    if (!room || room.mode !== 'group_video' || !room.users.has(socket.id)) return;
    socket.to(roomId).emit('group-media-state', {
      socketId: socket.id,
      muted: !!data.muted,
      cameraOff: !!data.cameraOff,
      screenSharing: !!data.screenSharing,
    });
  });

  // Room reaction relay
  on('room-reaction', (data) => {
    const { roomId, emoji } = data || {};
    const room = rooms.get(roomId);
    if (!room || !room.users.has(socket.id)) return;
    socket.to(roomId).emit('room-reaction', { socketId: socket.id, emoji });
  });

  on('peer-recording-status', (data) => {
    const { roomId, recording } = data || {};
    const room = rooms.get(roomId);
    const u = users.get(socket.id);
    if (!room || !room.users.has(socket.id)) return;
    if (!!recording && !u?.isCreator) {
      return socket.emit('error', { message: 'Recording is for verified creators only.' });
    }
    socket.to(roomId).emit('peer-recording-status', { socketId: socket.id, recording: !!recording });
  });

  on('tip-creator', async (data) => {
    const { roomId, targetSocketId, amount: rawAmount } = data || {};
    const room = rooms.get(roomId);
    if (!room || !room.users.has(socket.id) || !targetSocketId) return;
    const sender = users.get(socket.id);
    const target = users.get(targetSocketId);
    if (!target?.isCreator || !target.creatorData?.id) {
      return socket.emit('error', { message: 'Tip target is not a verified creator.' });
    }
    // Self-tip guard: tipping converts free/spendable coins into the creator's
    // withdrawable `coins_earned` (real money). A creator tipping their own
    // account from a second tab would launder promotional coins into cash, so
    // block a tip to yourself (same socket) or to your own creator account.
    if (targetSocketId === socket.id) {
      return socket.emit('error', { message: 'You cannot tip yourself.' });
    }
    if (sender?.creatorData?.id && sender.creatorData.id === target.creatorData.id) {
      return socket.emit('error', { message: 'You cannot tip your own creator account.' });
    }
    const amount = Math.min(Math.max(Math.floor(Number(rawAmount) || 0), 1), 500);
    if (amount <= 0) return;

    if (!economy?.wallet) {
      return socket.emit('error', { message: 'Economy unavailable.' });
    }
    const spent = await economy.wallet.debit(walletCtx(), amount, 'creator_tip', { roomId, targetSocketId });
    if (!spent.ok) {
      return socket.emit('error', { message: spent.error || 'Not enough Nuts' });
    }

    const creator = target.creatorData;
    const tipTotal = (creator.tips_received_total || 0) + amount;
    const credited = await creatorSecurity.creditCreatorCoins(supabase, localDb, saveLocalDb, creator, amount, {
      type: 'tip',
      details: `Tip from ${sender?.nickname || 'Anonymous'}`,
      metadata: { from_ip: ip, from_nickname: sender?.nickname, room_id: roomId },
    });

    if (supabase) {
      await supabase.from('creators').update({ tips_received_total: tipTotal }).eq('id', creator.id);
    } else {
      creator.tips_received_total = tipTotal;
      saveLocalDb();
    }
    creator.tips_received_total = tipTotal;
    target.creatorData = { ...creator, ...credited, tips_received_total: tipTotal };

    io.to(targetSocketId).emit('creator-tip-received', {
      fromNickname: sender?.nickname || 'Someone',
      amount,
    });
    if (credited) {
      io.to(targetSocketId).emit('creator-balance-updated', credited);
    }
  });

  on('group:gift', async (data) => {
    const { roomId, targetSocketId, giftId, nonce } = data || {};
    const room = rooms.get(roomId);
    if (!room || !room.users.has(socket.id) || !targetSocketId) return;
    const sender = users.get(socket.id);
    const target = users.get(targetSocketId);
    if (!target?.isCreator || !target.creatorData?.id) {
      return socket.emit('gift:error', { message: 'Gift target is not a verified creator.' });
    }
    if (targetSocketId === socket.id) {
      return socket.emit('gift:error', { message: 'You cannot gift yourself.' });
    }
    if (sender?.creatorData?.id && sender.creatorData.id === target.creatorData.id) {
      return socket.emit('gift:error', { message: 'You cannot gift your own creator account.' });
    }
    const { getGiftById } = require('./giftCatalogStore');
    const { visualGiftFields } = require('./giftCatalog');
    const gift = getGiftById(giftId) || GIFTS.find((g) => g.id === String(giftId || ''));
    if (!gift) return socket.emit('gift:error', { message: 'Unknown gift.' });

    const senderCtx = economy?.wallet?.ctxFromSocket?.(socket.id, ip);
    if (!senderCtx || !economy?.wallet) {
      return socket.emit('gift:error', { message: 'Economy unavailable.' });
    }
    const spend = await economy.wallet.debit(senderCtx, gift.cost, `group_gift_${gift.id}`, {
      roomId,
      targetSocketId,
      nonce: nonce || null,
    });
    if (!spend.ok) {
      return socket.emit('gift:error', { message: spend.error || 'Not enough Nuts' });
    }

    const share = Math.floor(gift.cost * (gift.creatorShare || 0.7));
    const creator = target.creatorData;
    await creatorSecurity.creditCreatorCoins(supabase, localDb, saveLocalDb, creator, share, {
      type: 'group_gift',
      details: `${gift.name} from ${sender?.nickname || 'Someone'}`,
      metadata: { giftId: gift.id, from_ip: ip, room_id: roomId },
    });

    io.to(roomId).emit('group:gift', {
      giftId: gift.id,
      name: gift.name,
      icon: gift.icon,
      gift: visualGiftFields(gift),
      tier: gift.tier,
      anim: gift.anim || gift.tier,
      cost: gift.cost,
      fromSocketId: socket.id,
      fromNickname: sender?.nickname || 'Someone',
      toSocketId: targetSocketId,
      toNickname: target.nickname || 'Creator',
      at: Date.now(),
    });
    socket.emit('gift:sent', { ok: true, balance: spend.balance ?? spend.identity?.coins });
  });

  on('video-style', (data) => {
    const { roomId, filter, blur, targetSocketId } = data || {};
    if (!roomId) return;
    // Membership check: the sender must actually be in the room they style.
    const room = rooms.get(roomId);
    if (!room || !room.users.has(socket.id)) return;
    if (targetSocketId) {
      io.to(targetSocketId).emit('stranger-video-style', { socketId: socket.id, filter, blur });
    } else {
      socket.to(roomId).emit('stranger-video-style', { socketId: socket.id, filter, blur });
    }
  });

  // Log IP activity when connecting
  if (!ipActivity.has(ip)) {
    ipActivity.set(ip, { firstSeen: Date.now(), lastSeen: Date.now(), persisted: false });
  } else {
    ipActivity.get(ip).lastSeen = Date.now();
  }

  // Background check for persistence (only if they stayed long enough)
  persistCoinUser(ip);

  on('join-standard', async (data) => {
    // Initial data handshake for standard modes
  });

  on('spend-coins', async (data, ack) => {
    const { amount, reason } = data || {};
    const reasonKey = String(reason || '');
    const u = users.get(socket.id);
    // Callers that pass an ack only unlock the feature once the charge has
    // really happened; the legacy `error` event is still emitted for older clients.
    const reply = (payload) => { if (typeof ack === 'function') ack(payload); };
    const fail = (message) => {
      reply({ ok: false, error: message });
      return socket.emit('error', { message });
    };
    if (reasonKey === 'room-boost' && !u?.isCreator) {
      return fail('Room boost is for verified creators only.');
    }
    const price = SPEND_PRICES[reasonKey];
    if (price === undefined) {
      // Unknown reason => reject without charging (anti free-form mint).
      return fail('Unknown purchase.');
    }
    // Server-authoritative charge: the client-declared amount is never trusted
    // unless the table explicitly offers a fixed set of price points.
    let charge;
    if (Array.isArray(price)) {
      const clientAmount = Number(amount);
      if (!Number.isInteger(clientAmount) || !price.includes(clientAmount)) {
        return fail('Invalid amount for this purchase.');
      }
      charge = clientAmount;
    } else {
      charge = price;
    }
    if (!Number.isFinite(charge) || !Number.isInteger(charge) || charge <= 0 || charge > SPEND_MAX_AMOUNT) {
      return fail('Invalid amount.');
    }

    if (!economy?.wallet) {
      return fail('Economy unavailable.');
    }
    // Charge the wallet this person actually sees: the voice wallet when
    // signed in, the guest wallet otherwise.
    const spent = await economy.wallet.debit(walletCtx(), charge, `spend_${reasonKey}`, { reason: reasonKey });
    if (!spent.ok) {
      return fail(/not enough|insufficient/i.test(spent.error || '') ? `Not enough Nuts — this costs ${charge}.` : (spent.error || 'Payment failed'));
    }
    reply({ ok: true, charged: charge, balance: spent.balance ?? spent.identity?.coins });
    console.log(`[COINS] User ${socket.id} spent ${charge} for ${reasonKey}`);
  });

  on('claim-active-reward', async () => {
    // Legacy support for welcome bonus if needed, but primary logic is now hourly/accumulated
    const activity = ipActivity.get(ip);
    if (!activity) return;
    const now = Date.now();
    const cUser = await getCoinUser(ip);

    // If they haven't gotten their welcome bonus yet and hit 3m
    if (!cUser.registered && (now - activity.firstSeen >= 180000)) {
      await persistCoinUser(ip);
      // persistCoinUser already credits 40 coins and emits updates
    }
  });

  // HIGH ACCURACY ACCUMULATOR: Triggered frequently by client when active
  on('accumulate-activity', async (data) => {
    // Per-socket pacing: the client heartbeats every ~20s, so calls arriving
    // faster than 15s are ignored — scripted floods can't farm activity time.
    const nowMs = Date.now();
    if (nowMs - lastActivityAcceptedAt < 15000) return;
    // Activity is earned per person (IP), not per tab: ten open tabs must not
    // bank ten times the active time toward the hourly reward.
    if (nowMs - (activityPaceByIp.get(ip) || 0) < 15000) return;
    lastActivityAcceptedAt = nowMs;
    activityPaceByIp.set(ip, nowMs);

    const { seconds } = data || {};
    const clamped = Math.min(Math.max(Number(seconds) || 0, 0), 60); // Anti-cheat
    if (clamped <= 0) return;

    const cUser = await getCoinUser(ip);
    const newActive = (cUser.active_seconds || 0) + clamped;
    const nextTotal = (cUser.total_active_seconds || 0) + clamped;

    let coinsEarned = 0;
    let finalActive = newActive;

    // Hourly 30-Coin Milestone (Enforced only for verified IPs)
    if (cUser.registered && finalActive >= 3600) {
      coinsEarned = 30;
      finalActive -= 3600;
      await updateCoinUser(ip, {
        active_seconds: finalActive,
        total_active_seconds: nextTotal,
      });
      cUser.active_seconds = finalActive;
      if (economy?.wallet) {
        await economy.wallet.credit(walletCtx(), coinsEarned, 'hourly_active_reward');
      }
    } else {
      await updateCoinUser(ip, {
        active_seconds: finalActive,
        total_active_seconds: nextTotal,
      });
      cUser.active_seconds = finalActive;
    }

    // If they hit 3m but aren't registered yet, trigger persistence (+40 coins)
    if (!cUser.registered && nextTotal >= 180) {
      await persistCoinUser(ip);
    }

    // Credit already emits coins-updated; still push activity progress when no payout.
    if (!coinsEarned) {
      const fresh = coinUsers.get(ip) || cUser;
      for (const [sid, user] of users.entries()) {
        if (user.ip === ip) {
          io.to(sid).emit('coins-updated', {
            coins: fresh.coins,
            activeSeconds: fresh.active_seconds || 0,
            registered: !!fresh.registered,
          });
        }
      }
    }
  });

  on('send-3d-emoji', async (data) => {
    const { roomId, emoji } = data || {};
    const u = users.get(socket.id);
    if (!u?.isCreator) {
      return socket.emit('error', { message: '3D emoji effects are for verified creators only.' });
    }
    // Membership check BEFORE charging.
    const room = rooms.get(roomId);
    if (!room || !room.users.has(socket.id)) {
      return socket.emit('error', { message: 'You are not in this room.' });
    }
    if (!economy?.wallet) return socket.emit('error', { message: 'Economy unavailable.' });
    const spent = await economy.wallet.debit(walletCtx(), 5, '3d_emoji', { roomId });
    if (!spent.ok) return socket.emit('error', { message: spent.error || 'Need 5 Nuts for 3D Emoji' });

    io.to(roomId).emit('3d-emoji', { roomId, emoji, nickname: u?.nickname || 'Someone', socketId: socket.id });
  });

  on('send-media', async (data) => {
    const { roomId, type, content } = data || {};
    const u = users.get(socket.id);
    // Membership check BEFORE charging.
    const room = rooms.get(roomId);
    if (!room || !room.users.has(socket.id)) {
      return socket.emit('error', { message: 'You are not in this room.' });
    }
    // Type whitelist mirroring client usage (image/video data URLs only).
    if (type !== 'image' && type !== 'video') {
      return socket.emit('error', { message: 'Unsupported media type.' });
    }
    // Payload cap: 900KB of data-URL content (mirrors client-side file limits).
    if (typeof content !== 'string' || !content.startsWith('data:') || content.length > 900 * 1024) {
      return socket.emit('error', { message: 'Media payload too large.' });
    }
    const cost = type === 'video' ? 15 : 10;
    if (!economy?.wallet) return socket.emit('error', { message: 'Economy unavailable.' });
    const spent = await economy.wallet.debit(walletCtx(), cost, `media_${type}`, { roomId, type });
    if (!spent.ok) return socket.emit('error', { message: spent.error || `Need ${cost} coins for Media` });

    io.to(roomId).emit('media-message', { id: generateId('med'), roomId, type, content, nickname: u?.nickname || 'Someone', ts: Date.now(), socketId: socket.id });
  });

  on('admin-monitor-frame', (data) => {
    adminLiveMonitor.ingestMonitorFrame(socket.id, data, users, rooms);
  });

  on('webrtc-signal', (data) => {
    if (isSignalRateLimited(socket.id, socket)) return;
    const { roomId, targetSocketId, type, signal } = data || {};
    const userData = users.get(socket.id);
    const room = rooms.get(roomId);
    if (!userData || !room || !room.users.has(socket.id) || !room.users.has(targetSocketId)) return;
    // When LiveKit SFU is active for group video, ignore mesh media signaling
    if (room.mode === 'group_video' && livekitRooms.isConfigured() && !room.sfuFallback) return;
    const valid = targetSocketId !== socket.id && validSignal(type, signal);
    if (!valid) return;
    const target = io.sockets.sockets.get(targetSocketId);
    if (!target) return;
    const anon = isAnonVideoMode(room.mode);
    target.emit('webrtc-signal', {
      fromSocketId: socket.id,
      fromUserId: anon ? undefined : userData.id,
      fromNickname: anon ? 'Anonymous' : userData.nickname,
      fromCountry: anon ? '' : userData.country,
      fromIsCreator: anon ? false : !!userData.isCreator,
      signal,
      type,
      roomId,
    });
  });

  on('sfu-fallback', (data) => {
    const roomId = String(data?.roomId || '');
    const u = users.get(socket.id);
    const room = rooms.get(roomId);
    if (!u || !room || !room.users.has(socket.id)) return;
    if (room.mode !== 'group_video') return;
    if (room.sfuFallback) return;
    room.sfuFallback = true;
    io.to(room.id).emit('sfu-fallback', { roomId: room.id });
  });

  // LiveKit access token — group video or audio SFU rooms
  on('livekit-token', async (data) => {
    try {
      if (!livekitRooms.isConfigured()) {
        return socket.emit('livekit-token-error', { message: 'LiveKit SFU is not configured on this server.' });
      }
      const roomId = String(data?.roomId || '');
      const u = users.get(socket.id);
      if (!u) {
        return socket.emit('livekit-token-error', { message: 'Not signed in.' });
      }
      const kind = String(data?.kind || 'group_video');
      const nickname = sanitize(data?.nickname || u.nickname || 'Anonymous', 30);

      if (kind === 'audio') {
        const channel = audioChannels.getChannel(roomId);
        if (!channel?.members.has(socket.id)) {
          return socket.emit('livekit-token-error', { message: 'Join the voice room before requesting SFU audio.' });
        }
        if (!channel.useSfu) {
          return socket.emit('livekit-token-error', { message: 'This room is not on LiveKit SFU yet.' });
        }
        const tokenPayload = await livekitRooms.mintParticipantToken({
          socketId: socket.id,
          roomId,
          nickname,
          country: u.country || '',
          isCreator: !!u.isCreator,
          canPublish: livekitRooms.canPublishAudio(channel.members.get(socket.id)),
          canPublishSources: [2],
          canSubscribe: true,
        });
        return socket.emit('livekit-token', tokenPayload);
      }

      const room = rooms.get(roomId);
      if (!room || !room.users.has(socket.id)) {
        return socket.emit('livekit-token-error', { message: 'Join the Helloooo room before requesting an SFU token.' });
      }
      if (room.mode !== 'group_video') {
        return socket.emit('livekit-token-error', { message: 'LiveKit video is only used for group video.' });
      }
      const tokenPayload = await livekitRooms.mintParticipantToken({
        socketId: socket.id,
        roomId,
        nickname: 'Anonymous',
        country: '',
        isCreator: false,
        canPublish: true,
        canSubscribe: true,
        roomAdmin: false,
        anonymous: true,
      });
      socket.emit('livekit-token', tokenPayload);
    } catch (err) {
      console.error('[livekit-token]', err.message);
      socket.emit('livekit-token-error', { message: err.message || 'Could not mint LiveKit token' });
    }
  });

  registerYoutubeLiveHandlers(socket, on, { users });

  on('disconnect', () => {
    stopAllForSocket(socket.id);
    void matchQueue.removeFromQueues(socket.id);
    for (const [key, q] of groupQueues.entries()) {
      groupQueues.set(key, q.filter(u => u.socketId !== socket.id));
    }
    const userData = users.get(socket.id);
    if (userData?.rooms) {
      userData.rooms.forEach((roomId) => {
        removeUserFromRoom(socket.id, roomId, io);
      });
    }
    users.delete(socket.id);
    adminLiveMonitor.clearMonitorPanel(socket.id);
    signalCount.delete(socket.id);
    rateLimitNotifyAt.delete(socket.id);
    emitOnlineCount();
  });
});

(async () => {
  // Checked before anything binds a port: a server with no working relay looks
  // healthy and serves a black video to everyone on a mobile network, which is
  // far harder to diagnose than a refusal to start.
  const relay = assertRelayCredentialsUsable();
  if (!relay.ok) {
    console.error(`[FATAL] ${relay.message}`);
    process.exit(1);
  }
  if (relay.level === 'warn') console.warn(`[WARN] ${relay.message}`);

  try {
    const redisUrl = (process.env.REDIS_URL || process.env.REDIS_TLS_URL || '').trim();
    await matchQueue.init({ io, redisUrl, memoryQueues: pairQueues });
    infra.bindRedis(matchQueue.getClient());
  } catch (err) {
    console.error('[matchQueue] Startup init error:', err.message);
  }

  server.listen(PORT, HOST || '0.0.0.0', () => {
    console.log(`Helloooo server listening on port ${PORT} (${NODE_ENV})`);
    if (matchQueue.isRedis()) console.log('[matchQueue] Redis matchmaking active');
  });
})();

// --- Graceful shutdown: drain, flush, close, exit (with hard 5s deadline) ---
let shuttingDown = false;
function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[SHUTDOWN] ${signal} received — draining connections...`);

  const finish = (code) => {
    try { saveLocalDb(); } catch { /* ignore */ }
    process.exit(code);
  };
  const forceTimer = setTimeout(() => {
    console.error('[SHUTDOWN] Cleanup exceeded 5s — forcing exit.');
    finish(1);
  }, 5000);
  forceTimer.unref();

  try { clearInterval(statsInterval); } catch { /* ignore */ }
  void matchQueue.shutdown();
  try { server.close(); } catch { /* ignore */ } // stop accepting new HTTP connections
  try {
    io.close(() => {
      clearTimeout(forceTimer);
      console.log('[SHUTDOWN] Sockets closed, local DB flushed. Bye.');
      finish(0);
    });
    io.disconnectSockets(true); // drop live socket.io clients
  } catch {
    clearTimeout(forceTimer);
    finish(0);
  }
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
