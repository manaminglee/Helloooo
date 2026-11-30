/**
 * Nuts transaction history — one read model over both wallets.
 *
 * Durable store (when Supabase is configured):
 *   voice wallet  -> mm_audio_coin_ledger (username_key)   [existing table]
 *   guest wallet  -> coin_ledger (ip)                      [existing table]
 * Both tables are already written by audioIdentity.journalLedger and
 * economy.journalEntry; this module only reads them.
 *
 * Every movement is ALSO kept in a small per-wallet ring here. It is the
 * history when Supabase is not configured (persisted to the local JSON DB),
 * and the fallback when a Supabase read fails (e.g. a table is missing on an
 * older database) — the endpoint degrades instead of erroring.
 */

const PER_WALLET = 100;
const MAX_WALLETS = 5000;
const HIDDEN_REASONS = new Set(['gift_xp']); // bookkeeping rows with delta 0
/** Meta fields safe to show the wallet owner (never ips / socket ids). */
const SAFE_META = ['giftId', 'packageId', 'streak', 'bonus', 'firstBuy', 'roomId', 'count', 'refunded', 'reason'];

function walletKeyForAudio(usernameKey) {
  return `audio:${String(usernameKey || '').toLowerCase()}`;
}
function walletKeyForIp(ip) {
  return `ip:${String(ip || '')}`;
}

function safeMeta(meta) {
  if (!meta || typeof meta !== 'object') return {};
  const out = {};
  for (const k of SAFE_META) {
    if (meta[k] == null) continue;
    const v = meta[k];
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else out[k] = String(v).slice(0, 60);
  }
  return out;
}

function createCoinHistory({ supabase = null, localDb = null, saveLocalDb = null, perWallet = PER_WALLET } = {}) {
  /** walletKey -> entries newest first */
  const rings = new Map();
  let seq = 0;
  let saveTimer = null;

  if (localDb && !supabase && localDb.coin_history && typeof localDb.coin_history === 'object') {
    for (const [k, list] of Object.entries(localDb.coin_history)) {
      if (Array.isArray(list)) rings.set(k, list.slice(0, perWallet));
    }
  }

  function scheduleSave() {
    if (!localDb || supabase || typeof saveLocalDb !== 'function' || saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      localDb.coin_history = Object.fromEntries(rings);
      saveLocalDb();
    }, 1000);
    saveTimer.unref?.();
  }

  function record(walletKey, { delta, reason, balanceAfter, meta } = {}) {
    if (!walletKey) return null;
    const d = Math.trunc(Number(delta) || 0);
    if (d === 0 && HIDDEN_REASONS.has(reason)) return null;
    const entry = {
      id: `h${Date.now().toString(36)}${(seq++).toString(36)}`,
      delta: d,
      reason: String(reason || 'adjustment').slice(0, 80),
      balanceAfter: Number.isFinite(Number(balanceAfter)) ? Math.max(0, Math.trunc(Number(balanceAfter))) : null,
      meta: safeMeta(meta),
      at: new Date().toISOString(),
    };
    const list = rings.get(walletKey) || [];
    list.unshift(entry);
    if (list.length > perWallet) list.length = perWallet;
    rings.delete(walletKey); // re-insert to mark as most recently used
    rings.set(walletKey, list);
    if (rings.size > MAX_WALLETS) rings.delete(rings.keys().next().value);
    scheduleSave();
    return entry;
  }

  function fromRing(walletKey, limit, before) {
    const list = rings.get(walletKey) || [];
    const filtered = before ? list.filter((e) => e.at < before) : list;
    return filtered.slice(0, limit);
  }

  async function fromSupabase(walletKey, limit, before) {
    const [kind, ...rest] = walletKey.split(':');
    const id = rest.join(':');
    const table = kind === 'audio' ? 'mm_audio_coin_ledger' : 'coin_ledger';
    const col = kind === 'audio' ? 'username_key' : 'ip';
    let q = supabase
      .from(table)
      .select('id, delta, reason, balance_after, meta, created_at')
      .eq(col, id)
      .order('created_at', { ascending: false })
      .limit(limit + 10); // a few spare for hidden rows
    if (before) q = q.lt('created_at', before);
    const { data, error } = await q;
    if (error) throw new Error(error.message || 'ledger read failed');
    return (data || [])
      .filter((r) => !(Number(r.delta) === 0 && HIDDEN_REASONS.has(r.reason)))
      .slice(0, limit)
      .map((r) => ({
        id: String(r.id),
        delta: Math.trunc(Number(r.delta) || 0),
        reason: r.reason,
        balanceAfter: r.balance_after == null ? null : Number(r.balance_after),
        meta: safeMeta(r.meta),
        at: new Date(r.created_at).toISOString(),
      }));
  }

  /**
   * Newest-first page. `before` is an ISO timestamp cursor (the `at` of the
   * last row of the previous page).
   */
  async function list(walletKey, { limit = 30, before = null } = {}) {
    const n = Math.min(100, Math.max(1, Math.floor(Number(limit) || 30)));
    const cursor = before && !Number.isNaN(Date.parse(before)) ? new Date(before).toISOString() : null;
    let entries;
    let source = 'memory';
    if (supabase) {
      try {
        entries = await fromSupabase(walletKey, n, cursor);
        source = 'ledger';
      } catch (e) {
        console.warn('[coinHistory] ledger read failed, using recent memory:', e.message);
        entries = fromRing(walletKey, n, cursor);
        source = 'memory-fallback';
      }
    } else {
      entries = fromRing(walletKey, n, cursor);
    }
    const nextCursor = entries.length === n ? entries[entries.length - 1].at : null;
    return { entries, nextCursor, source };
  }

  return { record, list, walletKeyForAudio, walletKeyForIp };
}

module.exports = { createCoinHistory, walletKeyForAudio, walletKeyForIp, safeMeta };
