/** Display helpers — storage may still use `coins`; UI says Nuts. */
export const NUTS_LABEL = 'Nuts';
export const NUTS_PER_USD = 10000;

import { formatNuts as formatNutsCore } from './formatNuts';

/** Kept for older call sites; same output as utils/formatNuts. */
export function formatNuts(amount) {
  return formatNutsCore(Math.max(0, Math.floor(Number(amount) || 0)));
}

export function nutsToUsd(amount) {
  return (Math.max(0, Number(amount) || 0) / NUTS_PER_USD).toFixed(2);
}

export function labelCurrency(text) {
  return String(text || '')
    .replace(/\bcoins?\b/gi, 'Nuts')
    .replace(/\bCoins\b/g, 'Nuts');
}
