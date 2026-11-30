/* One formatter for Nuts amounts (client/src/utils/formatNuts.js). */
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

(async () => {
  const mod = await import(pathToFileURL(path.join(__dirname, '../client/src/utils/formatNuts.js')).href);
  const { formatNuts, formatNutsDelta } = mod;
  assert.strictEqual(formatNuts(7525), '7,525');
  assert.strictEqual(formatNuts(7525.9), '7,525');
  assert.strictEqual(formatNuts(0), '0');
  assert.strictEqual(formatNuts('1200'), '1,200');
  assert.strictEqual(formatNuts(NaN), '—');
  assert.strictEqual(formatNuts(7525, { compact: true }), '7,525');
  assert.strictEqual(formatNuts(7525, { compact: true, compactFrom: 1000 }), '7.5K');
  assert.strictEqual(formatNuts(2360000, { compact: true }), '2.4M');
  assert.strictEqual(formatNutsDelta(30), '+30');
  assert.strictEqual(formatNutsDelta(-1200), '−1,200');
  console.log('  ✓ formatNuts: 7,525 / 7.5K / 2.4M / +30 / −1,200');
  console.log('\n10 checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
