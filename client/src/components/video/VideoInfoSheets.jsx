/**
 * Small, honest info sheets linked from the video welcome footer.
 * Copy stays factual — it describes what the app does today and avoids
 * promises the product cannot keep. "Terms" and "Privacy" are short
 * summaries that link to the full /terms and /privacy pages.
 */
import { useEffect, useRef } from 'react';
import { MmIcon } from '../icons/MmIcon';

const FULL_DOC = { privacy: { href: '/privacy', label: 'Read the full Privacy Policy' }, terms: { href: '/terms', label: 'Read the full Terms of Service' } };

const SHEETS = {
  safety: {
    title: 'Safety',
    icon: 'shield',
    items: [
      'Helloooo is for adults only — you confirmed you are 18 or older.',
      'Use Report in any call to flag someone. Reports pause repeat offenders from matching.',
      'Block ends the chat and skips the person immediately.',
      'Never share your address, passwords, money or anything you would not say to a stranger.',
    ],
  },
  privacy: {
    title: 'Privacy',
    icon: 'eye',
    items: [
      'Video chat is anonymous — you are never asked for a name or account.',
      'Your camera and mic only turn on while this screen is open, and stop when you leave.',
      'Calls connect directly between browsers whenever the network allows.',
      'To keep people safe, moderators may see occasional low-resolution snapshots of live calls.',
      'Chat messages are kept only while the conversation room exists.',
    ],
  },
  terms: {
    title: 'Community rules',
    icon: 'flag',
    items: [
      'Respect everyone you meet. No harassment, hate or bullying.',
      'No nudity, sexual content or anything involving minors — ever.',
      'No spam, scams, advertising or recording people without consent.',
      'Breaking these rules can pause or ban your access.',
    ],
  },
  help: {
    title: 'Help & shortcuts',
    icon: 'help',
    items: [
      'Enter or S — start matching.',
      'Esc — stop the current chat. Esc twice quickly — skip to someone new.',
      '→ (right arrow) — skip. M — mute or unmute. V — camera on or off. C — show or hide chat.',
      'Camera blocked? Allow camera and microphone in your browser’s site settings, then press Try again.',
    ],
  },
  groupHelp: {
    title: 'Group video help',
    icon: 'help',
    items: [
      'A group room holds up to 4 people — you plus 3 others.',
      'Copy invite link sends people straight into this room while there is a free seat.',
      'Mute, camera and screen share are in the bar at the bottom. Others see your mic and camera state on your tile.',
      'Esc asks before you leave. Use the shield to report or block someone.',
    ],
  },
};

export function InfoSheet({ kind, onClose }) {
  const sheet = SHEETS[kind];
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, [kind]);
  if (!sheet) return null;
  return (
    <div className="hl-sheet" role="dialog" aria-modal="true" aria-labelledby="hl-sheet-title" onClick={onClose}>
      <div className="hl-sheet__card hl-card" onClick={(e) => e.stopPropagation()}>
        <div className="hl-sheet__head">
          <span className="hl-sheet__icon"><MmIcon name={sheet.icon} size={20} /></span>
          <h2 id="hl-sheet-title">{sheet.title}</h2>
          <button ref={closeRef} type="button" className="hl-icon-btn" onClick={onClose} aria-label="Close">
            <MmIcon name="close" size={18} />
          </button>
        </div>
        <ul className="hl-sheet__list">
          {sheet.items.map((t) => <li key={t}>{t}</li>)}
        </ul>
        {FULL_DOC[kind] && (
          <a className="hl-sheet__doc" href={FULL_DOC[kind].href} target="_blank" rel="noopener noreferrer">
            {FULL_DOC[kind].label} →
          </a>
        )}
      </div>
    </div>
  );
}

export default InfoSheet;
