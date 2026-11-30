import { useEffect } from 'react';
import { TERMS, PRIVACY, LEGAL_UPDATED, LEGAL_CONTACT } from './legalContent';
import { applyStoredTheme } from '../utils/theme';
import '../styles/legal.css';

const DOCS = { terms: TERMS, privacy: PRIVACY };

/** Standalone /terms and /privacy pages (no socket, no app shell). */
export default function LegalPage({ doc = 'terms' }) {
  const page = DOCS[doc] || TERMS;
  const other = doc === 'privacy' ? { href: '/terms', label: 'Terms of Service' } : { href: '/privacy', label: 'Privacy Policy' };

  useEffect(() => {
    applyStoredTheme();
    document.title = `${page.title} · Helloooo`;
    window.__HELLOOOO_MOUNTED__?.();
  }, [page.title]);

  return (
    <div className="hl-legal">
      <header className="hl-legal__bar">
        <a href="/" className="hl-legal__brand" aria-label="Helloooo home">
          <img src="/helloooo-wordmark-compact.svg" alt="Helloooo" className="hl-legal__logo hl-legal__logo--light" />
          <img src="/helloooo-wordmark-compact-dark.svg" alt="" aria-hidden className="hl-legal__logo hl-legal__logo--dark" />
        </a>
        <nav className="hl-legal__nav" aria-label="Legal">
          <a href="/terms" aria-current={doc === 'terms' ? 'page' : undefined}>Terms</a>
          <a href="/privacy" aria-current={doc === 'privacy' ? 'page' : undefined}>Privacy</a>
          <a href="/" className="hl-btn hl-btn--primary hl-legal__cta">Open Helloooo</a>
        </nav>
      </header>

      <main className="hl-legal__main">
        <p className="hl-legal__eyebrow">Legal</p>
        <h1 className="hl-legal__title">{page.title}</h1>
        <p className="hl-legal__updated">Last updated {LEGAL_UPDATED}</p>
        <p className="hl-legal__intro">{page.intro}</p>

        {page.sections.map((s) => (
          <section key={s.h} className="hl-legal__section">
            <h2>{s.h}</h2>
            {(s.p || []).map((t) => <p key={t.slice(0, 40)}>{t}</p>)}
            {s.list && <ul>{s.list.map((t) => <li key={t.slice(0, 40)}>{t}</li>)}</ul>}
          </section>
        ))}

        <footer className="hl-legal__foot">
          <a href={other.href}>{other.label}</a>
          <span aria-hidden>·</span>
          <a href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>
          <span aria-hidden>·</span>
          <span>© 2026 Helloooo</span>
        </footer>
      </main>
    </div>
  );
}
