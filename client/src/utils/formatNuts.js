/**
 * The one formatter for Nuts amounts. Use it everywhere a balance, price or
 * reward is shown so the same number never reads two ways (7.525 vs 7,525).
 *
 *   formatNuts(7525)                    -> "7,525"
 *   formatNuts(7525, { compact: true }) -> "7.5K"   (≥ 10,000 by default)
 *   formatNuts(2360000, { compact: true }) -> "2.4M"
 */
const full = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function formatNuts(value, { compact = false, compactFrom = 10000 } = {}) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return '—';
  if (compact && Math.abs(n) >= compactFrom) return compactFmt.format(n);
  return full.format(n);
}

/** Signed delta for history rows: +30 / −1,200. */
export function formatNutsDelta(value) {
  const n = Math.floor(Number(value) || 0);
  if (n === 0) return '0';
  return `${n > 0 ? '+' : '−'}${full.format(Math.abs(n))}`;
}
