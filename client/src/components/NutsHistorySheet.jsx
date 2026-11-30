import { useCallback, useEffect, useMemo, useState } from 'react';
import { MotionDialog } from '../motion/MotionDialog';
import { API_BASE } from '../config/apiBase';
import { formatNuts, formatNutsDelta } from '../utils/formatNuts';
import { describeReason } from '../utils/nutsReasons';
import { NutsSymbol } from './NutsSymbol';
import '../styles/nuts-history.css';

function audioSessionHeader() {
  try {
    const tok = sessionStorage.getItem('mm_audio_session');
    return tok ? { 'x-audio-session': tok } : {};
  } catch {
    return {};
  }
}

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function timeLabel(iso) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'in', label: 'Earned' },
  { id: 'out', label: 'Spent' },
];

/**
 * Nuts history — every credit and spend on the wallet the person sees
 * (voice wallet when signed in, guest wallet otherwise), from /api/wallet/history.
 */
export function NutsHistorySheet({ open, onClose, balance }) {
  const [entries, setEntries] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [serverBalance, setServerBalance] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  const fetchPage = useCallback(async (before) => {
    const qs = new URLSearchParams({ limit: '30' });
    if (before) qs.set('before', before);
    const res = await fetch(`${API_BASE}/api/wallet/history?${qs}`, {
      credentials: 'include',
      headers: audioSessionHeader(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || 'Could not load your history');
    return data;
  }, []);

  const load = useCallback(async () => {
    setStatus('loading');
    setError('');
    try {
      const data = await fetchPage(null);
      setEntries(data.entries || []);
      setCursor(data.nextCursor || null);
      setWallet(data.wallet);
      setServerBalance(Number.isFinite(Number(data.balance)) ? Number(data.balance) : null);
      setStatus('ready');
    } catch (e) {
      setError(e.message);
      setStatus('error');
    }
  }, [fetchPage]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // A balance change while the sheet is open means a new row exists.
  useEffect(() => {
    if (open && status === 'ready' && balance != null && serverBalance != null && balance !== serverBalance) {
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance]);

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await fetchPage(cursor);
      setEntries((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...(data.entries || []).filter((e) => !seen.has(e.id))];
      });
      setCursor(data.nextCursor || null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoadingMore(false);
    }
  };

  const shown = useMemo(() => entries.filter((e) => (
    filter === 'all' ? true : filter === 'in' ? e.delta > 0 : e.delta < 0
  )), [entries, filter]);

  const groups = useMemo(() => {
    const out = [];
    for (const e of shown) {
      const label = dayLabel(e.at);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(e);
      else out.push({ label, items: [e] });
    }
    return out;
  }, [shown]);

  const totals = useMemo(() => {
    let earned = 0;
    let spent = 0;
    for (const e of entries) {
      if (e.delta > 0) earned += e.delta;
      else spent -= e.delta;
    }
    return { earned, spent };
  }, [entries]);

  const shownBalance = balance ?? serverBalance;

  return (
    <MotionDialog
      open={open}
      onClose={onClose}
      sheet
      titleId="nuts-history-title"
      className="mm-modal-surface nuts-history"
      overlayClassName="nuts-history-overlay"
    >
      <header className="nuts-history__head">
        <div>
          <p className="nuts-history__eyebrow">{wallet === 'voice' ? 'Voice wallet' : wallet === 'guest' ? 'Guest wallet' : 'Wallet'}</p>
          <h2 id="nuts-history-title" className="nuts-history__title">Nuts history</h2>
        </div>
        <button type="button" className="hl-icon-btn nuts-history__close" onClick={onClose} aria-label="Close history">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>

      <section className="nuts-history__balance" aria-label="Balance">
        <span className="nuts-history__balance-label">Balance</span>
        <span className="nuts-history__balance-value">
          <NutsSymbol size={22} />
          <span>{shownBalance == null ? '—' : formatNuts(shownBalance)}</span>
        </span>
        {entries.length > 0 && (
          <span className="nuts-history__totals">
            <span className="is-in">{formatNutsDelta(totals.earned)} earned</span>
            <span className="is-out">{formatNutsDelta(-totals.spent)} spent</span>
            <span className="nuts-history__totals-note">in the rows below</span>
          </span>
        )}
      </section>

      <div className="nuts-history__filters" role="tablist" aria-label="Filter history">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={`nuts-history__filter${filter === f.id ? ' is-on' : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="nuts-history__list" aria-live="polite">
        {status === 'loading' && (
          <ul className="nuts-history__skeleton" aria-label="Loading history">
            {[0, 1, 2, 3].map((i) => <li key={i} />)}
          </ul>
        )}
        {status === 'error' && (
          <div className="nuts-history__empty">
            <p>{error || 'Could not load your history.'}</p>
            <button type="button" className="hl-btn" onClick={load}>Try again</button>
          </div>
        )}
        {status === 'ready' && shown.length === 0 && (
          <div className="nuts-history__empty">
            <p className="nuts-history__empty-title">{entries.length ? 'Nothing here for this filter.' : 'No Nuts movements yet.'}</p>
            {!entries.length && <p>Claim your daily bonus or stay active to earn your first Nuts.</p>}
          </div>
        )}
        {status === 'ready' && groups.map((g) => (
          <section key={g.label} className="nuts-history__day">
            <h3 className="nuts-history__day-label">{g.label}</h3>
            <ul>
              {g.items.map((e) => {
                const { label, icon } = describeReason(e.reason);
                return (
                  <li key={e.id} className="nuts-history__row">
                    <span className="nuts-history__icon" aria-hidden>{icon}</span>
                    <span className="nuts-history__what">
                      <span className="nuts-history__label">{label}</span>
                      <span className="nuts-history__when">
                        {timeLabel(e.at)}
                        {e.meta?.streak > 1 ? ` · ${e.meta.streak}-day streak` : ''}
                        {e.balanceAfter != null ? ` · balance ${formatNuts(e.balanceAfter)}` : ''}
                      </span>
                    </span>
                    <span className={`nuts-history__delta ${e.delta > 0 ? 'is-in' : e.delta < 0 ? 'is-out' : ''}`}>
                      {formatNutsDelta(e.delta)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {status === 'ready' && cursor && (
          <button type="button" className="hl-btn nuts-history__more" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Show older'}
          </button>
        )}
      </div>
    </MotionDialog>
  );
}

export default NutsHistorySheet;
