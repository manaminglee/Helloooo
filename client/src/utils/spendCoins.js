/**
 * Ask the server to charge for a paid feature and wait for its answer.
 * The server prices the feature itself (SPEND_PRICES) and debits the wallet
 * the person sees; the feature should only be unlocked when this resolves ok.
 */
export function spendCoins(socket, reason, amount, { timeoutMs = 8000 } = {}) {
  return new Promise((resolve) => {
    if (!socket?.connected) {
      resolve({ ok: false, error: 'Not connected — try again in a moment.' });
      return;
    }
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      resolve({ ok: false, error: 'The payment did not go through — try again.' });
    }, timeoutMs);
    const payload = amount != null ? { reason, amount } : { reason };
    socket.emit('spend-coins', payload, (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(res && typeof res === 'object' ? res : { ok: false, error: 'Payment failed' });
    });
  });
}
